// Quản trị hệ thống (chỉ role = 'admin'): thống kê, quản lý người dùng, quản lý mọi dự án.
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const pool = require('./db');
const verifyToken = require('./auth.middleware');
const requireAdmin = require('./admin.middleware');
const { push } = require('./realtime');

router.use(verifyToken, requireAdmin);

const ROLES = ['admin', 'user'];
const AVATAR_DIR = path.join(__dirname, 'uploads', 'avatars');

const parseId = (v) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};
const serverError = (res, err) => {
    console.error(err);
    return res.status(500).json({ message: 'Lỗi máy chủ nội bộ!' });
};

// GET /api/admin/stats
router.get('/stats', async (req, res) => {
    try {
        const [[s]] = await pool.query(
            `SELECT
                (SELECT COUNT(*) FROM users) AS users,
                (SELECT COUNT(*) FROM users WHERE role = 'admin') AS admins,
                (SELECT COUNT(*) FROM projects) AS projects,
                (SELECT COUNT(*) FROM tasks) AS tasks,
                (SELECT COUNT(*) FROM comments) AS comments`
        );
        return res.status(200).json(s);
    } catch (err) { return serverError(res, err); }
});

// GET /api/admin/users
router.get('/users', async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT u.id, u.full_name, u.email, u.avatar_url, u.role,
                    DATE_FORMAT(u.created_at, '%Y-%m-%dT%H:%i:%s') AS created_at,
                    (SELECT COUNT(*) FROM project_members pm WHERE pm.user_id = u.id) AS project_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id) AS task_count
               FROM users u
              ORDER BY u.id ASC`
        );
        return res.status(200).json(rows);
    } catch (err) { return serverError(res, err); }
});

// PUT /api/admin/users/:id/role  { role: 'admin' | 'user' }
router.put('/users/:id/role', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: 'ID người dùng không hợp lệ!' });
    const role = (req.body || {}).role;
    if (!ROLES.includes(role)) return res.status(400).json({ message: 'role chỉ nhận: admin, user!' });
    if (id === req.user.id) {
        return res.status(400).json({ message: 'Bạn không thể tự đổi vai trò của chính mình!' });
    }
    try {
        const [r] = await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
        if (!r.affectedRows) return res.status(404).json({ message: 'Không tìm thấy người dùng!' });
        return res.status(200).json({ message: 'Đã cập nhật vai trò!' });
    } catch (err) { return serverError(res, err); }
});

// DELETE /api/admin/users/:id
// Dự án do người đó làm chủ bị xóa cùng; task họ tạo ở dự án của người khác được chuyển cho chủ dự án đó
// (cột tasks.creator_id là RESTRICT nên không thể xóa thẳng).
router.delete('/users/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: 'ID người dùng không hợp lệ!' });
    if (id === req.user.id) return res.status(400).json({ message: 'Bạn không thể tự xóa tài khoản của mình!' });

    let conn;
    try {
        const [found] = await pool.query('SELECT id, avatar_url FROM users WHERE id = ?', [id]);
        if (!found.length) return res.status(404).json({ message: 'Không tìm thấy người dùng!' });

        // Thành viên các dự án sắp bị xóa -> báo để bảng đang mở của họ tự thoát
        const [owned] = await pool.query('SELECT id FROM projects WHERE owner_id = ?', [id]);
        const ownedIds = owned.map((p) => p.id);
        let notify = [];
        if (ownedIds.length) {
            const [m] = await pool.query('SELECT project_id, user_id FROM project_members WHERE project_id IN (?)', [ownedIds]);
            notify = m.filter((x) => x.user_id !== id);
        }

        conn = await pool.getConnection();
        await conn.beginTransaction();
        if (ownedIds.length) {
            await conn.query('DELETE FROM comments WHERE task_id IN (SELECT id FROM tasks WHERE project_id IN (?))', [ownedIds]);
            await conn.query('DELETE FROM tasks WHERE project_id IN (?)', [ownedIds]);
            await conn.query('DELETE FROM project_members WHERE project_id IN (?)', [ownedIds]);
            await conn.query('DELETE FROM notifications WHERE project_id IN (?)', [ownedIds]);
            await conn.query('DELETE FROM projects WHERE owner_id = ?', [id]);
        }
        await conn.query(
            `UPDATE tasks t JOIN projects p ON p.id = t.project_id
                SET t.creator_id = p.owner_id WHERE t.creator_id = ?`, [id]);
        await conn.query('DELETE FROM comments WHERE user_id = ?', [id]);
        await conn.query('DELETE FROM project_members WHERE user_id = ?', [id]);
        await conn.query('UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?', [id]);
        await conn.query('DELETE FROM notifications WHERE user_id = ?', [id]);
        await conn.query('DELETE FROM password_resets WHERE user_id = ?', [id]);
        await conn.query('DELETE FROM users WHERE id = ?', [id]);
        await conn.commit();

        const url = found[0].avatar_url;
        if (typeof url === 'string' && url.startsWith('/uploads/avatars/')) {
            fs.unlink(path.join(AVATAR_DIR, path.basename(url)), () => {});
        }
        notify.forEach((m) => push(m.user_id, 'project_update', { project_id: m.project_id, action: 'project_deleted' }));
        return res.status(200).json({ message: 'Đã xóa người dùng!' });
    } catch (err) {
        if (conn) { try { await conn.rollback(); } catch (e) { /* bỏ qua */ } }
        return serverError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

// GET /api/admin/projects  (mọi dự án trong hệ thống)
router.get('/projects', async (req, res) => {
    try {
        const [rows] = await pool.query(
            `SELECT p.id, p.name, p.owner_id, u.full_name AS owner_name, u.email AS owner_email,
                    DATE_FORMAT(p.created_at, '%Y-%m-%dT%H:%i:%s') AS created_at,
                    (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) AS member_count,
                    (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS task_count
               FROM projects p
               JOIN users u ON u.id = p.owner_id
              ORDER BY p.id DESC`
        );
        return res.status(200).json(rows);
    } catch (err) { return serverError(res, err); }
});

// DELETE /api/admin/projects/:id
router.delete('/projects/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ message: 'ID dự án không hợp lệ!' });
    let conn;
    try {
        const [found] = await pool.query('SELECT id FROM projects WHERE id = ?', [id]);
        if (!found.length) return res.status(404).json({ message: 'Không tìm thấy dự án!' });
        const [members] = await pool.query('SELECT user_id FROM project_members WHERE project_id = ?', [id]);

        conn = await pool.getConnection();
        await conn.beginTransaction();
        await conn.query('DELETE FROM comments WHERE task_id IN (SELECT id FROM tasks WHERE project_id = ?)', [id]);
        await conn.query('DELETE FROM tasks WHERE project_id = ?', [id]);
        await conn.query('DELETE FROM project_members WHERE project_id = ?', [id]);
        await conn.query('DELETE FROM notifications WHERE project_id = ?', [id]);
        await conn.query('DELETE FROM projects WHERE id = ?', [id]);
        await conn.commit();

        members.forEach((m) => push(m.user_id, 'project_update', { project_id: id, action: 'project_deleted' }));
        return res.status(200).json({ message: 'Đã xóa dự án!' });
    } catch (err) {
        if (conn) { try { await conn.rollback(); } catch (e) { /* bỏ qua */ } }
        return serverError(res, err);
    } finally {
        if (conn) conn.release();
    }
});

module.exports = router;
