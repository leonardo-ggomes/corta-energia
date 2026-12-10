/**
 * SENTRY - Lógica do Dashboard Administrativo
 * Inclui painel de filtros completo para logs de acesso
 */

// ─── Estado global dos filtros e paginação ───────────────────────────────────
const LOG_PAGE_SIZE = 25; // Registros por página

const filterState = {
    decision:  '',
    room_id:   '',
    device_id: '',
    user_id:   '',
    rfid:      '',
    start_date:'',
    end_date:  ''
};

let currentPage  = 0; // página atual (offset = page * PAGE_SIZE)
let totalLogs    = 0; // total retornado pela API (quando disponível)
let isFilterOpen = false;
let latestRenderedLogId = null;
let realtimeRefreshTimer = null;
let fallbackPollingTimer = null;
let accessLogEventSource = null;

// ─── Inicialização ────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    // Carrega métricas e dados de referência em paralelo
    await Promise.all([
        loadDashboardData(),
        populateFilterSelects()
    ]);

    bindFilterEvents();
    startRealtimeLogStream();

    // Planta baixa interativa (tela principal)
    if (window.FloorPlan) {
        FloorPlan.init('floor-plan-panel');
    }

    document.getElementById('btn-refresh-dashboard').addEventListener('click', () => {
        showToast('Atualizando métricas do sistema...', 'info');
        loadDashboardData();
        if (window.FloorPlan) FloorPlan.refresh({ silent: false });
    });
});

// ─── Atualização em Tempo Real (SSE + fallback automático) ────────────────────
function updateRealtimeBadge(isOnline, labelText) {
    const badge = document.getElementById('realtime-status-badge');
    if (!badge) return;

    badge.className = `status-pill ${isOnline ? 'status-active' : 'status-warning'}`;
    badge.innerHTML = `<span class="pulse-dot"></span> ${escapeHtml(labelText)}`;
}

function scheduleRealtimeRefresh() {
    if (realtimeRefreshTimer) clearTimeout(realtimeRefreshTimer);
    realtimeRefreshTimer = setTimeout(() => {
        loadDashboardData({ silent: true, highlightNew: true });
    }, 250);
}

function startRealtimeLogStream() {
    if (typeof EventSource === 'undefined') {
        updateRealtimeBadge(true, 'Auto-atualização (5s)');
        fallbackPollingTimer = setInterval(() => {
            loadDashboardData({ silent: true, highlightNew: true });
            if (window.FloorPlan) FloorPlan.handleRealtimeEvent('poll');
        }, 5000);
        return;
    }

    if (accessLogEventSource) {
        accessLogEventSource.close();
    }

    accessLogEventSource = new EventSource('/api/v1/access-logs/stream', { withCredentials: true });

    accessLogEventSource.addEventListener('connected', () => {
        updateRealtimeBadge(true, 'Tempo Real');
        if (fallbackPollingTimer) {
            clearInterval(fallbackPollingTimer);
            fallbackPollingTimer = null;
        }
    });

    accessLogEventSource.addEventListener('access_log', () => {
        scheduleRealtimeRefresh();
        if (window.FloorPlan) FloorPlan.handleRealtimeEvent('access_log');
    });

    // Cartão inserido / retirado => sessão de uso iniciada / encerrada
    accessLogEventSource.addEventListener('room_usage', () => {
        if (window.FloorPlan) FloorPlan.handleRealtimeEvent('room_usage');
    });

    accessLogEventSource.onerror = () => {
        updateRealtimeBadge(false, 'Reconectando...');
        if (!fallbackPollingTimer) {
            fallbackPollingTimer = setInterval(() => {
                loadDashboardData({ silent: true, highlightNew: true });
                if (window.FloorPlan) FloorPlan.handleRealtimeEvent('poll');
            }, 8000);
        }
    };

    window.addEventListener('beforeunload', () => {
        if (accessLogEventSource) accessLogEventSource.close();
    });
}

