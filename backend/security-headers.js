// Middleware gửi các tiêu đề bảo mật (CSP, COOP, X-Frame-Options, nosniff, Referrer-Policy).
// Gắn trước mọi route trong server.js. Có thể thêm nguồn API khác qua biến môi trường CSP_CONNECT_SRC.
function buildCsp() {
    const connect = ["'self'"].concat((process.env.CSP_CONNECT_SRC || '').split(/\s+/).filter(Boolean));
    return [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",   // giao diện dùng thuộc tính style="" nội tuyến
        "img-src 'self' data: blob: https:",
        "font-src 'self' data:",
        'connect-src ' + connect.join(' '),
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'"
    ].join('; ');
}

function securityHeaders(req, res, next) {
    res.setHeader('Content-Security-Policy', buildCsp());
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
}

module.exports = securityHeaders;
module.exports.buildCsp = buildCsp;
