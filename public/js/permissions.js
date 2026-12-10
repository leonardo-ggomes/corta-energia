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
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">Nenhuma permissão encontrada para os filtros selecionados.</td></tr>`;
        return;
    }

    tbody.innerHTML = permissions.map(p => {
        const statusClass = p.status === 'ACTIVE' ? 'status-active' : 'status-revoked';
        const statusText = p.status === 'ACTIVE' ? 'Ativa' : 'Revogada';

        return `
            <tr>
                <td>
                    <div class="cell-primary">${escapeHtml(p.user_name)}</div>
                    <div class="cell-sub">${escapeHtml(p.user_email)}</div>
                </td>
                <td>
                    <div class="cell-primary">${escapeHtml(p.room_name)}</div>
                    <div class="cell-sub"><span class="code-badge" style="font-size:0.7rem;">${escapeHtml(p.room_code)}</span>${p.room_block ? ` · ${escapeHtml(p.room_block)}` : ''}</div>
                </td>
                <td>
                    <div style="font-size: 0.8rem; color: var(--text-secondary);">${escapeHtml(p.granted_by_name || 'Sistema')}</div>
                    <div class="cell-sub">${formatDate(p.created_at)}</div>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">${statusText}</span>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    ${p.status === 'ACTIVE' ? `
                        <div class="table-actions">
                            <button class="btn-table-icon danger" onclick="revokePermission(${p.id}, '${escapeHtml(p.user_name)}', '${escapeHtml(p.room_name)}')" title="Revogar permissão">
                                <svg class="btn-svg" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                            </button>
                        </div>
                    ` : `
                        <span style="color: var(--text-muted); font-size: 0.74rem;">—</span>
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
