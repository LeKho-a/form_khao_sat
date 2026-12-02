// Kiểm tra email NGHIÊM NGẶT: đúng định dạng VÀ tên miền thuộc danh sách cho phép.
// Hợp lệ:   ten@gmail.com, ten@ut.edu.vn, ten@uth.edu.vn, ten@yahoo.com ...
// Không hợp lệ (báo "Email sai"): ten@gmail, ten@ail.com, ten@gmial.com, ten@@x.com, ten@abc.xyz ...
//
// Muốn thêm tên miền khác: đặt biến môi trường ALLOWED_EMAIL_DOMAINS="congty.com,abc.vn" (ngăn cách bằng dấu phẩy)
const LABEL = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
const STRICT_EMAIL = new RegExp(`^[a-z0-9._%+-]+@(?:${LABEL}\\.)+[a-z]{2,24}$`, 'i');

const ALLOWED_DOMAINS = new Set([
    'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.com.vn', 'outlook.com', 'outlook.com.vn',
    'hotmail.com', 'live.com', 'icloud.com',
    ...String(process.env.ALLOWED_EMAIL_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean)
]);
// Mọi email trường học: @ut.edu.vn, @uth.edu.vn, @hcmut.edu.vn, ... (đuôi .edu.vn hoặc .edu)
const EDU_RE = /\.edu(\.vn)?$/;

const MSG = 'Email sai! Hãy nhập đúng định dạng, ví dụ ten@gmail.com hoặc ten@ut.edu.vn.';

function normalizeEmail(v) { return typeof v === 'string' ? v.trim().toLowerCase() : ''; }

function isAllowedDomain(domain) { return ALLOWED_DOMAINS.has(domain) || EDU_RE.test(domain); }

function isValidEmail(v) {
    const e = normalizeEmail(v);
    if (!e || e.length > 254 || e.includes('..')) return false;
    const [local, domain] = e.split('@');
    if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.')) return false;
    return STRICT_EMAIL.test(e) && isAllowedDomain(domain);
}

// Trả về chuỗi lỗi (tiếng Việt) hoặc null nếu email hợp lệ
function emailError(v) {
    if (!normalizeEmail(v)) return 'Vui lòng nhập email!';
    return isValidEmail(v) ? null : MSG;
}

module.exports = { isValidEmail, normalizeEmail, emailError, EMAIL_MESSAGE: MSG };