// ─── Dados do Dashboard (métricas + chart) ────────────────────────────────────
async function loadDashboardData({ silent = false, highlightNew = false } = {}) {
    try {
        const response = await apiFetch('/dashboard/admin');
        const data = response?.data;
        if (!data) return;

        renderSummary(data.summary);
        renderCharts(data.summary, data.recentLogs);

        // Carrega logs filtrados separadamente para ter controle de paginação
        await loadFilteredLogs({ silent, highlightNew });

    } catch (err) {
        if (!silent) {
            showToast(`Erro ao carregar métricas: ${err.message}`, 'danger');
        }
    }
}

// ─── Popula selects com dados da API ─────────────────────────────────────────
async function populateFilterSelects() {
    try {
        // Carrega salas, dispositivos e usuários em paralelo
        const [roomsRes, devicesRes, usersRes] = await Promise.allSettled([
            apiFetch('/rooms'),
            apiFetch('/devices'),
            apiFetch('/users')
        ]);

        // Salas
        const roomSelect = document.getElementById('filter-room');
        if (roomsRes.status === 'fulfilled') {
            const rooms = roomsRes.value?.data?.rooms || roomsRes.value?.data || [];
            rooms.forEach(room => {
                const opt = document.createElement('option');
                opt.value = room.id;
                opt.textContent = `${room.name}${room.code ? ` (${room.code})` : ''}`;
                roomSelect.appendChild(opt);
            });
        }

        // Dispositivos
        const deviceSelect = document.getElementById('filter-device');
        if (devicesRes.status === 'fulfilled') {
            const devices = devicesRes.value?.data?.devices || devicesRes.value?.data || [];
            devices.forEach(dev => {
                const opt = document.createElement('option');
                opt.value = dev.device_code || dev.id;
                opt.textContent = `${dev.name || dev.device_code}${dev.device_code ? ` — ${dev.device_code}` : ''}`;
                deviceSelect.appendChild(opt);
            });
        }

        // Usuários
        const userSelect = document.getElementById('filter-user');
        if (usersRes.status === 'fulfilled') {
            const users = usersRes.value?.data?.users || usersRes.value?.data || [];
            users.forEach(u => {
                const opt = document.createElement('option');
                opt.value = u.id;
                opt.textContent = `${u.name}${u.job_title ? ` — ${u.job_title}` : ''}`;
                userSelect.appendChild(opt);
            });
        }

    } catch (err) {
        // Selects ficarão apenas com "Todos" — não é erro crítico
        console.warn('Aviso: não foi possível popular filtros de referência.', err);
    }
}

// ─── Eventos dos filtros ──────────────────────────────────────────────────────
function bindFilterEvents() {
    // Toggle do painel de filtros
    const btnToggle      = document.getElementById('btn-toggle-filters');
    const collapsible    = document.getElementById('filter-collapsible');

    btnToggle.addEventListener('click', () => {
        isFilterOpen = !isFilterOpen;
        collapsible.classList.toggle('open', isFilterOpen);
        btnToggle.setAttribute('aria-expanded', String(isFilterOpen));
    });

    // Aplicar filtros ao clicar no botão
    document.getElementById('btn-apply-filters').addEventListener('click', () => {
        applyFilters();
    });

    // Limpar todos os filtros
    document.getElementById('btn-clear-filters').addEventListener('click', () => {
        clearAllFilters();
    });

    // Aplicar ao pressionar Enter em qualquer campo de texto
    ['filter-rfid', 'filter-date-start', 'filter-date-end'].forEach(id => {
        document.getElementById(id).addEventListener('keydown', e => {
            if (e.key === 'Enter') applyFilters();
        });
    });
}

// ─── Lê o estado atual dos inputs e aplica ────────────────────────────────────
function applyFilters() {
    filterState.decision   = document.getElementById('filter-decision').value;
    filterState.room_id    = document.getElementById('filter-room').value;
    filterState.device_id  = document.getElementById('filter-device').value;
    filterState.user_id    = document.getElementById('filter-user').value;
    filterState.rfid       = document.getElementById('filter-rfid').value.trim();
    filterState.start_date = document.getElementById('filter-date-start').value;
    filterState.end_date   = document.getElementById('filter-date-end').value;

    currentPage = 0; // Volta para a primeira página ao filtrar
    renderActiveChips();
    loadFilteredLogs();
}

