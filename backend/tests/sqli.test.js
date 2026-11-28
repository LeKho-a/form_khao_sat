// Kiểm thử phòng chống SQL Injection: (1) chạy thật các route với payload tấn công, (2) quét mã nguồn tìm chỗ nối chuỗi vào SQL
const fs = require('fs');
const path = require('path');
const express = require('express');
const { B, check, summary, loadWithPool, listen, call } = require('./_harness');
process.env.JWT_SECRET = 'test_secret';

const log = []; const users = [{ id: 1, full_name: 'Admin', email: 'admin@uth.edu.vn', password_hash: '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi', role: 'user' }];
const pool = {
  async query(sql, p = []) {
    const s = sql.replace(/\s+/g, ' ').trim(); log.push({ sql: s, params: p });
    // Giả lập đúng như MySQL: tham số được so sánh như GIÁ TRỊ, không bao giờ được hiểu là SQL
    if (s === 'SELECT id FROM users WHERE email = ?') return [users.filter(u => u.email === p[0]).map(u => ({ id: u.id }))];
    if (s === 'SELECT * FROM users WHERE email = ?') return [users.filter(u => u.email === p[0])];
    if (s.startsWith('INSERT INTO users')) { users.push({ id: users.length + 1, full_name: p[0], email: p[1], password_hash: p[2], role: p[3] }); return [{}]; }
    throw new Error('SQL ngoài dự kiến: ' + s);
  }
};
const placeholders = s => (s.match(/\?/g) || []).length;
const PAYLOADS = ["' OR '1'='1", "admin@uth.edu.vn' --", "'; DROP TABLE users; --", "' UNION SELECT * FROM users --", '" OR ""="'];

(async () => {
  const [authRoutes] = loadWithPool(pool, ['auth.routes.js']);
  const app = express(); app.use(express.json()); app.use('/api/auth', authRoutes);
  const { server, base } = await listen(app);

  console.log('Tấn công qua API đăng nhập / đăng ký');
  let bypass = 0;
  for (const pl of PAYLOADS) {
    const r = await call(base, 'POST', '/api/auth/login', { email: pl, password: pl });
    if (r.status === 200) bypass++;
  }
  check('Không payload nào vượt qua được đăng nhập (5/5 bị từ chối)', bypass === 0);
  check('Payload "OR 1=1" ở ô email trả 401', (await call(base, 'POST', '/api/auth/login', { email: PAYLOADS[0], password: 'x' })).status === 401);
  check('Payload chèn dấu chú thích "--" sau email thật vẫn trả 401', (await call(base, 'POST', '/api/auth/login', { email: PAYLOADS[1], password: 'x' })).status === 401);

  log.length = 0;
  for (const pl of PAYLOADS) await call(base, 'POST', '/api/auth/login', { email: pl, password: 'x' });
  check('Mọi câu SQL chạy ra đều dùng dấu ? (prepared statement)', log.length === PAYLOADS.length && log.every(q => q.sql.includes('?')));
  check('Chuỗi tấn công không xuất hiện trong nội dung câu SQL', log.every((q, i) => !q.sql.includes(PAYLOADS[i]) && !/DROP|UNION|--/.test(q.sql)));
  check('Chuỗi tấn công chỉ nằm trong mảng tham số, nguyên vẹn', log.every((q, i) => q.params[0] === PAYLOADS[i]));
  check('Số dấu ? bằng số tham số ở mọi câu lệnh', log.every(q => placeholders(q.sql) === q.params.length));

  await call(base, 'POST', '/api/auth/register', { full_name: "Robert'); DROP TABLE users;--", email: 'bobby@uth.edu.vn', password: 'secret1' });
  const ins = log.find(q => q.sql.startsWith('INSERT INTO users'));
  check('Đăng ký với tên chứa mã SQL: lưu như dữ liệu thường', ins && ins.params[0] === "Robert'); DROP TABLE users;--" && !/DROP/.test(ins.sql));
  check('Bảng users vẫn nguyên vẹn sau các lần tấn công', users.length === 2 && users[0].email === 'admin@uth.edu.vn');

  console.log('Quét mã nguồn');
  const files = fs.readdirSync(B).filter(f => f.endsWith('.routes.js'));
  const unsafe = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(B, f), 'utf8');
    const re = /\.query\(\s*(`[^`]*`|'[^']*'\s*\+|"[^"]*"\s*\+)/g; let m;
    while ((m = re.exec(src))) { if (m[1].includes('${') || /['"]\s*\+$/.test(m[1])) unsafe.push(f + ': ' + m[1].slice(0, 50)); }
  }
  check('Chỉ 1 câu SQL có nội suy chuỗi trong toàn bộ *.routes.js', unsafe.length === 1 && unsafe[0].startsWith('task.routes.js'), JSON.stringify(unsafe));
  const task = fs.readFileSync(path.join(B, 'task.routes.js'), 'utf8');
  const pushes = [...task.matchAll(/sets\.push\(([^)]*)\)/g)].map(m => m[1].trim());
  check('Phần nội suy đó chỉ ghép các đoạn cố định dạng "cột = ?"', pushes.length > 0 && pushes.every(a => /^'[a-z_]+ = \?'$/.test(a)), pushes.join(' | '));
  check('Không có chỗ nào nối biến vào SQL bằng toán tử +', !files.some(f => /query\([^)]*['"]\s*\+\s*\w/.test(fs.readFileSync(path.join(B, f), 'utf8'))));
  const hasEscapeless = files.every(f => !/\.query\(\s*req\./.test(fs.readFileSync(path.join(B, f), 'utf8')));
  check('Không truyền trực tiếp dữ liệu request làm câu SQL', hasEscapeless);

  server.close(); summary('sqli.test.js');
})().catch(e => { console.error(e); process.exit(1); });
