/**
 * SENTRY - Lógica da Área Individual do Usuário (Docente / Funcionário)
 */

let userRealtimeSource = null;
let userRealtimeTimer = null;

document.addEventListener('DOMContentLoaded', async () => {
    // Permite tanto USER quanto ADMIN visualizarem sua visão pessoal
    const user = await initAuth();
    if (!user) return;

    await loadUserData();
    startUserRealtimeStream();

    document.getElementById('btn-refresh-user').addEventListener('click', () => {
        showToast('Atualizando seu histórico...', 'info');
        loadUserData();
    });
});

function startUserRealtimeStream() {
    if (typeof EventSource === 'undefined') {
        setInterval(() => loadUserData({ silent: true }), 8000);
        return;
    }

    userRealtimeSource = new EventSource('/api/v1/access-logs/stream', { withCredentials: true });
    userRealtimeSource.addEventListener('access_log', () => {
        if (userRealtimeTimer) clearTimeout(userRealtimeTimer);
        userRealtimeTimer = setTimeout(() => {
            loadUserData({ silent: true });
        }, 250);
    });

    window.addEventListener('beforeunload', () => {
        if (userRealtimeSource) userRealtimeSource.close();
    });
}

async function loadUserData({ silent = false } = {}) {
    try {
        const response = await apiFetch('/dashboard/user');
        const data = response?.data;
        if (!data) return;

        // Renderiza métricas pessoais
        document.getElementById('user-allowed-rooms').textContent = data.stats.allowedRoomsCount;
        document.getElementById('user-active-cards').textContent = data.stats.activeCardsCount;
        document.getElementById('user-total-approved').textContent = data.stats.approvedCount;

        // Renderiza salas permitidas
        renderAllowedRooms(data.myPermissions);

        // Renderiza histórico pessoal
        renderUserLogs(data.recentLogs);

    } catch (err) {
        if (!silent) {
            showToast(`Erro ao carregar dados do usuário: ${err.message}`, 'danger');
        }
    }
}

function renderAllowedRooms(permissions) {
    const container = document.getElementById('container-user-rooms');
    if (!permissions || permissions.length === 0) {
        container.innerHTML = '<span style="color: var(--text-muted); font-size: 0.88rem;">Você ainda não possui permissões atribuídas a nenhuma sala. Procure a coordenação.</span>';
        return;
    }

    container.innerHTML = permissions.map(p => `
        <div style="background: #F8FAFC; border: 1px solid var(--border-subtle); padding: 12px 18px; border-radius: var(--radius-md); display: flex; align-items: center; gap: 10px;">
            <div style="width: 10px; height: 10px; border-radius: 50%; background: var(--success);"></div>
            <div>
                <div style="font-weight: 600; color: var(--text-primary); font-size: 0.92rem;">${escapeHtml(p.room_name)}</div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(p.room_code)} • ${escapeHtml(p.room_block || 'Bloco Geral')}</div>
            </div>
        </div>
    `).join('');
}

function renderUserLogs(logs) {
    const tbody = document.getElementById('tbody-user-logs');
    if (!logs || logs.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">Você ainda não possui registros de acesso nos ambientes.</td></tr>`;
        return;
    }

    tbody.innerHTML = logs.map(log => {
        let decisionClass = 'status-approved';
        if (log.decision === 'DENIED') {
            decisionClass = 'status-denied';
        } else if (log.decision === 'ERROR') {
            decisionClass = 'status-warning';
        }

        const reasonLabels = {
            'ACCESS_GRANTED': 'Acesso Liberado',
            'NO_ROOM_PERMISSION': 'Sem Permissão para Esta Sala',
            'CARD_INACTIVE': 'Seu Cartão está Inativo',
            'USER_INACTIVE': 'Conta Desativada',
            'ROOM_INACTIVE': 'Sala Indisponível'
        };

        const reasonText = reasonLabels[log.reason_code] || log.reason_code;

        return `
            <tr>
                <td style="white-space: nowrap;">${formatDate(log.event_time)}</td>
                <td>
                    <div class="cell-primary">${escapeHtml(log.room_name)}</div>
                    <div class="cell-sub"><span class="code-badge" style="font-size:0.7rem;">${escapeHtml(log.room_code)}</span></div>
                </td>
                <td>
                    <span class="code-badge" style="font-size:0.72rem;">${escapeHtml(log.rfid_uid_received)}</span>
                    <div class="cell-sub">${escapeHtml(log.registered_device_code || log.device_code_received)}</div>
                </td>
                <td>
                    <span class="status-pill ${decisionClass}">${escapeHtml(log.decision)}</span>
                </td>
                <td>${escapeHtml(reasonText)}</td>
            </tr>
        `;
    }).join('');
}