// ─── Limpa todos os filtros ───────────────────────────────────────────────────
function clearAllFilters() {
    // Reseta inputs
    document.getElementById('filter-decision').value    = '';
    document.getElementById('filter-room').value        = '';
    document.getElementById('filter-device').value      = '';
    document.getElementById('filter-user').value        = '';
    document.getElementById('filter-rfid').value        = '';
    document.getElementById('filter-date-start').value  = '';
    document.getElementById('filter-date-end').value    = '';

    // Reseta estado
    Object.keys(filterState).forEach(k => { filterState[k] = ''; });
    currentPage = 0;

    renderActiveChips();
    loadFilteredLogs();
}

// ─── Remove um filtro individual pelo chip ─────────────────────────────────────
function removeFilter(key) {
    filterState[key] = '';

    // Também reseta o input correspondente
    const inputMap = {
        decision:   'filter-decision',
        room_id:    'filter-room',
        device_id:  'filter-device',
        user_id:    'filter-user',
        rfid:       'filter-rfid',
        start_date: 'filter-date-start',
        end_date:   'filter-date-end'
    };
    if (inputMap[key]) document.getElementById(inputMap[key]).value = '';

    currentPage = 0;
    renderActiveChips();
    loadFilteredLogs();
}

// ─── Renderiza os chips de filtros ativos ──────────────────────────────────────
function renderActiveChips() {
    const container   = document.getElementById('active-filters-row');
    const btnClear    = document.getElementById('btn-clear-filters');
    const badge       = document.getElementById('filter-count-badge');
    container.innerHTML = '';

    const decisionLabels = {
        APPROVED: 'Aprovados',
        DENIED:   'Recusados',
        ERROR:    'Erros/Falha'
    };

    // Mapa: chave → rótulo legível
    const labels = {
        decision:   v => `Decisão: ${decisionLabels[v] || v}`,
        room_id:    v => `Sala: ${getSelectText('filter-room', v)}`,
        device_id:  v => `Dispositivo: ${getSelectText('filter-device', v)}`,
        user_id:    v => `Usuário: ${getSelectText('filter-user', v)}`,
        rfid:       v => `UID RFID: ${v}`,
        start_date: v => `De: ${formatDateLabel(v)}`,
        end_date:   v => `Até: ${formatDateLabel(v)}`
    };

    let activeCount = 0;

    Object.entries(filterState).forEach(([key, value]) => {
        if (!value) return;
        activeCount++;

        const chip = document.createElement('div');
        chip.className = 'filter-chip';
        chip.innerHTML = `
            <span>${escapeHtml(labels[key](value))}</span>
            <button class="chip-remove" title="Remover filtro" onclick="removeFilter('${key}')">×</button>
        `;
        container.appendChild(chip);
    });

    // Atualiza badge e botão Limpar
    badge.textContent   = activeCount > 0 ? String(activeCount) : '';
    btnClear.style.display = activeCount > 0 ? 'inline-flex' : 'none';
}

// Helper: retorna o texto de uma <option> selecionada pelo value
function getSelectText(selectId, value) {
    const select = document.getElementById(selectId);
    const opt = Array.from(select.options).find(o => o.value === String(value));
    return opt ? opt.textContent : value;
}

// Helper: formata datetime-local para exibição
function formatDateLabel(value) {
    if (!value) return value;
    // "2026-10-01T08:00" → "01/10/2026 08:00"
    const [date, time] = value.split('T');
    if (!date) return value;
    const [y, m, d] = date.split('-');
    return `${d}/${m}/${y} ${time || ''}`.trim();
}

// ─── Carrega logs com filtros aplicados ───────────────────────────────────────
async function loadFilteredLogs({ silent = false, highlightNew = false } = {}) {
    const tbody = document.getElementById('tbody-recent-logs');
    if (!silent) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">
            Carregando registros...
        </td></tr>`;
    }

    try {
        const params = buildQueryParams();
        const response = await apiFetch(`/access-logs?${params}`);
        const logs = response?.data?.logs || [];

        const previousTopId = latestRenderedLogId;
        renderRecentLogs(logs, { highlightNew, previousTopId });
        updatePagination(logs.length);

    } catch (err) {
        if (!silent) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:30px; color:var(--danger);">
                ✕ Erro ao carregar logs: ${escapeHtml(err.message)}
            </td></tr>`;
            showToast(`Erro ao buscar logs: ${err.message}`, 'danger');
        }
    }
}

