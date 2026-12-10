/**
 * SENTRY - Gestão de Usuários e Cartões RFID (Exclusivo Admin)
 */

let usersCache = [];
let cardsCache = [];
let devicesCache = [];
let enrollmentActive = false;
let enrollmentEventSource = null;
let enrollmentPollTimer = null;
let enrollmentStartedAtIso = null;

const CARD_STATUS_META = {
    ACTIVE: { label: 'Ativo', pillClass: 'status-active' },
    INACTIVE: { label: 'Inativo', pillClass: 'status-offline' },
    LOST: { label: 'Perdido', pillClass: 'status-warning' },
    REVOKED: { label: 'Revogado', pillClass: 'status-revoked' }
};

document.addEventListener('DOMContentLoaded', async () => {
    const user = await initAuth('ADMIN');
    if (!user) return;

    await Promise.all([loadUsers(), loadCards(), loadDevicesForEnrollment()]);

    // Filtros de Usuários
    document.getElementById('filter-user-search').addEventListener('input', debounce(loadUsers, 300));
    document.getElementById('filter-user-status').addEventListener('change', loadUsers);

    // Filtros de Cartões
    document.getElementById('filter-card-search').addEventListener('input', debounce(loadCards, 300));
    document.getElementById('filter-card-user').addEventListener('change', loadCards);
    document.getElementById('filter-card-status').addEventListener('change', loadCards);

    // Modal Usuário
    document.getElementById('btn-open-modal-user').addEventListener('click', () => openUserModal());
    document.getElementById('form-user').addEventListener('submit', handleSaveUser);

    // Modal Cartão
    document.getElementById('btn-open-modal-card').addEventListener('click', () => openCardModal());
    document.getElementById('btn-open-modal-card-top').addEventListener('click', () => openCardModal());
    document.getElementById('form-card').addEventListener('submit', handleSaveCard);
});

function switchTab(tab) {
    const isCards = tab === 'cards';
    document.getElementById('tab-btn-users').classList.toggle('active', !isCards);
    document.getElementById('tab-btn-cards').classList.toggle('active', isCards);
    document.getElementById('panel-users').style.display = isCards ? 'none' : 'block';
    document.getElementById('panel-cards').style.display = isCards ? 'block' : 'none';

    if (isCards) {
        loadCards();
    }
}

async function loadUsers() {
    const search = document.getElementById('filter-user-search').value.trim();
    const status = document.getElementById('filter-user-status').value;

    try {
        let endpoint = '/users?';
        if (search) endpoint += `search=${encodeURIComponent(search)}&`;
        if (status) endpoint += `status=${encodeURIComponent(status)}&`;

        const response = await apiFetch(endpoint);
        const users = response?.data?.users || [];

        if (!search && !status) {
            usersCache = users;
            populateUserSelects(usersCache);
        } else if (usersCache.length === 0) {
            const allRes = await apiFetch('/users');
            usersCache = allRes?.data?.users || users;
            populateUserSelects(usersCache);
        }

        renderUsersTable(users);
    } catch (err) {
        showToast(`Erro ao carregar usuários: ${err.message}`, 'danger');
    }
}

function populateUserSelects(users) {
    const filterSelect = document.getElementById('filter-card-user');
    const modalSelect = document.getElementById('card-user-id');

    const prevFilterVal = filterSelect.value;
    const prevModalVal = modalSelect.value;

    const optionsHtml = users.map(u =>
        `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)})</option>`
    ).join('');

    filterSelect.innerHTML = `<option value="">Todos os usuários</option>${optionsHtml}`;
    modalSelect.innerHTML = `<option value="">Selecione um usuário...</option>${optionsHtml}`;

    if (prevFilterVal) filterSelect.value = prevFilterVal;
    if (prevModalVal) modalSelect.value = prevModalVal;
}

