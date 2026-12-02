// Trang quản trị. Ẩn/hiện ở giao diện chỉ để gọn; quyền thật được kiểm tra ở máy chủ (/api/admin/*).
Auth.require();
if (!Auth.user || Auth.user.role !== 'admin') location.replace('dashboard.html');

renderTopbar();
setPageHead({ crumb: ['Quản trị'], title: 'Quản trị hệ thống' });

const ad = { users: [], projects: [], q: '' };
const me = () => (Auth.user || {}).id;

function statCard(label, value, ico, cls) {
    return h('div', { class: 'card stat' },
        h('div', { class: 'icon ' + cls }, icon(ico, 28)),
        h('div', null, h('div', { class: 'num', text: String(value) }), h('div', { class: 'muted small', text: label })));
}

async function loadStats() {
    const s = await api('/admin/stats');
    $('#ad-stats').replaceChildren(
        statCard('Người dùng', s.users, 'users', 'ic-blue'), statCard('Quản trị viên', s.admins, 'shield', 'ic-teal'),
        statCard('Dự án', s.projects, 'folders', 'ic-orange'), statCard('Công việc', s.tasks, 'clipboard', 'ic-red'));
}

async function changeRole(u, role) {
    const label = role === 'admin' ? 'quản trị viên' : 'người dùng thường';
    if (!(await confirmBox(`Đổi vai trò của "${u.full_name}" thành ${label}?`))) return;
    try {
        await api(`/admin/users/${u.id}/role`, { method: 'PUT', body: { role } });
        toast('Đã cập nhật vai trò', 'success');
        await refresh();
    } catch (ex) { toast(ex.message, 'error'); }
}

async function removeUser(u) {
    const ok = await confirmBox(`Xóa tài khoản "${u.full_name}" (${u.email})? Các dự án họ làm chủ sẽ bị xóa cùng, không thể khôi phục.`, 'Xóa người dùng');
    if (!ok) return;
    try {
        await api('/admin/users/' + u.id, { method: 'DELETE' });
        toast('Đã xóa người dùng', 'success');
        await refresh();
    } catch (ex) { toast(ex.message, 'error'); }
}

async function removeProject(p) {
    const ok = await confirmBox(`Xóa dự án "${p.name}"? Toàn bộ task và bình luận sẽ mất vĩnh viễn.`, 'Xóa dự án');
    if (!ok) return;
    try {
        await api('/admin/projects/' + p.id, { method: 'DELETE' });
        toast('Đã xóa dự án', 'success');
        await refresh();
    } catch (ex) { toast(ex.message, 'error'); }
}

function renderUsers() {
    const kw = ad.q.trim().toLowerCase();
    const rows = ad.users.filter((u) => !kw || u.full_name.toLowerCase().includes(kw) || u.email.toLowerCase().includes(kw));
    if (!rows.length) { $('#ad-users').replaceChildren(emptyState('users', 'Không có người dùng nào', null, null, true)); return; }
    $('#ad-users').replaceChildren(h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['Người dùng', 'Email', 'Vai trò', 'Dự án', 'Việc được giao', 'Ngày tạo', ''].map((t) => h('th', { text: t })))),
        h('tbody', null, rows.map((u) => {
            const self = u.id === me();
            const isAdmin = u.role === 'admin';
            return h('tr', null,
                h('td', null, h('span', { style: 'display:inline-flex;gap:8px;align-items:center' }, avatar(u.full_name, false, u.avatar_url), u.full_name, self ? h('span', { class: 'muted small', text: '(bạn)' }) : null)),
                h('td', { text: u.email }),
                h('td', null, h('span', { class: 'badge ' + (isAdmin ? 'b-owner' : 'b-member'), text: isAdmin ? 'Quản trị viên' : 'Người dùng' })),
                h('td', { text: String(u.project_count) }),
                h('td', { text: String(u.task_count) }),
                h('td', { text: fmtDate(u.created_at) }),
                h('td', null, self ? h('span', { class: 'muted small', text: '—' }) : h('div', { style: 'display:flex;gap:6px;justify-content:flex-end' },
                    h('button', { class: 'btn sm', type: 'button', 'data-act': 'role', text: isAdmin ? 'Hạ xuống user' : 'Nâng lên admin', onclick: () => changeRole(u, isAdmin ? 'user' : 'admin') }),
                    h('button', { class: 'btn sm danger', type: 'button', 'data-act': 'delete', text: 'Xóa', onclick: () => removeUser(u) }))));
        })))));
}

function renderProjects() {
    if (!ad.projects.length) { $('#ad-projects').replaceChildren(emptyState('folders', 'Chưa có dự án nào', null, null, true)); return; }
    $('#ad-projects').replaceChildren(h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' },
        h('thead', null, h('tr', null, ['Dự án', 'Chủ dự án', 'Thành viên', 'Công việc', 'Ngày tạo', ''].map((t) => h('th', { text: t })))),
        h('tbody', null, ad.projects.map((p) => h('tr', null,
            h('td', null, h('a', { href: 'board.html?project=' + p.id, text: p.name })),
            h('td', { text: `${p.owner_name} (${p.owner_email})` }),
            h('td', { text: String(p.member_count) }),
            h('td', { text: String(p.task_count) }),
            h('td', { text: fmtDate(p.created_at) }),
            h('td', null, h('div', { style: 'display:flex;justify-content:flex-end' },
                h('button', { class: 'btn sm danger', type: 'button', 'data-act': 'delete-project', text: 'Xóa', onclick: () => removeProject(p) })))))))));
}

async function refresh() {
    const [users, projects] = await Promise.all([api('/admin/users'), api('/admin/projects'), loadStats()]);
    ad.users = users; ad.projects = projects;
    renderUsers(); renderProjects();
    refreshSidebarProjects();
}

$('#ad-q').addEventListener('input', debounce((e) => { ad.q = e.target.value; renderUsers(); }, 200));
$('#ad-users').replaceChildren(...skeletons(4, 'sk-row'));
refresh().catch((e) => {
    toast(e.message, 'error');
    if (e.status === 403) setTimeout(() => location.replace('dashboard.html'), 1200);
});
