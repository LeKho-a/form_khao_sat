// Kiểm thử API quản trị: phân quyền admin/user, đổi vai trò, xóa người dùng/dự án (CSDL giả lập trong bộ nhớ)
process.env.JWT_SECRET = 'test_secret';
const express = require('express');
const jwt = require('jsonwebtoken');
const { check, summary, loadWithPool, listen, call } = require('./_harness');

const db = {
  users: [
    { id: 1, full_name: 'Admin', email: 'a@x.vn', role: 'admin', avatar_url: null },
    { id: 2, full_name: 'Bình', email: 'b@x.vn', role: 'user', avatar_url: null },
    { id: 3, full_name: 'Chi', email: 'c@x.vn', role: 'user', avatar_url: null }
  ],
  projects: [{ id: 10, name: 'P-Bình', owner_id: 2 }, { id: 11, name: 'P-Chi', owner_id: 3 }],
  members: [{ project_id: 10, user_id: 2 }, { project_id: 10, user_id: 3 }, { project_id: 11, user_id: 3 }, { project_id: 11, user_id: 2 }],
  tasks: [{ id: 100, project_id: 10, creator_id: 2, assignee_id: 3 }, { id: 101, project_id: 11, creator_id: 2, assignee_id: 2 }]
};
const log = [];
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const conn = {
  async beginTransaction() { log.push('BEGIN'); }, async commit() { log.push('COMMIT'); }, async rollback() { log.push('ROLLBACK'); }, release() {},
  async query(sql, p = []) {
    const s = norm(sql);
    if (s.startsWith('DELETE FROM comments') || s.startsWith('DELETE FROM notifications') || s.startsWith('DELETE FROM password_resets')) return [{}];
    if (s === 'DELETE FROM tasks WHERE project_id IN (?)') { const ids = p[0]; db.tasks = db.tasks.filter(t => !ids.includes(t.project_id)); return [{}]; }
    if (s === 'DELETE FROM tasks WHERE project_id = ?') { db.tasks = db.tasks.filter(t => t.project_id !== p[0]); return [{}]; }
    if (s === 'DELETE FROM project_members WHERE project_id IN (?)') { db.members = db.members.filter(m => !p[0].includes(m.project_id)); return [{}]; }
    if (s === 'DELETE FROM project_members WHERE project_id = ?') { db.members = db.members.filter(m => m.project_id !== p[0]); return [{}]; }
    if (s === 'DELETE FROM project_members WHERE user_id = ?') { db.members = db.members.filter(m => m.user_id !== p[0]); return [{}]; }
    if (s === 'DELETE FROM projects WHERE owner_id = ?') { db.projects = db.projects.filter(x => x.owner_id !== p[0]); return [{}]; }
    if (s === 'DELETE FROM projects WHERE id = ?') { db.projects = db.projects.filter(x => x.id !== p[0]); return [{}]; }
    if (s.startsWith('UPDATE tasks t JOIN projects p')) { db.tasks.forEach(t => { if (t.creator_id === p[0]) { const pr = db.projects.find(x => x.id === t.project_id); if (pr) t.creator_id = pr.owner_id; } }); return [{}]; }
    if (s === 'UPDATE tasks SET assignee_id = NULL WHERE assignee_id = ?') { db.tasks.forEach(t => { if (t.assignee_id === p[0]) t.assignee_id = null; }); return [{}]; }
    if (s === 'DELETE FROM users WHERE id = ?') {
      if (db.tasks.some(t => t.creator_id === p[0])) throw new Error('FK RESTRICT: tasks.creator_id');
      db.users = db.users.filter(u => u.id !== p[0]); return [{}];
    }
    throw new Error('SQL ngoài dự kiến (conn): ' + s);
  }
};
const pool = {
  async getConnection() { return conn; },
  async query(sql, p = []) {
    const s = norm(sql);
    if (s === 'SELECT role FROM users WHERE id = ?') return [db.users.filter(u => u.id === p[0]).map(u => ({ role: u.role }))];
    if (s.startsWith('SELECT (SELECT COUNT(*) FROM users) AS users')) return [[{ users: db.users.length, admins: db.users.filter(u => u.role === 'admin').length, projects: db.projects.length, tasks: db.tasks.length, comments: 0 }]];
    if (s.startsWith('SELECT u.id, u.full_name')) return [db.users.map(u => ({ ...u, project_count: 0, task_count: 0 }))];
    if (s.startsWith('SELECT p.id, p.name, p.owner_id')) return [db.projects.map(x => ({ ...x, owner_name: 'x', owner_email: 'x', member_count: 0, task_count: 0 }))];
    if (s === 'UPDATE users SET role = ? WHERE id = ?') { const u = db.users.find(x => x.id === p[1]); if (u) u.role = p[0]; return [{ affectedRows: u ? 1 : 0 }]; }
    if (s === 'SELECT id, avatar_url FROM users WHERE id = ?') return [db.users.filter(u => u.id === p[0])];
    if (s === 'SELECT id FROM projects WHERE owner_id = ?') return [db.projects.filter(x => x.owner_id === p[0]).map(x => ({ id: x.id }))];
    if (s === 'SELECT id FROM projects WHERE id = ?') return [db.projects.filter(x => x.id === p[0]).map(x => ({ id: x.id }))];
    if (s === 'SELECT project_id, user_id FROM project_members WHERE project_id IN (?)') return [db.members.filter(m => p[0].includes(m.project_id))];
    if (s === 'SELECT user_id FROM project_members WHERE project_id = ?') return [db.members.filter(m => m.project_id === p[0])];
    throw new Error('SQL ngoài dự kiến: ' + s);
  }
};
const tok = (id) => ({ Authorization: 'Bearer ' + jwt.sign({ id, email: 'x', role: 'user' }, 'test_secret') }); // JWT luôn ghi role=user: quyền phải đọc từ CSDL