function renderUsersTable(users) {
    const tbody = document.getElementById('tbody-users');
    if (!users || users.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; padding: 20px; color: var(--text-muted);">Nenhum usuário encontrado.</td></tr>`;
        return;
    }

    tbody.innerHTML = users.map(u => {
        const isActive = u.status === 'ACTIVE';
        const statusClass = isActive ? 'status-active' : 'status-inactive';
        const statusText = isActive ? 'Ativo' : 'Inativo';
        const toggleLabel = isActive ? 'Desativar conta' : 'Ativar conta';

        return `
            <tr>
                <td>
                    <div class="cell-primary">${escapeHtml(u.name)}</div>
                    <div class="cell-sub">${escapeHtml(u.email)}</div>
                </td>
                <td>
                    <span class="code-badge" style="color: ${u.role_name === 'ADMIN' ? 'var(--primary)' : 'var(--text-secondary)'};">${escapeHtml(u.role_name)}</span>
                    <div class="cell-sub">${escapeHtml(u.job_title || '—')}</div>
                </td>
                <td><span class="code-badge">${escapeHtml(u.institutional_id || '—')}</span></td>
                <td>
                    <span style="font-weight: 600; color: ${u.active_cards_count > 0 ? 'var(--success)' : 'var(--text-muted)'};">
                        ${u.active_cards_count}
                    </span>
                </td>
                <td>
                    <span class="status-pill ${statusClass}">${statusText}</span>
                </td>
                <td style="text-align: right; white-space: nowrap;">
                    <div class="table-actions">
                        <button class="btn-table-icon" onclick="openUserCardsTab(${u.id})" title="Ver cartões do usuário">
                            <svg class="btn-svg" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
                        </button>
                        <button class="btn-table-icon" onclick="openCardModal(null, ${u.id})" title="Associar novo cartão RFID">
                            <svg class="btn-svg" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                        </button>
                        <button class="btn-table-icon" onclick="openUserModalById(${u.id})" title="Editar usuário">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        </button>
                        <button class="btn-table-icon ${isActive ? 'danger' : 'success'}" onclick="toggleUserStatus(${u.id})" title="${toggleLabel}">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openUserModalById(userId) {
    const user = usersCache.find(u => Number(u.id) === Number(userId));
    openUserModal(user || null);
}

function openUserCardsTab(userId) {
    document.getElementById('filter-card-search').value = '';
    document.getElementById('filter-card-status').value = '';
    document.getElementById('filter-card-user').value = String(userId);
    switchTab('cards');
}

function openUserModal(user = null) {
    const modal = document.getElementById('modal-user');
    const title = document.getElementById('modal-user-title');
    const form = document.getElementById('form-user');
    const passHint = document.getElementById('password-hint');
    const passInput = document.getElementById('user-password');

    form.reset();

    if (user) {
        title.textContent = 'Editar Usuário';
        document.getElementById('user-id').value = user.id;
        document.getElementById('user-name').value = user.name;
        document.getElementById('user-email').value = user.email;
        document.getElementById('user-role').value = user.role_id;
        document.getElementById('user-job').value = user.job_title || '';
        document.getElementById('user-inst-id').value = user.institutional_id || '';
        passInput.required = false;
        passHint.style.display = 'block';
    } else {
        title.textContent = 'Cadastrar Novo Usuário';
        document.getElementById('user-id').value = '';
        passInput.required = true;
        passHint.style.display = 'none';
    }

    modal.classList.add('open');
}

function closeUserModal() {
    document.getElementById('modal-user').classList.remove('open');
}

async function handleSaveUser(e) {
    e.preventDefault();
    const id = document.getElementById('user-id').value;
    const name = document.getElementById('user-name').value.trim();
    const email = document.getElementById('user-email').value.trim();
    const role_id = document.getElementById('user-role').value;
    const job_title = document.getElementById('user-job').value.trim();
    const institutional_id = document.getElementById('user-inst-id').value.trim();
    const password = document.getElementById('user-password').value;

    const payload = { role_id, name, email, job_title, institutional_id };
    if (password) payload.password = password;

    try {
        if (id) {
            await apiFetch(`/users/${id}`, { method: 'PUT', body: payload });
            showToast('Usuário atualizado com sucesso!', 'success');
        } else {
            await apiFetch('/users', { method: 'POST', body: payload });
            showToast('Usuário cadastrado com sucesso!', 'success');
        }
        closeUserModal();
        await Promise.all([loadUsers(), loadCards(), loadDevicesForEnrollment()]);
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function toggleUserStatus(id) {
    if (!confirm('Deseja realmente alterar a situação cadastral desta conta?')) return;
    try {
        const response = await apiFetch(`/users/${id}/status`, { method: 'PATCH' });
        showToast(response.message, 'success');
        loadUsers();
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

// ─── GESTÃO DE CARTÕES RFID (EXCLUSIVO ADMIN) ───────────────────────────────

async function loadCards() {
    const search = document.getElementById('filter-card-search').value.trim();
    const userId = document.getElementById('filter-card-user').value;
    const status = document.getElementById('filter-card-status').value;

    try {
        let endpoint = '/cards?';
        if (search) endpoint += `search=${encodeURIComponent(search)}&`;
        if (userId) endpoint += `user_id=${encodeURIComponent(userId)}&`;
        if (status) endpoint += `status=${encodeURIComponent(status)}&`;

        const response = await apiFetch(endpoint);
        const cards = response?.data?.cards || [];
        cardsCache = cards;

        if (!search && !userId && !status) {
            document.getElementById('cards-total-badge').textContent = String(cards.length);
        } else {
            const allRes = await apiFetch('/cards');
            const total = allRes?.data?.cards?.length ?? cards.length;
            document.getElementById('cards-total-badge').textContent = String(total);
        }

        renderCardsTable(cards);
    } catch (err) {
        showToast(`Erro ao carregar cartões RFID: ${err.message}`, 'danger');
    }
}

function renderCardsTable(cards) {
    const tbody = document.getElementById('tbody-cards');
    if (!cards || cards.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align: center; padding: 20px; color: var(--text-muted);">Nenhum cartão RFID encontrado.</td></tr>`;
        return;
    }

    tbody.innerHTML = cards.map(c => {
        const meta = CARD_STATUS_META[c.status] || { label: c.status || 'Desconhecido', pillClass: 'status-offline' };
        const ownerName = c.user_name || 'Usuário não encontrado';
        const ownerEmail = c.user_email || '';

        return `
            <tr>
                <td>
                    <span class="code-badge">${escapeHtml(c.rfid_uid)}</span>
                    <div class="cell-sub">${escapeHtml(c.label || 'Sem rótulo')}</div>
                </td>
                <td>
                    <div class="cell-primary">${escapeHtml(ownerName)}</div>
                    ${ownerEmail ? `<div class="cell-sub">${escapeHtml(ownerEmail)}</div>` : ''}
                </td>
                <td>
                    <span class="status-pill ${meta.pillClass}">${escapeHtml(meta.label)}</span>
                </td>
                <td style="white-space: nowrap;">${formatDate(c.issued_at || c.created_at)}</td>
                <td style="text-align: right; white-space: nowrap;">
                    <div class="table-actions">
                        <button class="btn-table-icon" onclick="openCardModal(${c.id})" title="Editar cartão RFID">
                            <svg class="btn-svg" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        </button>
                        <button class="btn-table-icon danger" onclick="deleteCard(${c.id})" title="Excluir cartão RFID">
                            <svg class="btn-svg" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openCardModal(cardId = null, preselectedUserId = null) {
    const modal = document.getElementById('modal-card');
    const title = document.getElementById('modal-card-title');
    const submitBtn = document.getElementById('btn-save-card');
    const form = document.getElementById('form-card');

    form.reset();
    populateUserSelects(usersCache);
    populateEnrollmentDevices(devicesCache);
    resetEnrollmentUi();

    if (cardId) {
        const card = cardsCache.find(c => Number(c.id) === Number(cardId));
        if (!card) {
            showToast('Cartão não encontrado para edição.', 'danger');
            return;
        }
        title.textContent = 'Editar Cartão RFID';
        submitBtn.textContent = 'Salvar Alterações';
        document.getElementById('card-id').value = card.id;
        document.getElementById('card-user-id').value = String(card.user_id || '');
        document.getElementById('card-uid').value = card.rfid_uid || '';
        document.getElementById('card-label').value = card.label || '';
        document.getElementById('card-status').value = card.status || 'ACTIVE';
    } else {
        title.textContent = 'Cadastrar & Vincular Cartão RFID';
        submitBtn.textContent = 'Cadastrar Cartão';
        document.getElementById('card-id').value = '';
        document.getElementById('card-status').value = 'ACTIVE';
        if (preselectedUserId) {
            document.getElementById('card-user-id').value = String(preselectedUserId);
        } else {
            const filteredUser = document.getElementById('filter-card-user').value;
            if (filteredUser) {
                document.getElementById('card-user-id').value = filteredUser;
            }
        }
    }

    modal.classList.add('open');
}

function closeCardModal() {
    stopCardEnrollment(true);
    document.getElementById('modal-card').classList.remove('open');
}

// ─── LEITURA DE CARTÃO VIA ESP32 (MODO CADASTRO) ─────────────────────────────

async function loadDevicesForEnrollment() {
    try {
        const response = await apiFetch('/devices?status=ACTIVE');
        devicesCache = response?.data?.devices || [];
        populateEnrollmentDevices(devicesCache);
    } catch (err) {
        console.warn('Não foi possível carregar dispositivos para leitura de cartão:', err.message);
    }
}

function populateEnrollmentDevices(devices) {
    const select = document.getElementById('enroll-device-id');
    if (!select) return;

    const prevVal = select.value;
    const options = (devices || []).map(d => {
        const connLabel = d.connection_status === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
        const roomInfo = d.room_name ? ` - ${d.room_name}` : '';
        return `<option value="${escapeHtml(d.device_id)}">${escapeHtml(d.device_id)}${escapeHtml(roomInfo)} (${connLabel})</option>`;
    }).join('');

    select.innerHTML = `<option value="">Qualquer ESP32 disponível</option>${options}`;

    if (prevVal) {
        select.value = prevVal;
    } else {
        const firstOnline = (devices || []).find(d => d.connection_status === 'ONLINE');
        if (firstOnline) {
            select.value = firstOnline.device_id;
        }
    }
}

function resetEnrollmentUi() {
    stopEnrollmentListeners();
    enrollmentActive = false;
    enrollmentStartedAtIso = null;

    const btn = document.getElementById('btn-toggle-enroll');
    const pill = document.getElementById('enroll-live-pill');
    const box = document.getElementById('enroll-status-box');

    if (btn) {
        btn.className = 'btn btn-primary btn-sm';
        btn.innerHTML = '<svg class="btn-svg" viewBox="0 0 24 24"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg> Aguardar Cartão';
    }
    if (pill) {
        pill.className = 'status-pill status-offline';
        pill.innerHTML = 'Aguardando início';
    }
    if (box) {
        box.style.color = 'var(--text-secondary)';
        box.innerHTML = 'Clique em <strong>Aguardar Cartão</strong> e encoste o crachá/tag RFID no leitor do ESP32 para capturar o UID automaticamente.';
    }
}

async function toggleCardEnrollment() {
    if (enrollmentActive) {
        await stopCardEnrollment(false);
        resetEnrollmentUi();
        return;
    }
    await startCardEnrollment();
}

async function startCardEnrollment() {
    const deviceId = document.getElementById('enroll-device-id').value || null;
    const btn = document.getElementById('btn-toggle-enroll');
    const pill = document.getElementById('enroll-live-pill');
    const box = document.getElementById('enroll-status-box');

    try {
        enrollmentStartedAtIso = new Date().toISOString();
        await apiFetch('/cards/enrollment/start', {
            method: 'POST',
            body: { device_id: deviceId }
        });

        enrollmentActive = true;
        btn.className = 'btn btn-danger btn-sm';
        btn.textContent = '✕ Cancelar Leitura';

        pill.className = 'status-pill status-warning';
        pill.innerHTML = '<span class="pulse-dot"></span> Escutando leitor';

        const alvo = deviceId ? `no leitor <strong>${escapeHtml(deviceId)}</strong>` : 'em qualquer leitor ESP32 online';
        box.style.color = '#fde68a';
        box.innerHTML = `⏳ Encoste o cartão RFID ${alvo} agora...`;

        startEnrollmentListeners();
    } catch (err) {
        showToast(`Erro ao iniciar leitura: ${err.message}`, 'danger');
    }
}

async function stopCardEnrollment(silent = false) {
    stopEnrollmentListeners();
    if (!enrollmentActive) return;

    enrollmentActive = false;
    if (!silent) {
        try {
            await apiFetch('/cards/enrollment/stop', { method: 'POST' });
        } catch (_) {
            // ignore
        }
    } else {
        apiFetch('/cards/enrollment/stop', { method: 'POST' }).catch(() => {});
    }
}

function startEnrollmentListeners() {
    stopEnrollmentListeners();

    if (typeof EventSource !== 'undefined') {
        enrollmentEventSource = new EventSource('/api/v1/access-logs/stream', { withCredentials: true });
        enrollmentEventSource.addEventListener('card_scanned', (event) => {
            try {
                const scan = JSON.parse(event.data);
                handleCardScannedResult(scan);
            } catch (_) {
                // ignore malformed SSE
            }
        });
    }

    // Fallback por polling caso SSE seja bloqueado por proxy/rede
    enrollmentPollTimer = setInterval(async () => {
        if (!enrollmentActive) return;
        try {
            const res = await apiFetch('/cards/enrollment/status');
            const st = res?.data;
            if (st?.last_scan && (!enrollmentStartedAtIso || st.last_scan.scanned_at >= enrollmentStartedAtIso)) {
                handleCardScannedResult(st.last_scan);
            } else if (st && !st.active && enrollmentActive) {
                resetEnrollmentUi();
            }
        } catch (_) {
            // ignore transient polling error
        }
    }, 1500);
}

function stopEnrollmentListeners() {
    if (enrollmentEventSource) {
        enrollmentEventSource.close();
        enrollmentEventSource = null;
    }
    if (enrollmentPollTimer) {
        clearInterval(enrollmentPollTimer);
        enrollmentPollTimer = null;
    }
}

function handleCardScannedResult(scan) {
    if (!scan || !scan.rfid_uid) return;

    stopEnrollmentListeners();
    enrollmentActive = false;

    const uidInput = document.getElementById('card-uid');
    const userSelect = document.getElementById('card-user-id');
    const btn = document.getElementById('btn-toggle-enroll');
    const pill = document.getElementById('enroll-live-pill');
    const box = document.getElementById('enroll-status-box');

    uidInput.value = scan.rfid_uid;

    btn.className = 'btn btn-primary btn-sm';
    btn.innerHTML = '<svg class="btn-svg" viewBox="0 0 24 24"><path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9"/><path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5"/><circle cx="12" cy="12" r="2"/><path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/><path d="M19.1 4.9C23 8.8 23 15.1 19.1 19"/></svg> Ler Outro Cartão';

    if (scan.already_registered && scan.existing_card) {
        pill.className = 'status-pill status-warning';
        pill.innerHTML = 'Já cadastrado';

        const owner = scan.existing_card.user_name || 'Outro usuário';
        box.style.color = 'var(--warning)';
        box.innerHTML = `⚠️ O cartão <code>${escapeHtml(scan.rfid_uid)}</code> já está vinculado a <strong>${escapeHtml(owner)}</strong> (Status: ${escapeHtml(scan.existing_card.status)}).`;
        showToast(`Cartão ${scan.rfid_uid} já pertence a ${owner}.`, 'warning');
    } else {
        pill.className = 'status-pill status-active';
        pill.innerHTML = 'Cartão lido';

        const origem = scan.device_id ? ` pelo leitor <strong>${escapeHtml(scan.device_id)}</strong>` : '';
        box.style.color = 'var(--success)';
        box.innerHTML = `✅ UID <code>${escapeHtml(scan.rfid_uid)}</code> capturado${origem}! Agora selecione o usuário abaixo para vincular.`;
        showToast(`Cartão ${scan.rfid_uid} lido com sucesso!`, 'success');

        if (!userSelect.value) {
            userSelect.focus();
        }
    }
}

async function handleSaveCard(e) {
    e.preventDefault();
    const id = document.getElementById('card-id').value;
    const user_id = document.getElementById('card-user-id').value;
    const rfid_uid = document.getElementById('card-uid').value.trim().toUpperCase();
    const label = document.getElementById('card-label').value.trim();
    const status = document.getElementById('card-status').value;

    const payload = { user_id: Number(user_id), rfid_uid, label, status };

    try {
        if (id) {
            await apiFetch(`/cards/${id}`, {
                method: 'PUT',
                body: payload
            });
            showToast('Cartão RFID atualizado com sucesso!', 'success');
        } else {
            await apiFetch('/cards', {
                method: 'POST',
                body: payload
            });
            showToast('Cartão RFID associado com sucesso!', 'success');
        }
        closeCardModal();
        await Promise.all([loadCards(), loadUsers()]);
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

async function deleteCard(cardId) {
    const card = cardsCache.find(c => Number(c.id) === Number(cardId));
    const cardInfo = card ? `${card.rfid_uid} (${card.user_name || 'Sem usuário'})` : `#${cardId}`;
    if (!confirm(`Deseja realmente excluir o cartão RFID ${cardInfo}? Esta ação não pode ser desfeita.`)) {
        return;
    }

    try {
        await apiFetch(`/cards/${cardId}`, { method: 'DELETE' });
        showToast('Cartão RFID excluído com sucesso!', 'success');
        await Promise.all([loadCards(), loadUsers()]);
    } catch (err) {
        showToast(err.message, 'danger');
    }
}

function debounce(func, wait) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}