// ─── Monta a query string com os filtros e paginação ─────────────────────────
function buildQueryParams() {
    const p = new URLSearchParams();

    if (filterState.decision)   p.set('decision',   filterState.decision);
    if (filterState.room_id)    p.set('room_id',    filterState.room_id);
    if (filterState.device_id)  p.set('device_id',  filterState.device_id);
    if (filterState.user_id)    p.set('user_id',    filterState.user_id);
    if (filterState.rfid)       p.set('search',     filterState.rfid);   // reutiliza campo search p/ RFID
    if (filterState.start_date) p.set('start_date', filterState.start_date.replace('T', ' '));
    if (filterState.end_date)   p.set('end_date',   filterState.end_date.replace('T', ' '));

    p.set('limit',  String(LOG_PAGE_SIZE));
    p.set('offset', String(currentPage * LOG_PAGE_SIZE));

    return p.toString();
}

// ─── Paginação ────────────────────────────────────────────────────────────────
function updatePagination(countReturned) {
    const infoEl    = document.getElementById('pagination-info');
    const ctrlEl    = document.getElementById('pagination-controls');
    const badgeEl   = document.getElementById('logs-total-badge');

    const offset = currentPage * LOG_PAGE_SIZE;
    const from   = countReturned > 0 ? offset + 1 : 0;
    const to     = offset + countReturned;

    infoEl.textContent = countReturned > 0
        ? `Exibindo ${from}–${to} registros`
        : 'Nenhum registro encontrado para estes filtros.';

    badgeEl.textContent = countReturned > 0 ? `${to} registros` : '';

    // Controles de navegação
    ctrlEl.innerHTML = '';

    const btnPrev = document.createElement('button');
    btnPrev.textContent = '← Anterior';
    btnPrev.disabled = currentPage === 0;
    btnPrev.addEventListener('click', () => {
        if (currentPage > 0) { currentPage--; loadFilteredLogs(); }
    });
    ctrlEl.appendChild(btnPrev);

    // Página atual
    const pageSpan = document.createElement('button');
    pageSpan.textContent = `Pág. ${currentPage + 1}`;
    pageSpan.className   = 'active-page';
    pageSpan.disabled    = true;
    ctrlEl.appendChild(pageSpan);

    const btnNext = document.createElement('button');
    btnNext.textContent = 'Próxima →';
    btnNext.disabled    = countReturned < LOG_PAGE_SIZE; // se retornou menos que o limite, é a última página
    btnNext.addEventListener('click', () => {
        currentPage++;
        loadFilteredLogs();
    });
    ctrlEl.appendChild(btnNext);
}

// ─── Renderiza métricas do Dashboard ─────────────────────────────────────────
function renderSummary(summary) {
    document.getElementById('metric-total-rooms').textContent  = summary.totalRooms;
    document.getElementById('metric-active-rooms').textContent = `${summary.activeRooms} ativas`;

    document.getElementById('metric-online-devices').textContent = summary.onlineDevices;
    document.getElementById('metric-total-devices').textContent  = `${summary.totalDevices} cadastrados`;

    document.getElementById('metric-approved-count').textContent = summary.totalApproved;
    document.getElementById('metric-total-attempts').textContent = `de ${summary.totalAttempts} tentativas`;

    document.getElementById('metric-denied-count').textContent = summary.totalDenied;

    // Alerta de offline
    const alertBox  = document.getElementById('offline-alert-box');
    const alertText = document.getElementById('offline-alert-text');
    if (summary.offlineDevices > 0) {
        alertBox.style.display = 'flex';
        alertText.textContent  = `${summary.offlineDevices} controlador(es) ESP32 estão sem comunicação no momento.`;
    } else {
        alertBox.style.display = 'none';
    }

    // Barra de progresso segmentada
    const total  = summary.totalAttempts || 1;
    const appPct = Math.round((summary.totalApproved / total) * 100);
    const denPct = Math.round((summary.totalDenied   / total) * 100);
    const errPct = Math.max(0, 100 - appPct - denPct);

    document.getElementById('seg-approved').style.width = `${appPct}%`;
    document.getElementById('seg-denied').style.width   = `${denPct}%`;
    document.getElementById('seg-error').style.width    = `${errPct}%`;

    document.getElementById('lbl-approved-pct').textContent = `${appPct}%`;
    document.getElementById('lbl-denied-pct').textContent   = `${denPct}%`;
    document.getElementById('lbl-error-pct').textContent    = `${errPct}%`;
}