(async () => {
  const [adminRoutes] = loadWithPool(pool, ['admin.routes.js']);
  const app = express(); app.use(express.json()); app.use('/api/admin', adminRoutes);
  const { server, base } = await listen(app);

  console.log('Phân quyền truy cập');
  let r = await call(base, 'GET', '/api/admin/users');
  check('Không token -> 401', r.status === 401, r.status);
  r = await call(base, 'GET', '/api/admin/users', null, tok(2));
  check('User thường -> 403', r.status === 403, r.status);
  check('Thông điệp 403 không chứa "xác thực"/"token" (tránh tự đăng xuất)', !/xác thực|token/i.test(r.json.message), r.json.message);
  r = await call(base, 'GET', '/api/admin/users', null, tok(1));
  check('Admin (role đọc từ CSDL, JWT ghi user) -> 200', r.status === 200 && r.json.length === 3, r.status);
  r = await call(base, 'GET', '/api/admin/stats', null, tok(1));
  check('Thống kê trả đủ số liệu', r.status === 200 && r.json.users === 3 && r.json.admins === 1, JSON.stringify(r.json));
  r = await call(base, 'GET', '/api/admin/projects', null, tok(1));
  check('Danh sách mọi dự án', r.status === 200 && r.json.length === 2);

  console.log('Đổi vai trò');
  r = await call(base, 'PUT', '/api/admin/users/2/role', { role: 'superuser' }, tok(1));
  check('role không hợp lệ -> 400', r.status === 400);
  r = await call(base, 'PUT', '/api/admin/users/1/role', { role: 'user' }, tok(1));
  check('Admin không tự hạ quyền mình -> 400', r.status === 400 && db.users[0].role === 'admin');
  r = await call(base, 'PUT', '/api/admin/users/99/role', { role: 'admin' }, tok(1));
  check('Người dùng không tồn tại -> 404', r.status === 404);
  r = await call(base, 'PUT', '/api/admin/users/2/role', { role: 'admin' }, tok(2));
  check('User thường tự nâng quyền -> 403, vai trò không đổi', r.status === 403 && db.users[1].role === 'user');
  r = await call(base, 'PUT', '/api/admin/users/2/role', { role: 'admin' }, tok(1));
  check('Admin nâng user lên admin -> 200', r.status === 200 && db.users[1].role === 'admin');
  r = await call(base, 'GET', '/api/admin/users', null, tok(2));
  check('Người vừa được nâng có quyền ngay (token cũ vẫn dùng được)', r.status === 200);
  r = await call(base, 'PUT', '/api/admin/users/2/role', { role: 'user' }, tok(1));
  check('Hạ quyền lại về user -> 200', r.status === 200 && db.users[1].role === 'user');
  r = await call(base, 'GET', '/api/admin/users', null, tok(2));
  check('Bị hạ quyền thì mất quyền ngay -> 403', r.status === 403);

  console.log('Xóa người dùng');
  r = await call(base, 'DELETE', '/api/admin/users/1', null, tok(1));
  check('Admin không tự xóa mình -> 400', r.status === 400 && db.users.length === 3);
  r = await call(base, 'DELETE', '/api/admin/users/2', null, tok(3));
  check('User thường xóa người khác -> 403', r.status === 403 && db.users.length === 3);
  r = await call(base, 'DELETE', '/api/admin/users/99', null, tok(1));
  check('Xóa người không tồn tại -> 404', r.status === 404);
  r = await call(base, 'DELETE', '/api/admin/users/2', null, tok(1));
  check('Xóa user có dự án + task ở dự án người khác -> 200 (không vướng khóa ngoại)', r.status === 200, r.status + ' ' + JSON.stringify(r.json));
  check('User bị xóa khỏi CSDL', !db.users.some(u => u.id === 2));
  check('Dự án do user đó làm chủ bị xóa theo', !db.projects.some(x => x.id === 10) && db.projects.some(x => x.id === 11));
  check('Task họ tạo ở dự án người khác chuyển cho chủ dự án', db.tasks.find(t => t.id === 101).creator_id === 3);
  check('Giao dịch được COMMIT', log.includes('COMMIT') && !log.includes('ROLLBACK'));

  console.log('Xóa dự án');
  r = await call(base, 'DELETE', '/api/admin/projects/11', null, tok(3));
  check('User thường xóa dự án qua API admin -> 403', r.status === 403 && db.projects.length === 1);
  r = await call(base, 'DELETE', '/api/admin/projects/999', null, tok(1));
  check('Dự án không tồn tại -> 404', r.status === 404);
  r = await call(base, 'DELETE', '/api/admin/projects/11', null, tok(1));
  check('Admin xóa dự án bất kỳ -> 200', r.status === 200 && db.projects.length === 0);

  server.close();
  summary('Kết quả admin.test.js');
})().catch(e => { console.error(e); process.exit(1); });
