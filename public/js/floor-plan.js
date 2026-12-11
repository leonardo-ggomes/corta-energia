/**
 * SENTRY - Planta Baixa Interativa
 * ─────────────────────────────────────────────────────────────────────────────
 * - Carrega o SVG da planta (public/img/planta-baixa.svg) inline no painel.
 * - Cada <polygon class="room"> é um ambiente selecionável (84 ids, ex: p-sala-05).
 * - Um ambiente é vinculado a uma sala do sistema pelo campo `map_area_id`
 *   (ou, como alternativa, quando o room_code da sala é igual ao id do ambiente).
 * - Quando o dispositivo do ambiente está ligado (cartão inserido => sessão de uso
 *   ATIVA), o ambiente é preenchido em vermelho. Ao retirar o cartão a sessão é
 *   encerrada e o ambiente volta ao estado anterior (branco).
 * - Clicar em um ambiente abre uma gaveta para gerenciar dispositivo, usuários e cartões.
 */
const FloorPlan = (() => {
    const SVG_URL = '/img/planta-baixa.svg';
    const POLL_INTERVAL_MS = 20000;

    const GROUP_LABELS = {
        'bloco-a': 'Bloco A',
        'bloco-b': 'Bloco B',
        'predio-principal': 'Prédio Principal',
        'escadas': 'Escadas / Sanitários',
        'bloco-leste': 'Bloco Leste',
        'externos': 'Área Externa'
    };

    const ICONS = {
        power: '<svg class="btn-svg" viewBox="0 0 24 24"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>',
        bolt: '<svg class="btn-svg" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
        link: '<svg class="btn-svg" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
        plus: '<svg class="btn-svg" viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
        swap: '<svg class="btn-svg" viewBox="0 0 24 24"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
        check: '<svg class="btn-svg" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
        close: '<svg class="btn-svg" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        copy: '<svg class="btn-svg" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        alert: '<svg class="btn-svg" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
    };

    const CARD_STATUS_LABELS = {
        ACTIVE: 'Ativo',
        INACTIVE: 'Inativo',
        LOST: 'Perdido',
        REVOKED: 'Revogado'
    };

    const state = {
        root: null,
        svg: null,
        canvas: null,
        tooltip: null,
        fullViewBox: null,
        viewBox: null,
        areas: new Map(),          // areaId -> { id, el, name, tipo, group, groupLabel, label }
        rooms: [],
        devices: [],
        sessionsByRoom: new Map(), // roomId -> sessão ativa
        roomByArea: new Map(),     // areaId -> room
        serverOffsetMs: 0,
        filter: 'all',
        search: '',
        selectedAreaId: null,
        activeTab: 'devices',
        refs: { users: null, cards: null, permissions: null },
        lastApiKey: null,
        refreshTimer: null,
        pollTimer: null,
        tickTimer: null,
        hoverAreaId: null,
        loaded: false
    };

    // ─── Utilidades ───────────────────────────────────────────────────────────
    const $ = (sel, ctx = document) => ctx.querySelector(sel);
    const esc = (v) => escapeHtml(v == null ? '' : String(v));

    function nowServer() {
        return Date.now() + state.serverOffsetMs;
    }

    function formatElapsed(startedAt) {
        const start = new Date(startedAt).getTime();
        if (isNaN(start)) return '--:--:--';
        let secs = Math.max(0, Math.floor((nowServer() - start) / 1000));
        const h = Math.floor(secs / 3600); secs -= h * 3600;
        const m = Math.floor(secs / 60); const s = secs - m * 60;
        return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
    }

    function formatElapsedShort(startedAt) {
        const start = new Date(startedAt).getTime();
        if (isNaN(start)) return '';
        const mins = Math.max(0, Math.floor((nowServer() - start) / 60000));
        if (mins < 1) return 'menos de 1 min';
        if (mins < 60) return `${mins} min`;
        return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}min`;
    }

    function listFrom(res, key) {
        return res?.data?.[key] || (Array.isArray(res?.data) ? res.data : []);
    }

    // ─── Inicialização ────────────────────────────────────────────────────────
    async function init(rootId = 'floor-plan-panel') {
        state.root = document.getElementById(rootId);
        if (!state.root) return;
        state.canvas = $('#fp-canvas', state.root);

        createTooltip();
        createDrawer();
        bindToolbar();

        try {
            await loadSvg();
            bindSvgEvents();
            await refresh();
            state.loaded = true;
        } catch (err) {
            state.canvas.innerHTML = `<div class="fp-loading" style="color:#ef4444;">✕ Não foi possível carregar a planta baixa: ${esc(err.message)}</div>`;
            return;
        }

        state.pollTimer = setInterval(() => refresh({ silent: true }), POLL_INTERVAL_MS);
        state.tickTimer = setInterval(tick, 1000);
    }

    async function loadSvg() {
        const res = await fetch(SVG_URL, { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();

        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        const svg = doc.querySelector('svg');
        if (!svg || doc.querySelector('parsererror')) throw new Error('SVG inválido');

        svg.removeAttribute('width');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'Planta baixa interativa dos ambientes');

        state.canvas.innerHTML = '';
        state.canvas.appendChild(document.importNode(svg, true));
        const hint = document.createElement('div');
        hint.className = 'fp-hint';
        hint.textContent = 'Clique em um ambiente para gerenciar · Ctrl + rolagem para zoom · arraste para mover';
        state.canvas.appendChild(hint);

        state.svg = state.canvas.querySelector('svg');
        const vb = state.svg.viewBox.baseVal;
        state.fullViewBox = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };
        state.viewBox = { ...state.fullViewBox };

        // Indexa os ambientes
        state.areas.clear();
        state.svg.querySelectorAll('polygon.room[id], path.room[id]').forEach(el => {
            const group = el.closest('g[id]')?.id || '';
            el.setAttribute('tabindex', '0');
            el.setAttribute('role', 'button');
            el.setAttribute('aria-label', el.dataset.name || el.id);
            state.areas.set(el.id, {
                id: el.id,
                el,
                name: el.dataset.name || el.id,
                tipo: el.dataset.tipo || 'ambiente',
                group,
                groupLabel: GROUP_LABELS[group] || group,
                label: null
            });
        });

        // Associa rótulos vermelhos (ex: "P05" -> p-sala-05) para contraste quando ocupado
        state.svg.querySelectorAll('text.label').forEach(t => {
            const m = (t.textContent || '').trim().match(/^([A-Za-z])(\d+)$/);
            if (!m) return;
            const id = `${m[1].toLowerCase()}-sala-${m[2].padStart(2, '0')}`;
            const area = state.areas.get(id);
            if (area) area.label = t;
        });
    }

    // ─── Dados ────────────────────────────────────────────────────────────────
    async function refresh({ silent = true } = {}) {
        try {
            const [roomsRes, usageRes, devicesRes] = await Promise.all([
                apiFetch('/rooms'),
                apiFetch('/rooms/usage?status=ACTIVE'),
                apiFetch('/devices')
            ]);

            state.rooms = listFrom(roomsRes, 'rooms');
            state.devices = listFrom(devicesRes, 'devices');

            const usage = usageRes?.data || {};
            if (usage.stats?.serverTime) {
                const serverMs = new Date(usage.stats.serverTime).getTime();
                if (!isNaN(serverMs)) state.serverOffsetMs = serverMs - Date.now();
            }

            state.sessionsByRoom.clear();
            (usage.activeSessions || []).forEach(s => {
                if (s.status === 'ACTIVE') state.sessionsByRoom.set(Number(s.room_id), s);
            });

            buildAreaIndex();
            paint();
            renderStats();
            renderActiveStrip();
            if (state.selectedAreaId) renderDrawer();
        } catch (err) {
            if (!silent) showToast(`Erro ao atualizar a planta: ${err.message}`, 'danger');
            console.warn('[FloorPlan] Falha ao atualizar:', err);
        }
    }

    function scheduleRefresh(delay = 300) {
        if (state.refreshTimer) clearTimeout(state.refreshTimer);
        state.refreshTimer = setTimeout(() => refresh({ silent: true }), delay);
    }

    function buildAreaIndex() {
        state.roomByArea.clear();
        // 1º: vínculo explícito pelo campo map_area_id
        state.rooms.forEach(room => {
            const key = (room.map_area_id || '').toString().trim().toLowerCase();
            if (key && state.areas.has(key) && !state.roomByArea.has(key)) {
                state.roomByArea.set(key, room);
            }
        });
        // 2º: alternativa — room_code igual ao id do ambiente (ex: P-SALA-05)
        state.rooms.forEach(room => {
            if (room.map_area_id) return;
            const key = (room.room_code || '').toString().trim().toLowerCase();
            if (key && state.areas.has(key) && !state.roomByArea.has(key)) {
                state.roomByArea.set(key, room);
            }
        });
    }

    function getAreaInfo(areaId) {
        const area = state.areas.get(areaId);
        const room = state.roomByArea.get(areaId) || null;
        const session = room ? state.sessionsByRoom.get(Number(room.id)) || null : null;
        const devices = room ? state.devices.filter(d => Number(d.room_id) === Number(room.id)) : [];
        const offline = devices.length > 0 && devices.every(d => d.connection_status !== 'ONLINE');
        return { area, room, session, devices, occupied: Boolean(session), offline };
    }

    // ─── Pintura do mapa ──────────────────────────────────────────────────────
    function paint() {
        const term = state.search.trim().toLowerCase();

        state.areas.forEach((area, id) => {
            const info = getAreaInfo(id);
            const el = area.el;

            el.classList.toggle('fp-occupied', info.occupied);
            el.classList.toggle('fp-linked', Boolean(info.room) && !info.occupied);
            el.classList.toggle('fp-device-offline', Boolean(info.room) && info.offline && !info.occupied);
            el.classList.toggle('fp-selected', state.selectedAreaId === id);
            el.dataset.status = info.occupied ? 'ocupado' : 'livre';
            if (area.label) area.label.classList.toggle('fp-label-on-red', info.occupied);

            // Filtro rápido
            let visible = true;
            if (state.filter === 'occupied') visible = info.occupied;
            else if (state.filter === 'linked') visible = Boolean(info.room);
            else if (state.filter === 'unlinked') visible = !info.room;

            // Busca textual
            let match = false;
            if (term) {
                const haystack = [
                    id, area.name, area.groupLabel,
                    info.room?.name, info.room?.room_code,
                    info.session?.user_name, info.session?.rfid_uid,
                    ...info.devices.map(d => `${d.device_id} ${d.name}`)
                ].filter(Boolean).join(' ').toLowerCase();
                match = haystack.includes(term);
                if (!match) visible = false;
            }

            el.classList.toggle('fp-dimmed', !visible);
            el.classList.toggle('fp-match', Boolean(term) && match && state.selectedAreaId !== id);
        });
    }

    function renderStats() {
        const linked = state.roomByArea.size;
        let occupied = 0;
        state.roomByArea.forEach(room => { if (state.sessionsByRoom.has(Number(room.id))) occupied++; });
        const online = state.devices.filter(d => d.connection_status === 'ONLINE').length;

        $('#fp-stat-linked', state.root).textContent = `${linked}/${state.areas.size}`;
        $('#fp-stat-occupied', state.root).textContent = occupied;
        $('#fp-stat-free', state.root).textContent = Math.max(0, linked - occupied);
        $('#fp-stat-online', state.root).textContent = `${online}/${state.devices.length}`;
    }

    function renderActiveStrip() {
        const strip = $('#fp-active-strip', state.root);
        if (!strip) return;
        const items = [];
        state.roomByArea.forEach((room, areaId) => {
            const s = state.sessionsByRoom.get(Number(room.id));
            if (s) items.push({ areaId, room, s });
        });

        // Sessões ativas em salas que não estão no mapa também são informadas
        const unmapped = [];
        state.sessionsByRoom.forEach((s, roomId) => {
            const onMap = [...state.roomByArea.values()].some(r => Number(r.id) === roomId);
            if (!onMap) unmapped.push(s);
        });

        if (!items.length && !unmapped.length) {
            strip.innerHTML = `<span style="color:var(--text-muted); font-size:0.8rem;">Nenhum ambiente energizado no momento.</span>`;
            return;
        }

        strip.innerHTML = `<span style="color:var(--text-muted); font-size:0.75rem; font-weight:600; text-transform:uppercase; letter-spacing:.4px;">Em uso agora:</span>` +
            items.map(({ areaId, room, s }) => `
                <button class="fp-chip fp-chip-active-room" data-open-area="${esc(areaId)}" title="${esc(room.name)} — ${esc(s.user_name)}">
                    <span class="pulse-dot"></span> ${esc(state.areas.get(areaId)?.name || room.name)} · ${esc(s.user_name)}
                </button>`).join('') +
            unmapped.map(s => `
                <span class="fp-chip" title="Sala sem ambiente vinculado na planta" style="cursor:default; opacity:.75;">
                    <span class="pulse-dot" style="color:var(--danger);"></span> ${esc(s.room_name)} · ${esc(s.user_name)} (fora do mapa)
                </span>`).join('');
    }

    function tick() {
        // Atualiza o cronômetro da sessão na gaveta aberta e no tooltip
        if (state.selectedAreaId) {
            const el = document.getElementById('fp-elapsed');
            if (el && el.dataset.start) el.textContent = formatElapsed(el.dataset.start);
        }
        if (state.hoverAreaId && state.tooltip.classList.contains('visible')) {
            updateTooltipContent(state.hoverAreaId);
        }
    }

    // ─── Eventos: toolbar, zoom e pan ─────────────────────────────────────────
    function bindToolbar() {
        const searchInput = $('#fp-search', state.root);
        searchInput?.addEventListener('input', () => {
            state.search = searchInput.value;
            paint();
        });

        state.root.querySelectorAll('[data-fp-filter]').forEach(btn => {
            btn.addEventListener('click', () => {
                state.filter = btn.dataset.fpFilter;
                state.root.querySelectorAll('[data-fp-filter]').forEach(b => b.classList.toggle('active', b === btn));
                paint();
            });
        });

        $('#fp-zoom-in', state.root)?.addEventListener('click', () => zoomBy(0.8));
        $('#fp-zoom-out', state.root)?.addEventListener('click', () => zoomBy(1.25));
        $('#fp-zoom-reset', state.root)?.addEventListener('click', resetZoom);
        $('#fp-refresh', state.root)?.addEventListener('click', () => {
            refresh({ silent: false }).then(() => showToast('Planta atualizada.', 'info'));
        });

        $('#fp-active-strip', state.root)?.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-open-area]');
            if (btn) openArea(btn.dataset.openArea);
        });
    }

    function applyViewBox() {
        const v = state.viewBox;
        state.svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    }

    function clampViewBox() {
        const f = state.fullViewBox, v = state.viewBox;
        v.w = Math.min(f.w, Math.max(f.w / 8, v.w));
        v.h = v.w * (f.h / f.w);
        v.x = Math.min(f.x + f.w - v.w, Math.max(f.x, v.x));
        v.y = Math.min(f.y + f.h - v.h, Math.max(f.y, v.y));
    }

    function zoomBy(factor, cx = null, cy = null) {
        const v = state.viewBox;
        const centerX = cx ?? v.x + v.w / 2;
        const centerY = cy ?? v.y + v.h / 2;
        const newW = v.w * factor;
        const newH = v.h * factor;
        v.x = centerX - (centerX - v.x) * (newW / v.w);
        v.y = centerY - (centerY - v.y) * (newH / v.h);
        v.w = newW; v.h = newH;
        clampViewBox();
        applyViewBox();
    }

    function resetZoom() {
        state.viewBox = { ...state.fullViewBox };
        applyViewBox();
    }

    function clientToSvg(clientX, clientY) {
        const pt = state.svg.createSVGPoint();
        pt.x = clientX; pt.y = clientY;
        const ctm = state.svg.getScreenCTM();
        return ctm ? pt.matrixTransform(ctm.inverse()) : { x: 0, y: 0 };
    }

    function bindSvgEvents() {
        const svg = state.svg;
        let drag = null;
        let suppressClick = false;

        svg.addEventListener('wheel', (e) => {
            if (!e.ctrlKey && !e.metaKey) return; // não sequestra a rolagem da página
            e.preventDefault();
            const p = clientToSvg(e.clientX, e.clientY);
            zoomBy(e.deltaY < 0 ? 0.85 : 1.18, p.x, p.y);
        }, { passive: false });

        svg.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            drag = { startX: e.clientX, startY: e.clientY, vb: { ...state.viewBox }, moved: false, id: e.pointerId };
        });

        svg.addEventListener('pointermove', (e) => {
            if (drag) {
                const dx = e.clientX - drag.startX;
                const dy = e.clientY - drag.startY;
                if (!drag.moved && Math.hypot(dx, dy) > 6) {
                    drag.moved = true;
                    state.canvas.classList.add('dragging');
                    try { svg.setPointerCapture(drag.id); } catch (_) { /* ignore */ }
                    hideTooltip();
                }
                if (drag.moved) {
                    const scale = drag.vb.w / svg.getBoundingClientRect().width;
                    state.viewBox.x = drag.vb.x - dx * scale;
                    state.viewBox.y = drag.vb.y - dy * scale;
                    clampViewBox();
                    applyViewBox();
                    return;
                }
            }

            const areaEl = e.target.closest?.('.room');
            if (areaEl && state.areas.has(areaEl.id)) showTooltip(areaEl.id, e.clientX, e.clientY);
            else hideTooltip();
        });

        const endDrag = () => {
            if (drag?.moved) suppressClick = true;
            drag = null;
            state.canvas.classList.remove('dragging');
        };
        svg.addEventListener('pointerup', endDrag);
        svg.addEventListener('pointercancel', endDrag);
        svg.addEventListener('pointerleave', () => { if (!drag) hideTooltip(); });

        svg.addEventListener('click', (e) => {
            if (suppressClick) { suppressClick = false; return; }
            const areaEl = e.target.closest('.room');
            if (areaEl && state.areas.has(areaEl.id)) openArea(areaEl.id);
        });

        svg.addEventListener('keydown', (e) => {
            if ((e.key === 'Enter' || e.key === ' ') && e.target.classList?.contains('room')) {
                e.preventDefault();
                openArea(e.target.id);
            }
        });
    }

    // ─── Tooltip ──────────────────────────────────────────────────────────────
    function createTooltip() {
        state.tooltip = document.createElement('div');
        state.tooltip.className = 'fp-tooltip';
        document.body.appendChild(state.tooltip);
    }

    function updateTooltipContent(areaId) {
        const { area, room, session, devices } = getAreaInfo(areaId);
        if (!area) return;
        let html = `<div class="fp-tt-title">${esc(area.name)}</div>
            <div class="fp-tt-muted">${esc(area.groupLabel)} · ${esc(area.id)}</div>`;

        if (!room) {
            html += `<div style="margin-top:6px;" class="fp-tt-muted">Sem sala vinculada — clique para configurar.</div>`;
        } else {
            html += `<div style="margin-top:6px;">Sala: <strong>${esc(room.name)}</strong> <span class="fp-tt-muted">(${esc(room.room_code)})</span></div>`;
            if (session) {
                const isRemote = String(session.rfid_uid || '').toUpperCase() === 'REMOTO';
                html += `<div class="fp-tt-red">● Ligado — ${esc(session.user_name)}</div>
                    <div class="fp-tt-muted">${isRemote ? 'Acionamento remoto' : `Cartão ${esc(session.rfid_uid)}`} · há ${esc(formatElapsedShort(session.started_at))}</div>`;
            } else {
                html += `<div class="fp-tt-green">○ Livre (energia desligada)</div>`;
            }
            const online = devices.filter(d => d.connection_status === 'ONLINE').length;
            html += `<div class="fp-tt-muted">${devices.length} dispositivo(s) · ${online} online</div>`;
        }
        state.tooltip.innerHTML = html;
    }

    function showTooltip(areaId, x, y) {
        if (state.hoverAreaId !== areaId) {
            state.hoverAreaId = areaId;
            updateTooltipContent(areaId);
        }
        const tt = state.tooltip;
        tt.classList.add('visible');
        const rect = tt.getBoundingClientRect();
        let left = x + 16, top = y + 16;
        if (left + rect.width > window.innerWidth - 8) left = x - rect.width - 16;
        if (top + rect.height > window.innerHeight - 8) top = y - rect.height - 16;
        tt.style.left = `${Math.max(8, left)}px`;
        tt.style.top = `${Math.max(8, top)}px`;
    }

    function hideTooltip() {
        state.hoverAreaId = null;
        state.tooltip?.classList.remove('visible');
    }

    // ─── Gaveta de gerenciamento ──────────────────────────────────────────────
    function createDrawer() {
        const backdrop = document.createElement('div');
        backdrop.className = 'fp-drawer-backdrop';
        backdrop.id = 'fp-drawer-backdrop';
        backdrop.addEventListener('click', closeDrawer);

        const drawer = document.createElement('aside');
        drawer.className = 'fp-drawer';
        drawer.id = 'fp-drawer';
        drawer.setAttribute('aria-hidden', 'true');
        drawer.innerHTML = `
            <div class="fp-drawer-header">
                <div style="min-width:0;">
                    <h3 id="fp-drawer-title">Ambiente</h3>
                    <div class="fp-drawer-sub" id="fp-drawer-sub"></div>
                </div>
                <button class="modal-close" id="fp-drawer-close" title="Fechar (Esc)">${ICONS.close}</button>
            </div>
            <div class="fp-drawer-body" id="fp-drawer-body"></div>`;

        document.body.appendChild(backdrop);
        document.body.appendChild(drawer);

        $('#fp-drawer-close').addEventListener('click', closeDrawer);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && state.selectedAreaId) closeDrawer();
        });

        // Delegação de eventos para todas as ações da gaveta
        drawer.addEventListener('click', onDrawerClick);
        drawer.addEventListener('submit', onDrawerSubmit);
    }

    async function openArea(areaId) {
        if (!state.areas.has(areaId)) return;
        hideTooltip();
        const changed = state.selectedAreaId !== areaId;
        state.selectedAreaId = areaId;
        if (changed) { state.activeTab = 'devices'; state.lastApiKey = null; }

        document.getElementById('fp-drawer').classList.add('open');
        document.getElementById('fp-drawer').setAttribute('aria-hidden', 'false');
        document.getElementById('fp-drawer-backdrop').classList.add('open');
        paint();
        renderDrawer();

        await loadRefs();
        if (state.selectedAreaId === areaId) renderDrawer();
    }

    function closeDrawer() {
        state.selectedAreaId = null;
        state.lastApiKey = null;
        document.getElementById('fp-drawer').classList.remove('open');
        document.getElementById('fp-drawer').setAttribute('aria-hidden', 'true');
        document.getElementById('fp-drawer-backdrop').classList.remove('open');
        paint();
    }

    async function loadRefs({ force = false } = {}) {
        const { room } = state.selectedAreaId ? getAreaInfo(state.selectedAreaId) : {};
        const tasks = [];

        if (force || !state.refs.users) {
            tasks.push(apiFetch('/users').then(r => { state.refs.users = listFrom(r, 'users'); }).catch(() => { state.refs.users = []; }));
        }
        if (force || !state.refs.cards) {
            tasks.push(apiFetch('/cards').then(r => { state.refs.cards = listFrom(r, 'cards'); }).catch(() => { state.refs.cards = []; }));
        }
        if (room) {
            tasks.push(apiFetch(`/permissions?room_id=${encodeURIComponent(room.id)}&status=ACTIVE`)
                .then(r => { state.refs.permissions = { roomId: room.id, list: listFrom(r, 'permissions') }; })
                .catch(() => { state.refs.permissions = { roomId: room.id, list: [] }; }));
        } else {
            state.refs.permissions = null;
        }
        await Promise.all(tasks);
    }

    function roomPermissions(room) {
        if (!room || !state.refs.permissions || Number(state.refs.permissions.roomId) !== Number(room.id)) return null;
        return state.refs.permissions.list.filter(p => p.status === 'ACTIVE');
    }

    function renderDrawer() {
        const areaId = state.selectedAreaId;
        if (!areaId) return;
        const info = getAreaInfo(areaId);
        const { area, room, session } = info;

        $('#fp-drawer-title').textContent = area.name;
        $('#fp-drawer-sub').innerHTML = `
            <span class="code-badge">${esc(area.id)}</span>
            <span>${esc(area.groupLabel)}</span>
            <span>·</span>
            <span>${area.tipo === 'corredor' ? 'Corredor / Galeria' : area.tipo === 'externo' ? 'Área externa' : 'Ambiente'}</span>
            ${room
                ? (session
                    ? '<span class="status-pill status-denied"><span class="pulse-dot"></span> Ligado</span>'
                    : '<span class="status-pill status-active">Livre</span>')
                : '<span class="status-pill status-offline">Sem vínculo</span>'}`;

        const body = $('#fp-drawer-body');
        body.innerHTML = room ? renderLinkedArea(info) : renderUnlinkedArea(info);
    }

    // ── Ambiente ainda sem sala vinculada
    function renderUnlinkedArea({ area }) {
        const linkedIds = new Set([...state.roomByArea.values()].map(r => Number(r.id)));
        const available = state.rooms.filter(r => !linkedIds.has(Number(r.id)));
        const suggestedCode = area.id.toUpperCase();
        const codeTaken = state.rooms.some(r => (r.room_code || '').toUpperCase() === suggestedCode);

        return `
            <div class="fp-status-card off">
                <div class="fp-status-title"><span class="fp-power-dot"></span> Ambiente ainda não monitorado</div>
                <div style="font-size:0.82rem; color:var(--text-secondary);">
                    Vincule este ambiente a uma sala do sistema para instalar dispositivos ESP32,
                    autorizar usuários e acompanhar o uso em tempo real.
                </div>
            </div>

            <div class="fp-section">
                <h4>Vincular a uma sala existente</h4>
                ${available.length ? `
                <form class="fp-form" data-form="link-room">
                    <div class="form-group">
                        <label class="form-label">Sala cadastrada</label>
                        <select class="form-select" name="room_id" required>
                            <option value="">Selecione...</option>
                            ${available.map(r => `<option value="${esc(r.id)}">${esc(r.name)} (${esc(r.room_code)})${r.status !== 'ACTIVE' ? ' — inativa' : ''}</option>`).join('')}
                        </select>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.link} Vincular ambiente</button></div>
                </form>` : `<div class="fp-empty">Todas as salas cadastradas já estão vinculadas a ambientes.</div>`}
            </div>

            <div class="fp-divider">ou</div>

            <div class="fp-section">
                <h4>Cadastrar nova sala para este ambiente</h4>
                <form class="fp-form" data-form="create-room">
                    <div class="fp-form-row">
                        <div class="form-group">
                            <label class="form-label">Código</label>
                            <input class="form-input" name="room_code" required maxlength="50" value="${codeTaken ? '' : esc(suggestedCode)}" placeholder="Ex: ${esc(suggestedCode)}" style="text-transform:uppercase;">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Bloco</label>
                            <input class="form-input" name="block" maxlength="50" value="${esc(area.groupLabel)}">
                        </div>
                    </div>
                    <div class="form-group">
                        <label class="form-label">Nome de exibição</label>
                        <input class="form-input" name="name" required maxlength="100" value="${esc(area.name)}">
                    </div>
                    <div class="form-group">
                        <label class="form-label">Descrição (opcional)</label>
                        <input class="form-input" name="description" maxlength="255" placeholder="Ex: Laboratório de Eletrônica">
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.plus} Cadastrar e vincular</button></div>
                </form>
            </div>`;
    }

    // ── Ambiente vinculado
    function renderLinkedArea(info) {
        const { room, session, devices } = info;
        const perms = roomPermissions(room);
        const cardsForRoom = getRoomCards(room, perms, session);

        const isRemoteSession = session && String(session.rfid_uid || '').toUpperCase() === 'REMOTO';
        const statusCard = session ? `
            <div class="fp-status-card on">
                <div class="fp-status-row">
                    <div class="fp-status-title"><span class="fp-power-dot"></span> ${isRemoteSession ? 'Energia ligada remotamente' : 'Dispositivo ligado — cartão inserido'}</div>
                    <span class="fp-elapsed" id="fp-elapsed" data-start="${esc(session.started_at)}">${formatElapsed(session.started_at)}</span>
                </div>
                <dl class="fp-kv">
                    <dt>${isRemoteSession ? 'Acionado por' : 'Usuário'}</dt><dd><strong>${esc(session.user_name)}</strong>${session.user_job_title ? ` <span style="color:var(--text-muted)">· ${esc(session.user_job_title)}</span>` : ''}</dd>
                    <dt>Origem</dt><dd>${isRemoteSession ? '<span class="status-pill status-warning">Plataforma (Remoto)</span>' : `<span class="code-badge">${esc(session.rfid_uid)}</span>${session.card_label ? ` ${esc(session.card_label)}` : ''}`}</dd>
                    <dt>Dispositivo</dt><dd>${esc(session.device_name || session.device_code || '—')}</dd>
                    <dt>Início</dt><dd>${esc(formatDate(session.started_at))}</dd>
                </dl>
                <div class="fp-form-actions">
                    <button class="btn btn-danger btn-sm" data-action="power-off" title="Envia comando ao ESP32 para cortar a energia mesmo se o cartão ainda estiver inserido">${ICONS.power} Desligar Energia Remotamente</button>
                </div>
            </div>` : `
            <div class="fp-status-card off">
                <div class="fp-status-row">
                    <div class="fp-status-title"><span class="fp-power-dot"></span> Ambiente livre — energia desligada</div>
                </div>
                <div style="font-size:0.8rem; color:var(--text-muted);">
                    O ambiente ficará vermelho ao inserir um cartão autorizado ou ao acionar a energia remotamente abaixo.
                </div>
                <div class="fp-form-actions">
                    <button class="btn btn-primary btn-sm" data-action="power-on" title="Envia comando ao ESP32 para ligar a energia mesmo sem cartão">${ICONS.bolt} Ligar Energia Remotamente</button>
                </div>
            </div>`;

        const tabs = [
            { key: 'devices', label: 'Dispositivo', count: devices.length },
            { key: 'users', label: 'Usuários', count: perms ? perms.length : '…' },
            { key: 'cards', label: 'Cartões', count: cardsForRoom ? cardsForRoom.length : '…' },
            { key: 'room', label: 'Sala', count: null }
        ];

        let content = '';
        if (state.activeTab === 'devices') content = renderDevicesTab(info);
        else if (state.activeTab === 'users') content = renderUsersTab(info, perms);
        else if (state.activeTab === 'cards') content = renderCardsTab(info, perms, cardsForRoom);
        else content = renderRoomTab(info);

        return `
            ${statusCard}
            <div class="fp-tabs" role="tablist">
                ${tabs.map(t => `
                    <button class="tab-btn ${state.activeTab === t.key ? 'active' : ''}" data-action="tab" data-tab="${t.key}" role="tab">
                        ${t.label}${t.count !== null ? ` <span class="tab-badge">${t.count}</span>` : ''}
                    </button>`).join('')}
            </div>
            ${content}`;
    }

    function renderDevicesTab({ room, devices }) {
        const others = state.devices.filter(d => Number(d.room_id) !== Number(room.id));

        const list = devices.length ? devices.map(d => {
            const online = d.connection_status === 'ONLINE';
            const active = d.status === 'ACTIVE';
            return `
                <div class="fp-item">
                    <div class="fp-item-main">
                        <div class="fp-item-title">${esc(d.name)}</div>
                        <div class="fp-item-sub">
                            <span class="code-badge">${esc(d.device_id)}</span>
                            <span class="status-pill ${online ? 'status-online' : 'status-offline'}">${online ? 'Online' : 'Offline'}</span>
                            ${active ? '' : '<span class="status-pill status-inactive">Desativado</span>'}
                        </div>
                        <div class="fp-item-sub">Último sinal: ${esc(d.last_heartbeat_at ? formatDate(d.last_heartbeat_at) : 'nunca')}${d.ip_address ? ` · IP ${esc(d.ip_address)}` : ''}</div>
                    </div>
                    <div class="fp-item-actions">
                        <button class="btn ${active ? 'btn-danger' : 'btn-secondary'} btn-sm" data-action="device-toggle" data-id="${esc(d.id)}">${active ? 'Desativar' : 'Ativar'}</button>
                    </div>
                </div>`;
        }).join('') : `<div class="fp-empty">Nenhum dispositivo instalado neste ambiente.</div>`;

        return `
            <div class="fp-section">
                <h4>Dispositivos instalados</h4>
                <div class="fp-list">${list}</div>
            </div>

            ${state.lastApiKey ? `
            <div class="fp-section">
                <h4>Chave de API do novo dispositivo</h4>
                <div class="fp-secret" id="fp-api-key">${esc(state.lastApiKey)}</div>
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                    <span style="font-size:0.75rem; color:var(--warning); display:inline-flex; align-items:center; gap:5px;">${ICONS.alert} Copie agora: ela não será exibida novamente.</span>
                    <button class="btn btn-secondary btn-sm" data-action="copy-key">${ICONS.copy} Copiar</button>
                </div>
            </div>` : ''}

            <div class="fp-section">
                <h4>Instalar novo dispositivo ESP32</h4>
                <form class="fp-form" data-form="device-create">
                    <div class="fp-form-row">
                        <div class="form-group">
                            <label class="form-label">Identificador (device_id)</label>
                            <input class="form-input" name="device_id" required maxlength="64" placeholder="ESP32-${esc((room.room_code || '').replace(/[^A-Z0-9]/gi, '-').toUpperCase())}" style="text-transform:uppercase;">
                        </div>
                        <div class="form-group">
                            <label class="form-label">Nome</label>
                            <input class="form-input" name="name" required maxlength="100" value="Controlador ${esc(room.name)}">
                        </div>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.plus} Cadastrar dispositivo</button></div>
                </form>
            </div>

            ${others.length ? `
            <div class="fp-section">
                <h4>Transferir dispositivo existente para cá</h4>
                <form class="fp-form" data-form="device-move">
                    <div class="form-group">
                        <select class="form-select" name="device_pk" required>
                            <option value="">Selecione um dispositivo...</option>
                            ${others.map(d => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(d.device_id)}) — atualmente em ${esc(d.room_name || 'sala desconhecida')}</option>`).join('')}
                        </select>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-secondary btn-sm" type="submit">${ICONS.swap} Transferir</button></div>
                </form>
            </div>` : ''}`;
    }

    function renderUsersTab({ room, session }, perms) {
        if (!perms || !state.refs.users) return `<div class="fp-empty">Carregando usuários autorizados...</div>`;

        const usersById = new Map(state.refs.users.map(u => [Number(u.id), u]));
        const authorizedIds = new Set(perms.map(p => Number(p.user_id)));
        const candidates = state.refs.users.filter(u => !authorizedIds.has(Number(u.id)) && u.status === 'ACTIVE');

        const list = perms.length ? perms.map(p => {
            const u = usersById.get(Number(p.user_id)) || {};
            const active = (u.status || p.user_status) === 'ACTIVE';
            const inRoom = session && Number(session.user_id) === Number(p.user_id);
            return `
                <div class="fp-item ${inRoom ? 'highlight' : ''}">
                    <div class="fp-item-main">
                        <div class="fp-item-title">${esc(p.user_name || u.name)} ${inRoom ? '<span class="status-pill status-denied" style="margin-left:4px;">No ambiente</span>' : ''}</div>
                        <div class="fp-item-sub">
                            ${esc(p.user_job_title || u.job_title || '')}
                            ${p.user_email || u.email ? `· ${esc(p.user_email || u.email)}` : ''}
                            ${active ? '' : '<span class="status-pill status-inactive">Conta inativa</span>'}
                        </div>
                    </div>
                    <div class="fp-item-actions">
                        <div class="btn-group btn-group-sm" role="group">
                            <button type="button" data-action="user-toggle" data-id="${esc(p.user_id)}" title="${active ? 'Desativar conta' : 'Ativar conta'}">${active ? 'Desativar' : 'Ativar'}</button>
                            <button type="button" class="bg-danger" data-action="perm-revoke" data-id="${esc(p.id)}" title="Remover acesso a esta sala">Remover</button>
                        </div>
                    </div>
                </div>`;
        }).join('') : `<div class="fp-empty">Nenhum usuário autorizado neste ambiente.</div>`;

        return `
            <div class="fp-section">
                <h4>Usuários autorizados em ${esc(room.name)}</h4>
                <div class="fp-list">${list}</div>
            </div>

            <div class="fp-section">
                <h4>Autorizar usuário existente</h4>
                ${candidates.length ? `
                <form class="fp-form" data-form="perm-grant">
                    <div class="form-group">
                        <select class="form-select" name="user_id" required>
                            <option value="">Selecione um usuário...</option>
                            ${candidates.map(u => `<option value="${esc(u.id)}">${esc(u.name)}${u.job_title ? ` — ${esc(u.job_title)}` : ''}</option>`).join('')}
                        </select>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.check} Conceder acesso</button></div>
                </form>` : `<div class="fp-empty">Todos os usuários ativos já possuem acesso.</div>`}
            </div>

            <div class="fp-section">
                <h4>Cadastrar novo usuário com acesso</h4>
                <form class="fp-form" data-form="user-create">
                    <div class="fp-form-row">
                        <div class="form-group"><label class="form-label">Nome</label><input class="form-input" name="name" required maxlength="100"></div>
                        <div class="form-group"><label class="form-label">Cargo</label><input class="form-input" name="job_title" maxlength="60" value="PROFESSOR"></div>
                    </div>
                    <div class="fp-form-row">
                        <div class="form-group"><label class="form-label">E-mail</label><input class="form-input" type="email" name="email" required maxlength="120"></div>
                        <div class="form-group"><label class="form-label">Senha inicial</label><input class="form-input" type="password" name="password" required minlength="6" autocomplete="new-password"></div>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.plus} Cadastrar e autorizar</button></div>
                </form>
            </div>`;
    }

    function getRoomCards(room, perms, session) {
        if (!perms || !state.refs.cards) return null;
        const authorizedIds = new Set(perms.map(p => Number(p.user_id)));
        const sessionUid = session?.rfid_uid ? String(session.rfid_uid).toUpperCase() : null;
        return state.refs.cards.filter(c =>
            authorizedIds.has(Number(c.user_id)) ||
            (sessionUid && String(c.rfid_uid || '').toUpperCase() === sessionUid)
        );
    }

    function renderCardsTab({ session }, perms, cards) {
        if (!cards) return `<div class="fp-empty">Carregando cartões...</div>`;
        const sessionUid = session?.rfid_uid ? String(session.rfid_uid).toUpperCase() : null;

        const list = cards.length ? cards.map(c => {
            const inserted = sessionUid && String(c.rfid_uid || '').toUpperCase() === sessionUid;
            const active = c.status === 'ACTIVE';
            return `
                <div class="fp-item ${inserted ? 'highlight' : ''}">
                    <div class="fp-item-main">
                        <div class="fp-item-title"><span class="code-badge">${esc(c.rfid_uid)}</span> ${esc(c.label || '')}</div>
                        <div class="fp-item-sub">
                            ${esc(c.user_name || 'Sem titular')}
                            <span class="status-pill ${active ? 'status-active' : 'status-inactive'}">${esc(CARD_STATUS_LABELS[c.status] || c.status)}</span>
                            ${inserted ? '<span class="status-pill status-denied"><span class="pulse-dot"></span> Inserido agora</span>' : ''}
                        </div>
                    </div>
                    <div class="fp-item-actions">
                        ${active
                            ? `<button class="btn btn-danger btn-sm" data-action="card-status" data-id="${esc(c.id)}" data-status="REVOKED">Revogar</button>`
                            : `<button class="btn btn-secondary btn-sm" data-action="card-status" data-id="${esc(c.id)}" data-status="ACTIVE">Reativar</button>`}
                    </div>
                </div>`;
        }).join('') : `<div class="fp-empty">Nenhum cartão associado aos usuários deste ambiente.</div>`;

        return `
            <div class="fp-section">
                <h4>Cartões RFID com acesso a este ambiente</h4>
                <div class="fp-list">${list}</div>
            </div>

            <div class="fp-section">
                <h4>Associar novo cartão</h4>
                ${perms.length ? `
                <form class="fp-form" data-form="card-create">
                    <div class="form-group">
                        <label class="form-label">Titular (usuário autorizado)</label>
                        <select class="form-select" name="user_id" required>
                            ${perms.map(p => `<option value="${esc(p.user_id)}">${esc(p.user_name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="fp-form-row">
                        <div class="form-group"><label class="form-label">UID RFID</label><input class="form-input" name="rfid_uid" required maxlength="64" placeholder="Ex: 00A1B2C3D4" style="text-transform:uppercase;"></div>
                        <div class="form-group"><label class="form-label">Rótulo</label><input class="form-input" name="label" maxlength="60" placeholder="Ex: Crachá principal"></div>
                    </div>
                    <div class="fp-form-actions"><button class="btn btn-primary btn-sm" type="submit">${ICONS.plus} Associar cartão</button></div>
                </form>` : `<div class="fp-empty">Autorize ao menos um usuário na aba "Usuários" para associar cartões.</div>`}
            </div>`;
    }

    function renderRoomTab({ area, room }) {
        const active = room.status === 'ACTIVE';
        return `
            <div class="fp-section">
                <h4>Sala vinculada</h4>
                <div class="fp-status-card off">
                    <dl class="fp-kv">
                        <dt>Nome</dt><dd><strong>${esc(room.name)}</strong></dd>
                        <dt>Código</dt><dd><span class="code-badge">${esc(room.room_code)}</span></dd>
                        <dt>Bloco</dt><dd>${esc(room.block || '—')}</dd>
                        <dt>Descrição</dt><dd>${esc(room.description || '—')}</dd>
                        <dt>Status</dt><dd><span class="status-pill ${active ? 'status-active' : 'status-inactive'}">${active ? 'Ativa' : 'Inativa'}</span></dd>
                        <dt>Ambiente</dt><dd><span class="code-badge">${esc(area.id)}</span>${room.map_area_id ? '' : ' <span style="color:var(--text-muted); font-size:.75rem;">(vínculo pelo código da sala)</span>'}</dd>
                    </dl>
                </div>
            </div>
            <div class="fp-section">
                <h4>Ações</h4>
                <div class="btn-group" role="group" aria-label="Ações da sala" style="flex-wrap:wrap; align-self:flex-start;">
                    <button type="button" class="${active ? 'bg-danger' : ''}" data-action="room-toggle">${active ? 'Desativar sala' : 'Ativar sala'}</button>
                    ${room.map_area_id ? '<button type="button" data-action="room-unlink">Desvincular</button>' : ''}
                    <a href="/room-usage.html">Histórico</a>
                    <a href="/rooms.html">Cadastro</a>
                </div>
            </div>`;
    }

    // ─── Ações da gaveta ──────────────────────────────────────────────────────
    async function runAction(fn, successMsg, { reloadRefs = false } = {}) {
        try {
            const res = await fn();
            showToast(res?.message || successMsg, 'success');
            await refresh({ silent: true });
            if (reloadRefs) await loadRefs({ force: true });
            renderDrawer();
            return res;
        } catch (err) {
            showToast(err.message || 'Falha na operação.', 'danger');
            return null;
        }
    }

    async function onDrawerClick(e) {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const id = btn.dataset.id;
        const { room } = getAreaInfo(state.selectedAreaId);

        switch (action) {
            case 'tab':
                state.activeTab = btn.dataset.tab;
                renderDrawer();
                break;

            case 'power-on':
                if (!room) return;
                btn.disabled = true;
                await runAction(
                    () => apiFetch(`/rooms/${room.id}/power`, { method: 'POST', body: { action: 'ON' } }),
                    'Energia ligada remotamente.'
                );
                break;

            case 'power-off':
                if (!room) return;
                if (!confirm('Desligar a energia deste ambiente remotamente (mesmo se houver cartão inserido)?')) return;
                btn.disabled = true;
                await runAction(
                    () => apiFetch(`/rooms/${room.id}/power`, { method: 'POST', body: { action: 'OFF' } }),
                    'Energia desligada remotamente.'
                );
                break;

            case 'end-session':
                if (!confirm('Encerrar a sessão de uso e desligar este ambiente?')) return;
                btn.disabled = true;
                await runAction(() => apiFetch(`/rooms/usage/${id}/end`, { method: 'POST' }), 'Sessão encerrada.');
                break;

            case 'device-toggle':
                btn.disabled = true;
                await runAction(() => apiFetch(`/devices/${id}/status`, { method: 'PATCH' }), 'Status do dispositivo atualizado.');
                break;

            case 'copy-key':
                try {
                    await navigator.clipboard.writeText(state.lastApiKey || '');
                    showToast('Chave copiada para a área de transferência.', 'success');
                } catch (_) {
                    showToast('Não foi possível copiar automaticamente. Selecione e copie manualmente.', 'warning');
                }
                break;

            case 'perm-revoke':
                if (!confirm('Remover o acesso deste usuário ao ambiente?')) return;
                btn.disabled = true;
                await runAction(() => apiFetch(`/permissions/${id}`, { method: 'DELETE' }), 'Acesso removido.', { reloadRefs: true });
                break;

            case 'user-toggle':
                btn.disabled = true;
                await runAction(() => apiFetch(`/users/${id}/status`, { method: 'PATCH' }), 'Status do usuário atualizado.', { reloadRefs: true });
                break;

            case 'card-status':
                if (btn.dataset.status === 'REVOKED' && !confirm('Revogar este cartão? Ele deixará de liberar qualquer ambiente.')) return;
                btn.disabled = true;
                await runAction(() => apiFetch(`/cards/${id}/status`, { method: 'PATCH', body: { status: btn.dataset.status } }), 'Status do cartão atualizado.', { reloadRefs: true });
                break;

            case 'room-toggle':
                if (!room) return;
                btn.disabled = true;
                await runAction(() => apiFetch(`/rooms/${room.id}/status`, { method: 'PATCH' }), 'Status da sala atualizado.');
                break;

            case 'room-unlink':
                if (!room || !confirm(`Desvincular a sala "${room.name}" deste ambiente do mapa?`)) return;
                btn.disabled = true;
                await runAction(() => apiFetch(`/rooms/${room.id}`, { method: 'PUT', body: { map_area_id: '' } }), 'Ambiente desvinculado.', { reloadRefs: true });
                break;
        }
    }

    async function onDrawerSubmit(e) {
        const form = e.target.closest('form[data-form]');
        if (!form) return;
        e.preventDefault();

        const data = Object.fromEntries(new FormData(form).entries());
        Object.keys(data).forEach(k => { if (typeof data[k] === 'string') data[k] = data[k].trim(); });
        const submitBtn = form.querySelector('[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        const areaId = state.selectedAreaId;
        const { area, room } = getAreaInfo(areaId);

        try {
            switch (form.dataset.form) {
                case 'link-room':
                    await runAction(() => apiFetch(`/rooms/${data.room_id}`, { method: 'PUT', body: { map_area_id: areaId } }),
                        'Ambiente vinculado à sala.', { reloadRefs: true });
                    break;

                case 'create-room':
                    await runAction(() => apiFetch('/rooms', {
                        method: 'POST',
                        body: {
                            room_code: data.room_code.toUpperCase(),
                            name: data.name,
                            block: data.block || area.groupLabel,
                            description: data.description || null,
                            map_area_id: areaId
                        }
                    }), 'Sala cadastrada e vinculada.', { reloadRefs: true });
                    break;

                case 'device-create': {
                    const res = await runAction(() => apiFetch('/devices', {
                        method: 'POST',
                        body: { device_id: data.device_id.toUpperCase(), name: data.name, room_id: room.id }
                    }), 'Dispositivo cadastrado.');
                    if (res?.data?.raw_api_key) {
                        state.lastApiKey = res.data.raw_api_key;
                        renderDrawer();
                    }
                    break;
                }

                case 'device-move':
                    await runAction(() => apiFetch(`/devices/${data.device_pk}`, { method: 'PUT', body: { room_id: room.id } }),
                        'Dispositivo transferido para este ambiente.');
                    break;

                case 'perm-grant':
                    await runAction(() => apiFetch('/permissions', { method: 'POST', body: { user_id: Number(data.user_id), room_id: room.id } }),
                        'Acesso concedido.', { reloadRefs: true });
                    break;

                case 'user-create': {
                    const created = await apiFetch('/users', {
                        method: 'POST',
                        body: { role_id: 2, name: data.name, email: data.email, password: data.password, job_title: data.job_title || 'PROFESSOR' }
                    });
                    const newUserId = created?.data?.user?.id;
                    if (!newUserId) throw new Error('Usuário criado, mas o identificador não foi retornado.');
                    await runAction(() => apiFetch('/permissions', { method: 'POST', body: { user_id: newUserId, room_id: room.id } }),
                        `Usuário ${data.name} cadastrado e autorizado.`, { reloadRefs: true });
                    break;
                }

                case 'card-create':
                    await runAction(() => apiFetch('/cards', {
                        method: 'POST',
                        body: { user_id: Number(data.user_id), rfid_uid: data.rfid_uid.toUpperCase(), label: data.label || null }
                    }), 'Cartão associado.', { reloadRefs: true });
                    break;
            }
        } catch (err) {
            showToast(err.message || 'Falha na operação.', 'danger');
        } finally {
            if (submitBtn && document.body.contains(submitBtn)) submitBtn.disabled = false;
        }
    }

    // ─── API pública ──────────────────────────────────────────────────────────
    return {
        init,
        refresh,
        scheduleRefresh,
        openArea,
        /** Recebe eventos em tempo real (SSE) do painel */
        handleRealtimeEvent(type) {
            if (!state.loaded) return;
            // room_usage: cartão inserido/retirado => atualização imediata
            scheduleRefresh(type === 'room_usage' ? 150 : 600);
        }
    };
})();

window.FloorPlan = FloorPlan;