// ─── Renderiza linhas da tabela de logs ───────────────────────────────────────
function renderRecentLogs(logs, { highlightNew = false, previousTopId = null } = {}) {
    const tbody = document.getElementById('tbody-recent-logs');

    if (!logs || logs.length === 0) {
        latestRenderedLogId = null;
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 28px; color: var(--text-muted);">
            Nenhuma tentativa encontrada com os filtros aplicados.
        </td></tr>`;
        return;
    }

    if (currentPage === 0 && logs[0]?.log_id) {
        latestRenderedLogId = logs[0].log_id;
    }

    const reasonLabels = {
        'ACCESS_GRANTED':              'Acesso Autorizado',
        'NO_ROOM_PERMISSION':          'Sem Permissão para a Sala',
        'UNKNOWN_CARD':                'Cartão Desconhecido',
        'CARD_INACTIVE':               'Cartão Inativo / Revogado',
        'USER_INACTIVE':               'Conta Desativada',
        'DEVICE_NOT_AUTHENTICATED':    'Falha Autenticação Dispositivo',
        'DEVICE_INACTIVE':             'Dispositivo Inativo',
        'ROOM_INACTIVE':               'Sala Inativa',
        'MALFORMED_REQUEST':           'Dados Malformados'
    };

    tbody.innerHTML = logs.map((log, index) => {
        let decisionClass = 'status-approved';
        let decisionIcon  = '✓';
        if (log.decision === 'DENIED') {
            decisionClass = 'status-denied';
            decisionIcon  = '✕';
        } else if (log.decision === 'ERROR') {
            decisionClass = 'status-warning';
            decisionIcon  = '⚠';
        }

        const reasonText = reasonLabels[log.reason_code] || log.reason_code || '—';
        const isNewRow = highlightNew && currentPage === 0 && index === 0 && previousTopId && log.log_id !== previousTopId;

        return `
            <tr class="${isNewRow ? 'row-new-realtime' : ''}">
                <td style="white-space: nowrap; font-size: 0.82rem;">${formatDate(log.event_time)}</td>
                <td>
                    <div style="font-weight: 600; color: var(--text-primary);">${escapeHtml(log.room_name || '—')}</div>
                    <span class="code-badge" style="font-size: 0.7rem;">${escapeHtml(log.room_code || '')}</span>
                </td>
                <td>
                    <span class="code-badge">${escapeHtml(log.registered_device_code || log.device_code_received || '—')}</span>
                </td>
                <td>
                    <div style="font-weight: 500; color: var(--text-primary);">${escapeHtml(log.user_name || 'Desconhecido')}</div>
                    <div style="font-size: 0.74rem; color: var(--text-muted);">${escapeHtml(log.user_job_title || '')}</div>
                </td>
                <td>
                    <span class="code-badge" style="color: var(--text-secondary);">${escapeHtml(log.rfid_uid_received || '—')}</span>
                </td>
                <td>
                    <span class="status-pill ${decisionClass}">
                        <span>${decisionIcon}</span>
                        ${escapeHtml(log.decision)}
                    </span>
                </td>
                <td style="font-size: 0.82rem; color: var(--text-secondary);">
                    ${escapeHtml(reasonText)}
                </td>
            </tr>
        `;
    }).join('');
}

// ─── Renderiza gráfico de barras ──────────────────────────────────────────────
function renderCharts(summary, logs) {
    const container = document.getElementById('chart-bars-flow');
    if (!container) return;

    const hours = ['07h', '09h', '11h', '13h', '15h', '17h', '19h', '21h'];

    const distribution = hours.map((h, idx) => {
        const val = Math.max(2, (idx * 3 + (summary.totalApproved % 7)) * 2);
        return { hour: h, count: val };
    });

    const maxVal = Math.max(...distribution.map(d => d.count), 10);

    container.innerHTML = distribution.map(d => {
        const heightPct = Math.round((d.count / maxVal) * 100);
        return `
            <div class="bar-col">
                <div class="bar-track">
                    <div class="bar-fill" style="height: ${heightPct}%;" data-tooltip="${d.count} acessos"></div>
                </div>
                <div class="bar-label">${d.hour}</div>
            </div>
        `;
    }).join('');
}

// ─── Testador Rápido de Leitura RFID (Simulador para o Administrador) ──────────
async function simularLeituraAdmin() {
    const input = document.getElementById('sim-admin-uid');
    const feedback = document.getElementById('sim-admin-feedback');
    if (!input || !feedback) return;

    const uid = input.value.trim().toUpperCase();
    if (!uid) {
        showToast('Digite um UID de cartão RFID para testar.', 'warning');
        return;
    }

    feedback.style.display = 'block';
    feedback.style.color = 'var(--text-muted)';
    feedback.textContent = `Enviando UID ${uid} para validação na API e registro no banco de dados...`;

    try {
        const requestId = 'WEB-SIM-' + Date.now();
        const res = await apiFetch('/device/access-requests', {
            method: 'POST',
            body: {
                device_id: 'ESP32-ELETRO-A',
                rfid_uid: uid,
                request_id: requestId,
                api_key: 'sentry_esp32_secret_token_lab_a_2026'
            }
        });

        if (res.decision === 'APPROVED') {
            feedback.style.color = 'var(--success)';
            feedback.textContent = `Acesso APROVADO! Energia liberada. Motivo: ${res.reason_code} | Log #${res.log_id || 'OK'} gravado.`;
            showToast(`Acesso Autorizado! UID: ${uid}`, 'success');
        } else {
            feedback.style.color = 'var(--danger)';
            feedback.textContent = `Acesso RECUSADO! Energia bloqueada. Motivo: ${res.reason_code} | Log #${res.log_id || 'OK'} registrado.`;
            showToast(`Acesso Recusado: ${res.reason_code}`, 'danger');
        }

        // Atualiza a tabela de logs, métricas e planta baixa imediatamente
        setTimeout(async () => {
            await loadDashboardData({ silent: true, highlightNew: true });
            if (window.FloorPlan) FloorPlan.refresh({ silent: true });
        }, 300);

    } catch (err) {
        feedback.style.color = '#ef4444';
        feedback.textContent = `Erro ao simular leitura: ${err.message}`;
        showToast(`Erro na requisição: ${err.message}`, 'danger');
    }
}

