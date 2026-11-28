// Tiện ích dùng chung cho các bộ kiểm thử: thay db.js bằng CSDL giả lập, dựng app Express thật, gọi HTTP thật.
const path = require('path');
const Module = require('module');
const B = path.join(__dirname, '..');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' -> ' + extra : '')); }
}
function summary(title) {
  console.log(`\n${title}: ${pass} PASS, ${fail} FAIL`);
  process.exit(fail ? 1 : 0);
}

// Nạp module của dự án nhưng thay './db' bằng pool giả
function loadWithPool(pool, files) {
  const orig = Module._load;
  Module._load = function (request) {
    if (request === './db') return pool;
    return orig.apply(this, arguments);
  };
  try { return files.map(f => require(path.join(B, f))); }
  finally { Module._load = orig; }
}

async function listen(app) {
  return new Promise(resolve => { const s = app.listen(0, () => resolve({ server: s, base: 'http://127.0.0.1:' + s.address().port })); });
}
async function call(base, method, url, body, headers = {}) {
  const r = await fetch(base + url, { method, headers: Object.assign(body ? { 'Content-Type': 'application/json' } : {}, headers), body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.clone().json(); } catch (e) {}
  return { status: r.status, json, headers: r.headers, res: r };
}
module.exports = { B, check, summary, loadWithPool, listen, call };
