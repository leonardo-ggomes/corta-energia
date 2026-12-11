/**
 * SENTRY - Gestão de Salas
 */

document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    loadRooms();

    document.getElementById('filter-room-search').addEventListener('input', debounce(loadRooms, 300));
    document.getElementById('filter-room-status').addEventListener('change', loadRooms);

    document.getElementById('btn-open-modal-room').addEventListener('click', () => openRoomModal());
    document.getElementById('form-room').addEventListener('submit', handleSaveRoom);
});

async function loadRooms() {
    const search = document.getElementById('filter-room-search').value.trim();
    const status = document.getElementById('filter-room-status').value;

    try {
        let endpoint = '/rooms?';
        if (search) endpoint += `search=${encodeURIComponent(search)}&`;
        if (status) endpoint += `status=${encodeURIComponent(status)}&`;

        const response = await apiFetch(endpoint);
        const rooms = response?.data?.rooms || [];

        renderRoomsTable(rooms);
    } catch (err) {
        showToast(`Erro ao carregar salas: ${err.message}`, 'danger');
    }
}

function renderRoomsTable(rooms) {
    const tbody = document.getElementById('tbody-rooms');
    if (!rooms || rooms.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--text-muted);">Nenhuma sala encontrada.</td></tr>`;
        return;
    }

    tbody.innerHTML = rooms.map(r => {
        const isActive = r.status === 'ACTIVE';
        const statusClass = isActive ? 'status-active' : 'status-inactive';
        const statusText = isActive ? 'Ativa' : 'Inativa';
        const toggleLabel = isActive ? 'Desativar sala' : 'Ativar sala';

        const onlinePill = r.online_devices_count > 0
            ? `<span class="status-pill status-online"><span class="pulse-dot"></span>${r.online_devices_count}/${r.devices_count} online</span>`
            : (r.devices_count > 0 ? `<span class="status-pill status-offline">0/${r.devices_count} online</span>` : `<span style="color: var(--text-muted); font-size: 0.75rem;">Sem ESP32</span>`);

        return `
            <tr>
                <td>
                    <div class="cell-primary">${escapeHtml(r.name)}</div>
                    <div class="cell-sub"><span class="code-badge" style="font-size:0.7rem;">${escapeHtml(r.room_code)}</span>${r.map_area_id ? ` · ${escapeHtml(r.map_area_id)}` : ''}</div>
                </td>
                <td>${escapeHtml(r.block || '—')}</td>
                <td>${onlinePill}</td>
                <td>
                    <span style="font-weight: 600; color: var(--primary);">${r.authorized_users_count}</span>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">${statusText}</span>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <div class="table-actions">
                        <button class="btn-table-icon" onclick="openRoomDetailsModal(${r.id}, '${escapeHtml(r.name)}')" title="Ver detalhes e autorizados">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                        </button>
                        <button class="btn-table-icon" onclick="openRoomModal(${JSON.stringify(r).replace(/"/g, '&quot;')})" title="Editar sala">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        </button>
                        <button class="btn-table-icon ${isActive ? 'danger' : 'success'}" onclick="toggleRoomStatus(${r.id})" title="${toggleLabel}">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openRoomModal(room = null) {
    const modal = document.getElementById('modal-room');
    const title = document.getElementById('modal-room-title');
    const form = document.getElementById('form-room');

    form.reset();

    if (room) {
        title.textContent = 'Editar Sala';
        document.getElementById('room-id').value = room.id;
        document.getElementById('room-code').value = room.room_code;
        document.getElementById('room-name').value = room.name;
        document.getElementById('room-block').value = room.block || '';
        document.getElementById('room-desc').value = room.description || '';
    } else {
        title.textContent = 'Cadastrar Nova Sala';
        document.getElementById('room-id').value = '';
    }

    modal.classList.add('open');
}

function closeRoomModal() {
    document.getElementById('modal-room').classList.remove('open');
}

async function handleSaveRoom(e) {
    e.preventDefault();
    const id = document.getElementById('room-id').value;
    const room_code = document.getElementById('room-code').value.trim();
    const name = document.getElementById('room-name').value.trim();
    const block = document.getElementById('room-block').value.trim();
    const description = document.getElementById('room-desc').value.trim();

    const payload = { room_code, name, block, description };

    try {
        if (id) {
            await apiFetch(`/rooms/${id}`, { method: 'PUT', body: payload });
            showToast('Sala atualizada com sucesso!', 'success');
        } else {
            await apiFetch('/rooms', { method: 'POST', body: payload });
            showToast('Sala cadastrada com sucesso!', 'success');
        }
        closeRoomModal();
        loadRooms();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function toggleRoomStatus(id) {
    if (!confirm('Deseja realmente alterar a situação desta sala? Se desativada, nenhuma tentativa de acesso RFID será autorizada.')) return;
    try {
        const response = await apiFetch(`/rooms/${id}/status`, { method: 'PATCH' });
        showToast(response.message, 'success');
        loadRooms();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function openRoomDetailsModal(roomId, roomName) {
    document.getElementById('modal-details-title').textContent = `Detalhes: ${roomName}`;
    const devList = document.getElementById('room-devices-list');
    const userList = document.getElementById('room-users-list');

    devList.innerHTML = '<span style="color: var(--text-muted); font-size: 0.85rem;">Carregando dispositivos...</span>';
    userList.innerHTML = '<span style="color: var(--text-muted); font-size: 0.85rem;">Carregando autorizados...</span>';
    document.getElementById('modal-room-details').classList.add('open');

    try {
        const response = await apiFetch(`/rooms/${roomId}`);
        const { devices, authorizedUsers } = response.data;

        // Renderiza dispositivos
        if (!devices || devices.length === 0) {
            devList.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; padding: 8px 0;">Nenhum controlador ESP32 vinculado a esta sala.</div>';
        } else {
            devList.innerHTML = devices.map(d => `
                <div style="background: #F8FAFC; border: 1px solid var(--border-subtle); padding: 10px 14px; border-radius: var(--radius-md); margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
                    <div>
                        <span class="code-badge">${escapeHtml(d.device_id)}</span>
                        <span style="font-weight: 600; color: var(--text-primary); margin-left: 8px;">${escapeHtml(d.name)}</span>
                    </div>
                    <span class="status-pill ${d.connection_status === 'ONLINE' ? 'status-online' : 'status-offline'}">
                        ${d.connection_status}
                    </span>
                </div>
            `).join('');
        }

        // Renderiza usuários
        if (!authorizedUsers || authorizedUsers.length === 0) {
            userList.innerHTML = '<div style="color: var(--text-muted); font-size: 0.85rem; padding: 8px 0;">Nenhum usuário possui permissão ativa para esta sala.</div>';
        } else {
            userList.innerHTML = authorizedUsers.map(u => `
                <div style="background: #F8FAFC; border: 1px solid var(--border-subtle); padding: 10px 14px; border-radius: var(--radius-md); margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between;">
                    <div>
                        <div style="font-weight: 600; color: var(--text-primary);">${escapeHtml(u.name)}</div>
                        <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(u.email)} • ${escapeHtml(u.job_title || 'Docente')}</div>
                    </div>
                    <span class="status-pill status-approved">Autorizado</span>
                </div>
            `).join('');
        }

    } catch (err) {
        showToast(err.message, 'danger');
    }
}

function closeRoomDetailsModal() {
    document.getElementById('modal-room-details').classList.remove('open');
}

function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}
