/**
 * SENTRY - Monitoramento de Tempo de Uso das Salas (Exclusivo Admin)
 */

let usageRefreshTimer = null;
let liveTickerTimer = null;
let usageEventSource = null;
let lastServerSyncMs = Date.now();
let currentReportData = null;

document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    await Promise.all([
        populateUsageFilters(),
        loadUsageReport()
    ]);

    bindUsageEvents();
    startRealtimeUsageStream();
    startLiveDurationTicker();
});

function bindUsageEvents() {
    document.getElementById('btn-refresh-usage').addEventListener('click', () => {
        showToast('Atualizando ocupação das salas...', 'info');
        loadUsageReport();
    });

    ['filter-usage-room', 'filter-usage-user', 'filter-usage-status', 'filter-usage-start', 'filter-usage-end'].forEach(id => {
        document.getElementById(id).addEventListener('change', () => {
            updateClearFiltersButton();
            loadUsageReport();
        });
    });

    document.getElementById('btn-clear-usage-filters').addEventListener('click', () => {
        document.getElementById('filter-usage-room').value = '';
        document.getElementById('filter-usage-user').value = '';
        document.getElementById('filter-usage-status').value = '';
        document.getElementById('filter-usage-start').value = '';
        document.getElementById('filter-usage-end').value = '';
        updateClearFiltersButton();
        loadUsageReport();
    });
}

function updateClearFiltersButton() {
    const hasFilter = ['filter-usage-room', 'filter-usage-user', 'filter-usage-status', 'filter-usage-start', 'filter-usage-end']
        .some(id => Boolean(document.getElementById(id).value));
    document.getElementById('btn-clear-usage-filters').style.display = hasFilter ? 'inline-flex' : 'none';
}

async function populateUsageFilters() {
    try {
        const [roomsRes, usersRes] = await Promise.allSettled([
            apiFetch('/rooms'),
            apiFetch('/users')
        ]);

        const roomSelect = document.getElementById('filter-usage-room');
        if (roomsRes.status === 'fulfilled') {
            const rooms = roomsRes.value?.data?.rooms || [];
            rooms.forEach(r => {
                const opt = document.createElement('option');
                opt.value = r.id;
                opt.textContent = `${r.name} (${r.room_code})`;
                roomSelect.appendChild(opt);
            });
        }

        const userSelect = document.getElementById('filter-usage-user');
        if (usersRes.status === 'fulfilled') {
            const users = usersRes.value?.data?.users || [];
            users.forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.id;
                opt.textContent = `${u.name}${u.job_title ? ` — ${u.job_title}` : ''}`;
                userSelect.appendChild(opt);
            });
        }
    } catch (err) {
        console.warn('Não foi possível carregar filtros de uso das salas:', err);
    }
}

async function loadUsageReport({ silent = false } = {}) {
    try {
        const params = new URLSearchParams();
        const roomId = document.getElementById('filter-usage-room').value;
        const userId = document.getElementById('filter-usage-user').value;
        const status = document.getElementById('filter-usage-status').value;
        const startDate = document.getElementById('filter-usage-start').value;
        const endDate = document.getElementById('filter-usage-end').value;

        if (roomId) params.set('room_id', roomId);
        if (userId) params.set('user_id', userId);
        if (status) params.set('status', status);
        if (startDate) params.set('start_date', startDate);
        if (endDate) params.set('end_date', endDate);

        const query = params.toString();
        const response = await apiFetch(`/rooms/usage${query ? `?${query}` : ''}`);
        const data = response?.data;
        if (!data) return;

        currentReportData = data;
        lastServerSyncMs = Date.now();

        renderMetrics(data.stats);
        renderRoomSummaryCards(data.roomSummary);
        renderSessionsTable(data.sessions);
    } catch (err) {
        if (!silent) {
            showToast(`Erro ao carregar uso das salas: ${err.message}`, 'danger');
        }
    }
}

function renderMetrics(stats) {
    document.getElementById('metric-rooms-in-use').textContent = stats.roomsInUseCount;
    document.getElementById('metric-total-duration').textContent = formatDuration(stats.totalDurationSeconds);
    document.getElementById('metric-total-sessions').textContent = stats.totalSessions;
}

