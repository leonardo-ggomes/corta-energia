/**
 * SENTRY - Gestão de Permissões de Acesso Físico
 */

document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    loadPermissions();
    loadFiltersDropdowns();

    document.getElementById('filter-perm-user').addEventListener('change', loadPermissions);
    document.getElementById('filter-perm-room').addEventListener('change', loadPermissions);
    document.getElementById('filter-perm-status').addEventListener('change', loadPermissions);

    document.getElementById('btn-open-modal-perm').addEventListener('click', () => openPermModal());
    document.getElementById('form-perm').addEventListener('submit', handleGrantPermission);
});

async function loadFiltersDropdowns() {
    try {
        const [usersRes, roomsRes] = await Promise.all([
            apiFetch('/users?status=ACTIVE'),
            apiFetch('/rooms?status=ACTIVE')
        ]);

        const users = usersRes?.data?.users || [];
        const rooms = roomsRes?.data?.rooms || [];

        // Filtros da barra
        const filterUser = document.getElementById('filter-perm-user');
        filterUser.innerHTML = '<option value="">Todos os usuários</option>' +
            users.map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.job_title || 'Docente')})</option>`).join('');

        const filterRoom = document.getElementById('filter-perm-room');
        filterRoom.innerHTML = '<option value="">Todas as salas</option>' +
            rooms.map(r => `<option value="${r.id}">${escapeHtml(r.room_code)} - ${escapeHtml(r.name)}</option>`).join('');

        // Selects do modal
        const modalUser = document.getElementById('perm-user-select');
        modalUser.innerHTML = '<option value="">Selecione o usuário...</option>' +
            users.map(u => `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)})</option>`).join('');

        const modalRoom = document.getElementById('perm-room-select');
        modalRoom.innerHTML = '<option value="">Selecione a sala...</option>' +
            rooms.map(r => `<option value="${r.id}">${escapeHtml(r.room_code)} - ${escapeHtml(r.name)}</option>`).join('');

    } catch (err) {
        console.error('Erro ao carregar dropdowns:', err);
    }
}

async function loadPermissions() {
    const user_id = document.getElementById('filter-perm-user').value;
    const room_id = document.getElementById('filter-perm-room').value;
    const status = document.getElementById('filter-perm-status').value;

    try {
        let endpoint = '/permissions?';
        if (user_id) endpoint += `user_id=${user_id}&`;
        if (room_id) endpoint += `room_id=${room_id}&`;
        if (status) endpoint += `status=${status}&`;

        const response = await apiFetch(endpoint);
        const permissions = response?.data?.permissions || [];

        renderPermissionsTable(permissions);
    } catch (err) {
        showToast(`Erro ao carregar permissões: ${err.message}`, 'danger');
    }
}

function renderPermissionsTable(permissions) {
    const tbody = document.getElementById('tbody-permissions');
    if (!permissions || permissions.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 24px; color: var(--text-muted);">Nenhuma permissão encontrada para os filtros selecionados.</td></tr>`;
        return;
    }

    tbody.innerHTML = permissions.map(p => {
        const statusClass = p.status === 'ACTIVE' ? 'status-active' : 'status-revoked';
        const statusText = p.status === 'ACTIVE' ? 'Ativa' : 'Revogada';

        return `
            <tr>
                <td>
                    <div style="font-weight: 600; color: #fff;">${escapeHtml(p.user_name)}</div>
                    <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(p.user_job_title || 'Docente')}</div>
                </td>
                <td>${escapeHtml(p.user_email)}</td>
                <td>
                    <div style="font-weight: 500; color: #fff;">${escapeHtml(p.room_name)}</div>
                    <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(p.room_block || 'Bloco Geral')}</div>
                </td>
                <td>
                    <span class="code-badge">${escapeHtml(p.room_code)}</span>
                </td>
                <td style="font-size: 0.82rem; color: var(--text-secondary);">
                    ${escapeHtml(p.granted_by_name || 'Sistema')}
                </td>
                <td style="font-size: 0.82rem; white-space: nowrap;">
                    ${formatDate(p.created_at)}
                </td>
                <td>
                    <span class="status-pill ${statusClass}">
                        ${statusText}
                    </span>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    ${p.status === 'ACTIVE' ? `
                        <button class="btn btn-danger btn-sm" onclick="revokePermission(${p.id}, '${escapeHtml(p.user_name)}', '${escapeHtml(p.room_name)}')" title="Revogar Permissão">
                            Revogar
                        </button>
                    ` : `
                        <span style="color: var(--text-muted); font-size: 0.78rem;">Revogada</span>
                    `}
                </td>
            </tr>
        `;
    }).join('');
}

function openPermModal() {
    document.getElementById('form-perm').reset();
    document.getElementById('modal-perm').classList.add('open');
}

function closePermModal() {
    document.getElementById('modal-perm').classList.remove('open');
}

async function handleGrantPermission(e) {
    e.preventDefault();
    const user_id = document.getElementById('perm-user-select').value;
    const room_id = document.getElementById('perm-room-select').value;

    try {
        const response = await apiFetch('/permissions', {
            method: 'POST',
            body: { user_id, room_id }
        });
        showToast(response.message, 'success');
        closePermModal();
        loadPermissions();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function revokePermission(id, userName, roomName) {
    if (!confirm(`Deseja revogar a permissão de ${userName} para acessar a sala ${roomName}?`)) return;

    try {
        const response = await apiFetch(`/permissions/${id}`, { method: 'DELETE' });
        showToast(response.message, 'success');
        loadPermissions();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}
