if (Auth.token) location.replace('dashboard.html');

// Email phải ĐÚNG định dạng và đúng tên miền cho phép (ten@gmail.com, ten@ut.edu.vn, ...). Sai là báo "Email sai".
const EMAIL_RE = /^[a-z0-9._%+-]+@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;
const EMAIL_ALLOWED = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.com.vn', 'outlook.com', 'outlook.com.vn', 'hotmail.com', 'live.com', 'icloud.com']);
const EMAIL_EDU_RE = /\.edu(\.vn)?$/;   // @ut.edu.vn, @uth.edu.vn, @hcmut.edu.vn...
const EMAIL_MSG = 'Email sai! Hãy nhập đúng định dạng, ví dụ ten@gmail.com hoặc ten@ut.edu.vn.';
// Trả về chuỗi lỗi hoặc '' nếu email hợp lệ
function checkEmail(raw) {
    const e = String(raw || '').trim().toLowerCase();
    if (!e) return 'Vui lòng nhập email.';
    const [local, domain] = e.split('@');
    if (e.length > 254 || e.includes('..') || !local || local.length > 64 || local.startsWith('.') || local.endsWith('.') || !EMAIL_RE.test(e)) return EMAIL_MSG;
    return EMAIL_ALLOWED.has(domain) || EMAIL_EDU_RE.test(domain) ? '' : EMAIL_MSG;
}
const forms = { login: $('#form-login'), register: $('#form-register'), forgot: $('#form-forgot') };
const tabs = { login: $('#tab-login'), register: $('#tab-register') };

function showTab(name) {
    Object.keys(forms).forEach((k) => forms[k].classList.toggle('hidden', k !== name));
    const f = forms[name]; f.classList.remove('fade-in'); void f.offsetWidth; f.classList.add('fade-in');
    Object.keys(tabs).forEach((k) => tabs[k].classList.toggle('active', k === name));
}
tabs.login.onclick = () => showTab('login');
tabs.register.onclick = () => showTab('register');
$('#link-forgot').onclick = (e) => { e.preventDefault(); showTab('forgot'); $('#f-email').value = $('#l-email').value; };
$('#link-back').onclick = (e) => { e.preventDefault(); showTab('login'); };

async function doLogin(email, password) {
    const data = await api('/auth/login', { method: 'POST', body: { email, password }, auth: false });
    Auth.save(data.token, data.user);
    go('dashboard.html');
}

forms.login.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#l-email').value.trim();
    const pass = $('#l-pass').value;
    const err = $('#l-err'); err.textContent = '';
    { const m = checkEmail(email); if (m) { err.textContent = m; return; } }
    if (!pass) { err.textContent = 'Vui lòng nhập mật khẩu.'; return; }
    const btn = $('#l-btn'); btn.disabled = true;
    try { await doLogin(email, pass); }
    catch (ex) { err.textContent = ex.message; btn.disabled = false; }
});

forms.register.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#r-name').value.trim();
    const email = $('#r-email').value.trim();
    const pass = $('#r-pass').value;
    const err = $('#r-err'); err.textContent = '';
    if (!name) { err.textContent = 'Vui lòng nhập họ tên.'; return; }
    { const m = checkEmail(email); if (m) { err.textContent = m; return; } }
    if (pass.length < 6) { err.textContent = 'Mật khẩu tối thiểu 6 ký tự.'; return; }
    if (pass !== $('#r-pass2').value) { err.textContent = 'Mật khẩu nhập lại không khớp.'; return; }
    const btn = $('#r-btn'); btn.disabled = true;
    try {
        await api('/auth/register', { method: 'POST', body: { full_name: name, email, password: pass }, auth: false });
        await doLogin(email, pass); // đăng ký xong tự đăng nhập
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
});

forms.forgot.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#f-email').value.trim();
    const err = $('#f-err'); err.textContent = '';
    const ok = $('#f-ok'); ok.classList.add('hidden');
    { const m = checkEmail(email); if (m) { err.textContent = m; return; } }
    const btn = $('#f-btn'); btn.disabled = true;
    try {
        const r = await api('/auth/forgot-password', { method: 'POST', body: { email }, auth: false });
        ok.replaceChildren(
            h('div', { class: 'with-ic', style: 'font-weight:600' }, icon('envelope', 18), 'Hãy kiểm tra email của bạn'),
            h('div', { class: 'small', style: 'margin-top:6px', text: `Nếu ${email} đã đăng ký, bạn sẽ nhận được thư chứa liên kết đặt lại mật khẩu trong ít phút (hiệu lực 1 giờ). Không thấy thư? Hãy xem mục Spam/Quảng cáo.` }));
        // Chế độ DEMO (server bật RESET_SHOW_LINK): nhận được liên kết để dùng thử ngay, không cần email
        if (r.dev_reset_link && /^https?:\/\//.test(r.dev_reset_link)) {
            ok.append(h('div', { class: 'small', style: 'margin-top:8px' },
                h('b', { text: 'Chế độ demo: ' }), h('a', { id: 'dev-link', href: r.dev_reset_link, text: 'Nhấp vào đây để đặt lại mật khẩu' })));
        }
        ok.classList.remove('hidden');
        startCooldown(btn, 60);   // chống bấm liên tục; sau 60 giây cho gửi lại
        return;
    } catch (ex) { err.textContent = ex.message; }
    btn.disabled = false;
});

// Nút "Gửi lại" đếm ngược để người dùng biết thư đã gửi và không bấm dồn
function startCooldown(btn, secs) {
    const label = 'Gửi lại liên kết';
    let left = secs;
    btn.disabled = true;
    const tick = () => {
        if (left <= 0) { btn.disabled = false; btn.textContent = label; return; }
        btn.textContent = `${label} (${left}s)`; left--; setTimeout(tick, 1000);
    };
    tick();
}