function renderRoomSummaryCards(roomSummary) {
    const container = document.getElementById('room-usage-cards');
    if (!roomSummary || roomSummary.length === 0) {
        container.innerHTML = `<div style="color: var(--text-muted);">Nenhuma sala encontrada.</div>`;
        return;
    }

    container.innerHTML = roomSummary.map(r => {
        const inUse = r.is_in_use;
        const statusBadge = inUse
            ? `<span class="status-pill status-active"><span class="pulse-dot"></span>Em Uso Agora</span>`
            : `<span class="status-pill status-offline">Livre</span>`;

        const occupancyHtml = inUse
            ? `
                <div style="background: rgba(16, 185, 129, 0.09); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: var(--radius-md); padding: 12px 14px;">
                    <div style="font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.5px; color: var(--success); font-weight: 700;">Usando neste momento</div>
                    <div style="font-weight: 700; color: var(--text-primary); font-size: 0.98rem; margin-top: 3px;">${escapeHtml(r.current_user_name)}</div>
                    <div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 2px;">
                        ${escapeHtml(r.current_user_job_title || 'Professor')} • Cartão <span class="code-badge">${escapeHtml(r.current_rfid_uid || 'N/A')}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 10px; gap: 8px;">
                        <span class="usage-timer-live" data-live-base="${r.current_elapsed_seconds || 0}">${formatDuration(r.current_elapsed_seconds || 0)}</span>
                        <button class="btn btn-danger btn-sm" onclick="endSessionManually(${r.active_session_id})">Encerrar</button>
                    </div>
                </div>
            `
            : `
                <div style="background: #F8FAFC; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 12px 14px; font-size: 0.84rem; color: var(--text-muted);">
                    ${r.last_user_name
                        ? `Último uso: <strong style="color: var(--text-primary);">${escapeHtml(r.last_user_name)}</strong><br><span style="font-size: 0.76rem;">em ${formatDate(r.last_used_at)}</span>`
                        : 'Nenhum uso registrado ainda.'}
                </div>
            `;

        return `
            <div class="glass-panel usage-room-card ${inUse ? 'in-use' : ''}">
                <div class="usage-room-header">
                    <div>
                        <div style="font-weight: 700; color: var(--text-primary); font-size: 1.02rem;">${escapeHtml(r.room_name)}</div>
                        <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
                            <span class="code-badge">${escapeHtml(r.room_code)}</span>
                            ${r.room_block ? ` • ${escapeHtml(r.room_block)}` : ''}
                        </div>
                    </div>
                    ${statusBadge}
                </div>

                ${occupancyHtml}

                <div class="usage-meta-row">
                    <span>Tempo total utilizado:</span>
                    <strong style="color: var(--text-primary); font-family: var(--font-mono);" data-room-total-base="${r.total_duration_seconds || 0}" data-room-in-use="${inUse ? '1' : '0'}">${formatDuration(r.total_duration_seconds || 0)}</strong>
                </div>
                <div style="font-size: 0.76rem; color: var(--text-muted); display: flex; justify-content: space-between;">
                    <span>Total de sessões:</span>
                    <span>${r.total_sessions}</span>
                </div>
            </div>
        `;
    }).join('');
}

function renderSessionsTable(sessions) {
    const tbody = document.getElementById('tbody-room-usage');
    if (!sessions || sessions.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 24px; color: var(--text-muted);">Nenhuma sessão de utilização registrada com estes filtros.</td></tr>`;
        return;
    }

    const endReasonLabels = {
        CARD_REMOVED: 'Cartão retirado',
        REPLACED_BY_NEW_SESSION: 'Troca de cartão',
        ADMIN_ENDED: 'Encerrada pelo Admin',
        REMOTE_POWER_OFF: 'Desligada remotamente',
        DEVICE_REBOOT: 'Reinício do ESP32'
    };

    tbody.innerHTML = sessions.map(s => {
        const isActive = s.status === 'ACTIVE';
        const statusHtml = isActive
            ? `<div class="table-actions">
                   <span class="status-pill status-active"><span class="pulse-dot"></span>Em Uso</span>
                   <button class="btn-table-icon danger" onclick="endSessionManually(${s.id})" title="Encerrar sessão">
                       <svg class="btn-svg" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                   </button>
               </div>`
            : `<span class="status-pill status-offline">Concluída</span>
               <div class="cell-sub">${escapeHtml(endReasonLabels[s.end_reason] || s.end_reason || 'Finalizada')}</div>`;

        const durationHtml = isActive
            ? `<span class="code-badge" style="color: var(--success);" data-live-base="${s.duration_seconds || 0}">${formatDuration(s.duration_seconds || 0)}</span>`
            : `<span class="code-badge">${formatDuration(s.duration_seconds || 0)}</span>`;

        return `
            <tr>
                <td>
                    <div class="cell-primary">${escapeHtml(s.room_name)}</div>
                    <div class="cell-sub"><span class="code-badge" style="font-size:0.7rem;">${escapeHtml(s.room_code)}</span></div>
                </td>
                <td>
                    <div class="cell-primary">${escapeHtml(s.user_name)}</div>
                    <div class="cell-sub">${escapeHtml(s.user_job_title || 'Professor')}</div>
                </td>
                <td>
                    <span class="code-badge" style="font-size:0.72rem;">${escapeHtml(s.rfid_uid || '—')}</span>
                    <div class="cell-sub">${escapeHtml(s.device_code || '—')}</div>
                </td>
                <td style="white-space: nowrap;">
                    <div style="font-size: 0.78rem; color: var(--text-primary);">${formatDate(s.started_at)}</div>
                    <div class="cell-sub">${isActive ? '<span style="color: var(--success); font-weight: 600;">Em andamento</span>' : formatDate(s.ended_at)}</div>
                </td>
                <td>${durationHtml}</td>
                <td style="text-align: right; white-space: nowrap;">${statusHtml}</td>
            </tr>
        `;
    }).join('');
}

