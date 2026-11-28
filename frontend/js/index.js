// Chuyển hướng theo trạng thái đăng nhập (tách khỏi index.html để CSP không cần 'unsafe-inline' cho script)
location.replace(localStorage.getItem('tm_token') ? 'dashboard.html' : 'login.html');
