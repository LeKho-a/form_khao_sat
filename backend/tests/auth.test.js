// Kiểm thử đăng ký, đăng nhập, JWT và middleware xác thực (bcrypt, jsonwebtoken, Express là thật; chỉ CSDL là giả lập)
process.env.JWT_SECRET = 'test_secret';
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { check, summary, loadWithPool, listen, call } = require('./_harness');

const users = []; let nextId = 1;
const pool = {
  async query(sql, p = []) {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s === 'SELECT id FROM users WHERE email = ?') return [users.filter(u => u.email === p[0]).map(u => ({ id: u.id }))];
    if (s === 'SELECT * FROM users WHERE email = ?') return [users.filter(u => u.email === p[0])];
    if (s.startsWith('INSERT INTO users')) { users.push({ id: nextId++, full_name: p[0], email: p[1], password_hash: p[2], role: p[3] }); return [{ insertId: nextId - 1 }]; }
    throw new Error('Câu SQL ngoài dự kiến: ' + s);
  }
};

(async () => {
  const [authRoutes, authenticate] = loadWithPool(pool, ['auth.routes.js', 'auth.middleware.js']);
  const app = express(); app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.get('/api/protected', authenticate, (req, res) => res.json({ user: req.user }));
  const { server, base } = await listen(app);

  console.log('Đăng ký');
  let r = await call(base, 'POST', '/api/auth/register', { full_name: 'An', email: 'an@uth.edu.vn', password: 'secret1' });
  check('Đăng ký hợp lệ trả 201', r.status === 201, r.status);
  check('Bản ghi được lưu vào CSDL', users.length === 1 && users[0].email === 'an@uth.edu.vn');
  check('Mật khẩu được băm, không lưu dạng gốc', users[0].password_hash !== 'secret1' && users[0].password_hash.startsWith('$2'));
  check('Mã băm bcrypt so khớp đúng mật khẩu', await bcrypt.compare('secret1', users[0].password_hash));
  check('Vai trò mặc định là user', users[0].role === 'user');
  r = await call(base, 'POST', '/api/auth/register', { full_name: 'An', email: 'an@uth.edu.vn', password: 'secret1' });
  check('Email trùng bị từ chối (400)', r.status === 400 && users.length === 1);
  r = await call(base, 'POST', '/api/auth/register', { email: 'x@uth.edu.vn', password: 'secret1' });
  check('Thiếu họ tên bị từ chối (400)', r.status === 400);
  r = await call(base, 'POST', '/api/auth/register', { full_name: 'B', email: 'b@uth.edu.vn', password: '123' });
  check('Mật khẩu dưới 6 ký tự bị máy chủ từ chối (400)', r.status === 400 && users.length === 1);

  console.log('Đăng nhập và JWT');
  r = await call(base, 'POST', '/api/auth/login', { email: 'an@uth.edu.vn', password: 'secret1' });
  check('Đăng nhập đúng trả 200 kèm token', r.status === 200 && r.json && typeof r.json.token === 'string', r.status);
  const token = r.json && r.json.token;
  const dec = jwt.verify(token, 'test_secret');
  check('Token chứa id, email, role và có hạn dùng', dec.id === 1 && dec.email === 'an@uth.edu.vn' && dec.role === 'user' && dec.exp > dec.iat);
  r = await call(base, 'POST', '/api/auth/login', { email: 'an@uth.edu.vn', password: 'sai' });
  const wrongPw = r;
  check('Sai mật khẩu trả 401', r.status === 401);
  r = await call(base, 'POST', '/api/auth/login', { email: 'khong@uth.edu.vn', password: 'secret1' });
  check('Email không tồn tại trả 401, cùng thông báo với sai mật khẩu', r.status === 401 && r.json.message === wrongPw.json.message);
  r = await call(base, 'POST', '/api/auth/login', { email: 'an@uth.edu.vn' });
  check('Thiếu mật khẩu trả 400', r.status === 400);

  console.log('Middleware xác thực');
  r = await call(base, 'GET', '/api/protected');
  check('Không có token trả 401', r.status === 401);
  r = await call(base, 'GET', '/api/protected', null, { Authorization: 'Bearer khong.hop.le' });
  check('Token sai trả 403', r.status === 403);
  const expired = jwt.sign({ id: 1 }, 'test_secret', { expiresIn: -10 });
  r = await call(base, 'GET', '/api/protected', null, { Authorization: 'Bearer ' + expired });
  check('Token hết hạn trả 403', r.status === 403);
  r = await call(base, 'GET', '/api/protected', null, { Authorization: 'Bearer ' + token });
  check('Token hợp lệ được truy cập, req.user đúng', r.status === 200 && r.json.user.id === 1);

  server.close(); summary('auth.test.js');
})().catch(e => { console.error(e); process.exit(1); });