async function endSessionManually(sessionId) {
    if (!confirm('Deseja encerrar esta sessão de uso da sala agora?')) return;
    try {
        await apiFetch(`/rooms/usage/${sessionId}/end`, { method: 'POST' });
        showToast('Sessão de uso encerrada com sucesso.', 'success');
        await loadUsageReport();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

function startLiveDurationTicker() {
    if (liveTickerTimer) clearInterval(liveTickerTimer);
    liveTickerTimer = setInterval(() => {
        const extraSeconds = Math.max(0, Math.floor((Date.now() - lastServerSyncMs) / 1000));

        document.querySelectorAll('[data-live-base]').forEach(el => {
            const base = parseInt(el.getAttribute('data-live-base'), 10) || 0;
            el.textContent = formatDuration(base + extraSeconds);
        });

        document.querySelectorAll('[data-room-total-base]').forEach(el => {
            if (el.getAttribute('data-room-in-use') === '1') {
                const base = parseInt(el.getAttribute('data-room-total-base'), 10) || 0;
                el.textContent = formatDuration(base + extraSeconds);
            }
        });

        if (currentReportData?.stats && currentReportData.stats.roomsInUseCount > 0) {
            const baseTotal = currentReportData.stats.totalDurationSeconds || 0;
            const activeCount = currentReportData.stats.roomsInUseCount || 0;
            document.getElementById('metric-total-duration').textContent =
                formatDuration(baseTotal + (extraSeconds * activeCount));
        }
    }, 1000);
}

function startRealtimeUsageStream() {
    const badge = document.getElementById('usage-realtime-badge');
    if (typeof EventSource === 'undefined') {
        setInterval(() => loadUsageReport({ silent: true }), 5000);
        return;
    }

    usageEventSource = new EventSource('/api/v1/access-logs/stream', { withCredentials: true });

    usageEventSource.addEventListener('connected', () => {
        if (badge) {
            badge.className = 'status-pill status-active';
            badge.innerHTML = '<span class="pulse-dot"></span> Tempo Real';
        }
    });

    const scheduleRefresh = () => {
        if (usageRefreshTimer) clearTimeout(usageRefreshTimer);
        usageRefreshTimer = setTimeout(() => {
            loadUsageReport({ silent: true });
        }, 250);
    };

    usageEventSource.addEventListener('room_usage', scheduleRefresh);
    usageEventSource.addEventListener('access_log', scheduleRefresh);

    usageEventSource.onerror = () => {
        if (badge) {
            badge.className = 'status-pill status-warning';
            badge.innerHTML = '<span class="pulse-dot"></span> Reconectando...';
        }
    };

    window.addEventListener('beforeunload', () => {
        if (usageEventSource) usageEventSource.close();
    });
}

function formatDuration(totalSeconds) {
    const secs = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const hours = Math.floor(secs / 3600);
    const minutes = Math.floor((secs % 3600) / 60);
    const seconds = secs % 60;

    const pad = n => String(n).padStart(2, '0');
    if (hours > 0) {
        return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
    }
    return `${pad(minutes)}m ${pad(seconds)}s`;
}