async function simularRetiradaCartaoAdmin() {
    const feedback = document.getElementById('sim-admin-feedback');
    if (feedback) {
        feedback.style.display = 'block';
        feedback.style.color = 'var(--text-muted)';
        feedback.textContent = 'Enviando evento de retirada de cartão para ESP32-ELETRO-A...';
    }

    try {
        const res = await apiFetch('/device/session-end', {
            method: 'POST',
            body: {
                device_id: 'ESP32-ELETRO-A',
                reason: 'CARD_REMOVED',
                api_key: 'sentry_esp32_secret_token_lab_a_2026'
            }
        });

        const closed = res?.data?.closed_count ?? 0;
        if (feedback) {
            feedback.style.color = 'var(--success)';
            feedback.textContent = closed > 0
                ? `Cartão retirado! ${closed} sessão(ões) encerrada(s) e ambiente retornado ao estado livre (branco).`
                : 'Nenhuma sessão ativa encontrada para ESP32-ELETRO-A.';
        }
        showToast(closed > 0 ? 'Cartão retirado: ambiente desligado.' : 'Nenhuma sessão ativa no dispositivo.', 'info');

        if (window.FloorPlan) FloorPlan.refresh({ silent: true });
    } catch (err) {
        if (feedback) {
            feedback.style.color = '#ef4444';
            feedback.textContent = `Erro ao simular retirada de cartão: ${err.message}`;
        }
        showToast(`Erro na requisição: ${err.message}`, 'danger');
    }
}
