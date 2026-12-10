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
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 24px; color: var(--text-muted);">Nenhum dispositivo ESP32 cadastrado.</td></tr>`;
        return;
    }

    tbody.innerHTML = devices.map(d => {
        const connClass = d.connection_status === 'ONLINE' ? 'status-online' : 'status-offline';
        const connDot = d.connection_status === 'ONLINE' ? '<span class="pulse-dot"></span>' : '';

        const statusClass = d.status === 'ACTIVE' ? 'status-active' : 'status-inactive';
        const statusText = d.status === 'ACTIVE' ? 'Ativo' : 'Inativo';
        const toggleLabel = d.status === 'ACTIVE' ? 'Desativar' : 'Ativar';
        const toggleClass = d.status === 'ACTIVE' ? 'btn-danger' : 'btn-secondary';

        return `
            <tr>
                <td>
                    <span class="code-badge" style="font-weight: 700; color: #fff;">${escapeHtml(d.device_id)}</span>
                </td>
                <td>
                    <div style="font-weight: 600; color: #fff;">${escapeHtml(d.name)}</div>
                    <div style="font-size: 0.72rem; color: var(--text-muted);">IP: ${escapeHtml(d.ip_address || 'Aguardando telemetria')}</div>
                </td>
                <td>
                    <div style="font-weight: 500; color: #fff;">${escapeHtml(d.room_name || 'Desvinculada')}</div>
                    <span class="code-badge" style="font-size: 0.72rem;">${escapeHtml(d.room_code || 'N/A')}</span>
                </td>
                <td>
                    <span class="status-pill ${connClass}">
                        ${connDot}
                        ${d.connection_status}
                    </span>
                </td>
                <td style="font-size: 0.82rem; white-space: nowrap;">
                    ${formatDate(d.last_heartbeat_at)}
                </td>
                <td>
                    <span class="code-badge" style="color: var(--text-secondary);">${escapeHtml(d.firmware_version || '1.0.0')}</span>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">
                        ${statusText}
                    </span>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <button class="btn btn-secondary btn-sm" onclick="regenerateApiKey(${d.id}, '${escapeHtml(d.device_id)}')" title="Regerar Chave de API">
                        Chave API
                    </button>
                    <button class="btn ${toggleClass} btn-sm" onclick="toggleDeviceStatus(${d.id})" title="${toggleLabel} Dispositivo">
                        ${toggleLabel}
                    </button>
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
