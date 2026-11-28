// Kiểm thử tiêu đề bảo mật (security-headers.js) và việc giao diện tương thích với CSP
const fs = require('fs');
const path = require('path');
const express = require('express');
const { B, check, summary, listen, call } = require('./_harness');
const securityHeaders = require(path.join(B, 'security-headers.js'));
const FRONT = path.join(B, '..', 'frontend');

(async () => {
  const app = express();
  app.use(securityHeaders);
  app.get('/api/ping', (req, res) => res.json({ ok: true }));
  app.use(express.static(FRONT));
  const { server, base } = await listen(app);

  console.log('Tiêu đề phản hồi');
  const r = await call(base, 'GET', '/login.html');
  const csp = r.headers.get('content-security-policy') || '';
  check('Có Content-Security-Policy', csp.length > 0);
  check('CSP: script-src chỉ cùng nguồn, không unsafe-inline/unsafe-eval', /script-src 'self'(;|$)/.test(csp) && !/script-src[^;]*unsafe/.test(csp));
  check("CSP: frame-ancestors 'none', object-src 'none', base-uri 'self'", /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp));
  check('Có Cross-Origin-Opener-Policy: same-origin', r.headers.get('cross-origin-opener-policy') === 'same-origin');
  check('Có X-Frame-Options: DENY', r.headers.get('x-frame-options') === 'DENY');
  check('Có X-Content-Type-Options: nosniff', r.headers.get('x-content-type-options') === 'nosniff');
  check('Có Referrer-Policy', !!r.headers.get('referrer-policy'));
  const a = await call(base, 'GET', '/api/ping');
  check('Phản hồi API (JSON) cũng có đủ tiêu đề', a.status === 200 && !!a.headers.get('content-security-policy') && a.headers.get('x-frame-options') === 'DENY');
  process.env.CSP_CONNECT_SRC = 'https://form-khao-sat.onrender.com';
  check('CSP_CONNECT_SRC thêm được nguồn API ngoài vào connect-src', /connect-src 'self' https:\/\/form-khao-sat\.onrender\.com/.test(securityHeaders.buildCsp()));
  delete process.env.CSP_CONNECT_SRC;

  console.log('Giao diện tương thích CSP và đã tối ưu');
  const htmls = fs.readdirSync(FRONT).filter(f => f.endsWith('.html'));
  const read = f => fs.readFileSync(path.join(FRONT, f), 'utf8');
  check('Không trang nào còn <script> nội tuyến', htmls.every(f => !/<script(?![^>]*\bsrc=)[^>]*>/i.test(read(f))));
  check('Không có thuộc tính sự kiện nội tuyến (onclick=...)', htmls.every(f => !/\son[a-z]+\s*=/i.test(read(f))));
  check('Mọi <script src> đều có defer', htmls.every(f => (read(f).match(/<script\b[^>]*\bsrc=/g) || []).every(t => /defer/.test(t)) ));
  check('Mọi trang có meta description', htmls.every(f => /<meta name="description" content="[^"]{20,}"/.test(read(f))));
  check('login.html và reset.html có thẻ <main>', /<main\b/.test(read('login.html')) && /<main\b/.test(read('reset.html')));
  check('Các ô <select> lọc đều có aria-label', ['board.html', 'my-tasks.html'].every(f => (read(f).match(/<select\b[^>]*>/g) || []).every(t => /aria-label=/.test(t))));
  check('Nút hành động chính có aria-label (ui.js)', /'aria-label':\s*act\.label/.test(fs.readFileSync(path.join(FRONT, 'js', 'ui.js'), 'utf8')));
  const css = fs.readFileSync(path.join(FRONT, 'css', 'style.css'), 'utf8');
  check('Hoạt ảnh thanh tiến độ và khung chờ dùng transform/opacity', /@keyframes growW\{from\{transform:scaleX\(0\)\}\}/.test(css) && !/@keyframes shimmer/.test(css));
  const server_js = fs.readFileSync(path.join(B, 'server.js'), 'utf8');
  check('server.js gắn middleware securityHeaders trước các route', server_js.indexOf('app.use(securityHeaders)') > 0 && server_js.indexOf('app.use(securityHeaders)') < server_js.indexOf("app.use('/api/auth'"));

  server.close(); summary('security-headers.test.js');
})().catch(e => { console.error(e); process.exit(1); });
