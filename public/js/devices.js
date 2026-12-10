/**
 * SENTRY - Gestão de Dispositivos ESP32
 */

document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    loadDevices();
    loadRoomsDropdown();

    document.getElementById('filter-device-search').addEventListener('input', debounce(loadDevices, 300));
    document.getElementById('filter-device-status').addEventListener('change', loadDevices);
    document.getElementById('filter-device-conn').addEventListener('change', loadDevices);

    document.getElementById('btn-open-modal-device').addEventListener('click', () => openDeviceModal());
    document.getElementById('form-device').addEventListener('submit', handleSaveDevice);
});

async function loadRoomsDropdown() {
    try {
        const response = await apiFetch('/rooms?status=ACTIVE');
        const rooms = response?.data?.rooms || [];
        const select = document.getElementById('device-room');
        select.innerHTML = '<option value="">Selecione uma sala...</option>' + 
            rooms.map(r => `<option value="${r.id}">${escapeHtml(r.room_code)} - ${escapeHtml(r.name)}</option>`).join('');
    } catch (err) {
        console.error('Erro ao carregar salas:', err);
    }
}

async function loadDevices() {
    const search = document.getElementById('filter-device-search').value.trim();
    const status = document.getElementById('filter-device-status').value;
    const connection_status = document.getElementById('filter-device-conn').value;

    try {
        let endpoint = '/devices?';
        if (search) endpoint += `search=${encodeURIComponent(search)}&`;
        if (status) endpoint += `status=${encodeURIComponent(status)}&`;
        if (connection_status) endpoint += `connection_status=${encodeURIComponent(connection_status)}&`;

        const response = await apiFetch(endpoint);
        const devices = response?.data?.devices || [];

        renderDevicesTable(devices);
    } catch (err) {
        showToast(`Erro ao carregar dispositivos: ${err.message}`, 'danger');
    }
}

function renderDevicesTable(devices) {
    const tbody = document.getElementById('tbody-devices');
    if (!devices || devices.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">Nenhum dispositivo ESP32 cadastrado.</td></tr>`;
        return;
    }

    tbody.innerHTML = devices.map(d => {
        const isOnline = d.connection_status === 'ONLINE';
        const connClass = isOnline ? 'status-online' : 'status-offline';
        const connDot = isOnline ? '<span class="pulse-dot"></span>' : '';

        const isActive = d.status === 'ACTIVE';
        const statusClass = isActive ? 'status-active' : 'status-inactive';
        const statusText = isActive ? 'Ativo' : 'Inativo';
        const toggleLabel = isActive ? 'Desativar dispositivo' : 'Ativar dispositivo';

        return `
            <tr>
                <td>
                    <div class="cell-primary">${escapeHtml(d.name)}</div>
                    <div class="cell-sub"><span class="code-badge" style="font-size:0.7rem;">${escapeHtml(d.device_id)}</span>${d.ip_address ? ` · ${escapeHtml(d.ip_address)}` : ''}</div>
                </td>
                <td>
                    <div class="cell-primary">${escapeHtml(d.room_name || 'Desvinculada')}</div>
                    <div class="cell-sub">${escapeHtml(d.room_code || '—')}</div>
                </td>
                <td>
                    <span class="status-pill ${connClass}">${connDot}${d.connection_status}</span>
                    <div class="cell-sub">${d.last_heartbeat_at ? formatDate(d.last_heartbeat_at) : 'Sem sinal'}</div>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">${statusText}</span>
                    <div class="cell-sub">v${escapeHtml(d.firmware_version || '1.0.0')}</div>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <div class="table-actions">
                        <button class="btn-table-icon" onclick="regenerateApiKey(${d.id}, '${escapeHtml(d.device_id)}')" title="Regerar chave de API">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
                        </button>
                        <button class="btn-table-icon ${isActive ? 'danger' : 'success'}" onclick="toggleDeviceStatus(${d.id})" title="${toggleLabel}">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openDeviceModal() {
    const form = document.getElementById('form-device');
    form.reset();
    document.getElementById('device-id-internal').value = '';
    document.getElementById('device-code').disabled = false;
    document.getElementById('modal-device').classList.add('open');
}

function closeDeviceModal() {
    document.getElementById('modal-device').classList.remove('open');
}

async function handleSaveDevice(e) {
    e.preventDefault();
    const device_id = document.getElementById('device-code').value.trim();
    const name = document.getElementById('device-name').value.trim();
    const room_id = document.getElementById('device-room').value;
    const firmware_version = document.getElementById('device-firmware').value.trim();

    try {
        const response = await apiFetch('/devices', {
            method: 'POST',
            body: { device_id, name, room_id, firmware_version }
        });

        closeDeviceModal();
        loadDevices();

        // Se gerou a chave na criação, exibe o modal de exibição única!
        if (response?.data?.raw_api_key) {
            document.getElementById('display-raw-api-key').value = response.data.raw_api_key;
            document.getElementById('modal-api-key').classList.add('open');
        } else {
            showToast('Dispositivo cadastrado com sucesso!', 'success');
        }

    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function toggleDeviceStatus(id) {
    if (!confirm('Deseja realmente alterar a situação deste controlador? Se inativo, requisições de abertura serão negadas com DEVICE_INACTIVE.')) return;
    try {
        const response = await apiFetch(`/devices/${id}/status`, { method: 'PATCH' });
        showToast(response.message, 'success');
        loadDevices();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function regenerateApiKey(id, deviceId) {
    if (!confirm(`Deseja gerar uma nova Chave de API para o dispositivo ${deviceId}? A chave anterior deixará de funcionar imediatamente.`)) return;

    try {
        const response = await apiFetch(`/devices/${id}/regenerate-key`, { method: 'POST' });
        if (response?.data?.raw_api_key) {
            document.getElementById('display-raw-api-key').value = response.data.raw_api_key;
            document.getElementById('modal-api-key').classList.add('open');
        }
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

function closeApiKeyModal() {
    document.getElementById('modal-api-key').classList.remove('open');
}

function copyApiKey() {
    const input = document.getElementById('display-raw-api-key');
    input.select();
    navigator.clipboard.writeText(input.value);
    showToast('Chave de API copiada para a área de transferência!', 'success');
}

function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}
