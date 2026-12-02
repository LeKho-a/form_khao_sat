// Chỉ cho quản trị viên (users.role = 'admin') đi tiếp.
// Đọc vai trò từ CSDL thay vì tin JWT: admin bị hạ quyền sẽ mất quyền ngay, không phải chờ token hết hạn.
const db = require('./db');

module.exports = async function requireAdmin(req, res, next) {
    try {
        const [rows] = await db.query('SELECT role FROM users WHERE id = ?', [req.user.id]);
        if (!rows.length || rows[0].role !== 'admin') {
            // Tránh các từ "xác thực"/"token" để giao diện không tự đăng xuất người dùng thường
            return res.status(403).json({ message: 'Chỉ quản trị viên mới được thực hiện thao tác này!' });
        }
        return next();
    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: 'Lỗi máy chủ nội bộ!' });
    }
};
