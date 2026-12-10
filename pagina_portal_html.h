// Substitui o bloco "const char pagina_portal_html[] PROGMEM = R"rawliteral( ... )rawliteral";"
// do sketch. Todos os IDs e rotas (/api/config, /api/wifi/scan, etc.) foram mantidos,
// então o restante do firmware não precisa de nenhuma alteração.

const char pagina_portal_html[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SENTRY — Configuração</title>
  <style>
    :root {
      --bg: #f3f4f6;
      --panel: #ffffff;
      --line: #e3e5e8;
      --text: #1f2328;
      --muted: #6b7280;
      --accent: #2563eb;
      --accent-dark: #1d4ed8;
      --ok: #15803d;
      --ok-bg: #e8f5ec;
      --warn: #b45309;
      --warn-bg: #fdf3e1;
      --err: #b91c1c;
      --err-bg: #fdecec;
      --info: #1d4ed8;
      --info-bg: #e8effd;
      --field: #ffffff;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #14171a;
        --panel: #1c2024;
        --line: #2c3238;
        --text: #e6e8ea;
        --muted: #8b949e;
        --accent: #4c8dff;
        --accent-dark: #3b7bf0;
        --ok: #4ade80;
        --ok-bg: #12301d;
        --warn: #fbbf24;
        --warn-bg: #332708;
        --err: #f87171;
        --err-bg: #3a1717;
        --info: #7aa7ff;
        --info-bg: #14233f;
        --field: #14171a;
      }
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      font-size: 15px;
      line-height: 1.45;
      padding: 0 0 32px;
    }

    .bar {
      background: var(--panel);
      border-bottom: 1px solid var(--line);
      padding: 14px 16px;
    }
    .bar-in {
      max-width: 520px; margin: 0 auto;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .brand { font-weight: 700; font-size: 1.05rem; letter-spacing: 0.02em; }
    .brand small { display: block; font-weight: 400; font-size: 0.78rem; color: var(--muted); letter-spacing: 0; }

    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      font-size: 0.78rem; font-weight: 600;
      padding: 4px 10px; border-radius: 999px;
      background: var(--line); color: var(--muted);
      white-space: nowrap;
    }
    .pill::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
    .pill.ok { background: var(--ok-bg); color: var(--ok); }
    .pill.ap { background: var(--warn-bg); color: var(--warn); }

    .wrap { max-width: 520px; margin: 0 auto; padding: 16px 16px 0; }

    .panel {
      background: var(--panel);
      border: 1px solid var(--line);
      border-radius: 8px;
      margin-bottom: 16px;
      overflow: hidden;
    }
    .panel-head {
      padding: 12px 16px;
      border-bottom: 1px solid var(--line);
      font-weight: 600;
      font-size: 0.95rem;
    }
    .panel-head p { font-weight: 400; font-size: 0.8rem; color: var(--muted); margin-top: 2px; }
    .panel-body { padding: 16px; }

    /* Resumo do dispositivo */
    .kv { display: grid; grid-template-columns: 1fr 1fr; }
    .kv > div { padding: 12px 16px; border-bottom: 1px solid var(--line); min-width: 0; }
    .kv > div:nth-child(odd) { border-right: 1px solid var(--line); }
    .kv > div.full { grid-column: 1 / -1; border-right: none; }
    .kv > div:last-child, .kv > div:nth-last-child(2):nth-child(odd):not(.full) { border-bottom: none; }
    .kv dt { font-size: 0.76rem; color: var(--muted); }
    .kv dd { font-size: 0.9rem; font-weight: 600; word-break: break-all; margin-top: 1px; }

    /* Campos */
    .field { margin-bottom: 16px; }
    .field:last-child { margin-bottom: 0; }
    label.lbl { display: block; font-size: 0.85rem; font-weight: 600; margin-bottom: 6px; }
    .hint { font-size: 0.78rem; color: var(--muted); margin-top: 6px; }
    .hint code { font-size: 0.78rem; }

    input[type="text"], input[type="password"], input[type="number"] {
      width: 100%; height: 40px; padding: 0 12px;
      background: var(--field); color: var(--text);
      border: 1px solid var(--line); border-radius: 6px;
      font: inherit; outline: none;
    }
    input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.18); }

    .row { display: flex; gap: 8px; }
    .row input { flex: 1; min-width: 0; }

    .btn {
      height: 40px; padding: 0 14px;
      background: var(--panel); color: var(--text);
      border: 1px solid var(--line); border-radius: 6px;
      font: inherit; font-size: 0.85rem; font-weight: 600;
      cursor: pointer; text-decoration: none;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .btn:hover { background: var(--bg); }
    .btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .btn:disabled { opacity: 0.55; cursor: wait; }
    .btn.full { width: 100%; }

    .btn-primary { background: var(--accent); border-color: var(--accent); color: #fff; }
    .btn-primary:hover { background: var(--accent-dark); }
    .btn-danger { color: var(--err); }
    .btn-danger:hover { background: var(--err-bg); }

    /* Redes encontradas */
    .wifi-list { display: none; border: 1px solid var(--line); border-radius: 6px; margin: 12px 0 16px; max-height: 210px; overflow-y: auto; }
    .wifi-item {
      display: flex; justify-content: space-between; align-items: center; gap: 10px;
      padding: 10px 12px; cursor: pointer; font-size: 0.88rem;
      border-bottom: 1px solid var(--line);
    }
    .wifi-item:last-child { border-bottom: none; }
    .wifi-item:hover { background: var(--bg); }
    .wifi-item strong { font-weight: 600; word-break: break-all; }
    .wifi-meta { font-size: 0.78rem; color: var(--muted); white-space: nowrap; }

    .check-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 0.85rem; }
    .check-row input { width: 16px; height: 16px; accent-color: var(--accent); }

    /* Tempo de corte */
    .presets { display: flex; margin-top: 10px; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
    .preset-btn {
      flex: 1; height: 36px; padding: 0 4px;
      background: var(--panel); color: var(--text);
      border: none; border-right: 1px solid var(--line);
      font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    }
    .preset-btn:last-child { border-right: none; }
    .preset-btn:hover { background: var(--bg); }
    .preset-btn.active { background: var(--accent); color: #fff; }

    /* Avisos */
    .alert { display: none; padding: 11px 14px; border-radius: 6px; font-size: 0.85rem; margin-bottom: 16px; border: 1px solid transparent; }
    .alert.ok   { display: block; background: var(--ok-bg);   color: var(--ok);   border-color: var(--ok); }
    .alert.err  { display: block; background: var(--err-bg);  color: var(--err);  border-color: var(--err); }
    .alert.info { display: block; background: var(--info-bg); color: var(--info); border-color: var(--info); }

    .actions { display: flex; flex-direction: column; gap: 10px; }
    .actions-sec { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

    .foot { text-align: center; font-size: 0.76rem; color: var(--muted); margin-top: 20px; }
  </style>
</head>
<body>
  <header class="bar">
    <div class="bar-in">
      <div class="brand">SENTRY<small id="sub-title">Configuração do dispositivo</small></div>
      <span class="pill" id="mode-pill">Carregando</span>
    </div>
  </header>

  <main class="wrap">
    <div class="panel">
      <div class="panel-head">Estado do dispositivo</div>
      <dl class="kv">
        <div><dt>Dispositivo</dt><dd id="st-device">—</dd></div>
        <div><dt>Wi-Fi</dt><dd id="st-wifi">—</dd></div>
        <div><dt>Endereço IP</dt><dd id="st-ip">—</dd></div>
        <div><dt>Tempo de corte</dt><dd id="st-corte">—</dd></div>
        <div class="full"><dt>Servidor</dt><dd id="st-server">—</dd></div>
      </dl>
    </div>

    <div id="feedback" class="alert"></div>

    <form id="portal-form" onsubmit="salvarConfig(event)">
      <div class="panel">
        <div class="panel-head">Rede Wi-Fi<p>Somente redes de 2,4 GHz.</p></div>
        <div class="panel-body">
          <button type="button" class="btn full" id="btn-scan" onclick="escanearWifi()">Buscar redes</button>
          <div class="wifi-list" id="wifi-list"></div>

          <div class="field" style="margin-top:16px;">
            <label class="lbl" for="ssid">Nome da rede (SSID)</label>
            <input type="text" id="ssid" name="ssid" placeholder="Selecione acima ou digite" autocomplete="off" required>
          </div>

          <div class="field">
            <label class="lbl" for="password">Senha</label>
            <div class="row">
              <input type="password" id="password" name="password" placeholder="Deixe vazio se a rede for aberta" autocomplete="off">
              <button type="button" class="btn" onclick="toggleSenha(this)">Mostrar</button>
            </div>
            <label class="check-row" id="keep-pass-row" style="display:none;">
              <input type="checkbox" id="keep-password" checked>
              <span>Manter a senha salva para esta rede</span>
            </label>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">Corte de energia<p>Tempo que a energia continua ligada depois que o cartão é retirado.</p></div>
        <div class="panel-body">
          <div class="field">
            <label class="lbl" for="tempo_corte_s">Tempo de espera (segundos)</label>
            <input type="number" id="tempo_corte_s" name="tempo_corte_s" min="0" max="3600" step="1" value="5" required oninput="atualizarPresets()">
            <div class="presets">
              <button type="button" class="preset-btn" data-sec="0" onclick="setTempo(0)">Imediato</button>
              <button type="button" class="preset-btn" data-sec="5" onclick="setTempo(5)">5 s</button>
              <button type="button" class="preset-btn" data-sec="15" onclick="setTempo(15)">15 s</button>
              <button type="button" class="preset-btn" data-sec="30" onclick="setTempo(30)">30 s</button>
              <button type="button" class="preset-btn" data-sec="60" onclick="setTempo(60)">1 min</button>
              <button type="button" class="preset-btn" data-sec="300" onclick="setTempo(300)">5 min</button>
            </div>
            <p class="hint">Se o mesmo cartão voltar antes do fim da contagem, o corte é cancelado. Use 0 para cortar na hora.</p>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head">Servidor SENTRY</div>
        <div class="panel-body">
          <div class="field">
            <label class="lbl" for="server_url">Endereço do servidor</label>
            <div class="row">
              <input type="text" id="server_url" name="server_url" placeholder="http://192.168.1.100:3000" autocomplete="off" required>
              <button type="button" class="btn" id="btn-test-server" onclick="testarServidor()">Testar</button>
            </div>
            <p class="hint">IP e porta do computador onde o servidor está rodando. O <code>http://</code> é adicionado automaticamente.</p>
            <p class="hint" id="server-test-msg" style="display:none; font-weight:600;"></p>
          </div>
        </div>
      </div>

      <div class="actions">
        <button type="submit" class="btn btn-primary full" id="btn-save">Salvar configurações</button>
        <div class="actions-sec">
          <a href="/painel" class="btn">Abrir painel</a>
          <button type="button" class="btn btn-danger" id="btn-forget" onclick="esquecerWifi()">Esquecer Wi-Fi</button>
        </div>
      </div>
    </form>

    <div class="foot">SENTRY • 192.168.4.1</div>
  </main>

  <script>
    let ssidOriginal = '';
    let temSenhaSalva = false;
    let confirmarEsquecer = false;

    function mostrarMsg(tipo, texto) {
      const el = document.getElementById('feedback');
      el.className = 'alert ' + tipo;
      el.textContent = texto;
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function toggleSenha(btn) {
      const inp = document.getElementById('password');
      if (inp.type === 'password') { inp.type = 'text'; btn.textContent = 'Ocultar'; }
      else { inp.type = 'password'; btn.textContent = 'Mostrar'; }
    }

    function setTempo(seg) {
      document.getElementById('tempo_corte_s').value = seg;
      atualizarPresets();
    }

    function atualizarPresets() {
      const val = parseInt(document.getElementById('tempo_corte_s').value, 10);
      document.querySelectorAll('.preset-btn').forEach(b => {
        b.classList.toggle('active', parseInt(b.dataset.sec, 10) === val);
      });
    }

    function atualizarEstadoKeepPass() {
      const ssidAtual = document.getElementById('ssid').value.trim();
      const row = document.getElementById('keep-pass-row');
      const chk = document.getElementById('keep-password');
      if (temSenhaSalva && ssidAtual === ssidOriginal && ssidAtual !== '') {
        row.style.display = 'flex';
      } else {
        row.style.display = 'none';
        chk.checked = false;
      }
    }

    document.getElementById('ssid').addEventListener('input', atualizarEstadoKeepPass);
    document.getElementById('password').addEventListener('input', () => {
      if (document.getElementById('password').value.length > 0) {
        document.getElementById('keep-password').checked = false;
      }
    });

    function carregarConfig() {
      fetch('/api/config')
        .then(r => r.json())
        .then(d => {
          ssidOriginal = d.ssid || '';
          temSenhaSalva = !!d.has_password;

          document.getElementById('st-device').textContent = d.device_id + ' (' + d.local + ')';
          document.getElementById('st-wifi').textContent = d.wifi_connected ? d.ssid : (d.ssid ? 'Desconectado (' + d.ssid + ')' : 'Não configurado');
          document.getElementById('st-ip').textContent = d.wifi_connected ? d.sta_ip : d.ap_ip;
          document.getElementById('st-corte').textContent = d.tempo_corte_s === 0 ? 'Imediato' : (d.tempo_corte_s + ' s');
          document.getElementById('st-server').textContent = d.server_url || 'Não configurado';

          const pill = document.getElementById('mode-pill');
          if (d.portal_ativo && !d.wifi_connected) {
            pill.className = 'pill ap';
            pill.textContent = 'Modo configuração';
          } else if (d.wifi_connected) {
            pill.className = 'pill ok';
            pill.textContent = 'Conectado';
          } else {
            pill.className = 'pill';
            pill.textContent = 'Offline';
          }

          document.getElementById('ssid').value = d.ssid || '';
          document.getElementById('server_url').value = d.server_url || '';
          document.getElementById('tempo_corte_s').value = d.tempo_corte_s;
          atualizarPresets();
          atualizarEstadoKeepPass();
        })
        .catch(() => mostrarMsg('err', 'Não foi possível carregar as configurações do dispositivo.'));
    }

    function escanearWifi() {
      const btn = document.getElementById('btn-scan');
      const lista = document.getElementById('wifi-list');
      btn.disabled = true;
      btn.textContent = 'Buscando redes...';

      fetch('/api/wifi/scan')
        .then(r => r.json())
        .then(redes => {
          lista.innerHTML = '';
          lista.style.display = 'block';
          if (!redes || redes.length === 0) {
            lista.innerHTML = '<div class="wifi-item">Nenhuma rede de 2,4 GHz encontrada.</div>';
            return;
          }
          redes.forEach(net => {
            const div = document.createElement('div');
            div.className = 'wifi-item';
            const sinal = net.rssi >= -60 ? 'Forte' : (net.rssi >= -75 ? 'Médio' : 'Fraco');
            const nameEl = document.createElement('strong');
            nameEl.textContent = net.ssid;
            const metaEl = document.createElement('span');
            metaEl.className = 'wifi-meta';
            metaEl.textContent = (net.secure ? 'Protegida' : 'Aberta') + ' · ' + sinal + ' (' + net.rssi + ' dBm)';
            div.appendChild(nameEl);
            div.appendChild(metaEl);
            div.onclick = () => {
              document.getElementById('ssid').value = net.ssid;
              atualizarEstadoKeepPass();
              document.getElementById('password').focus();
            };
            lista.appendChild(div);
          });
        })
        .catch(() => mostrarMsg('err', 'Erro ao buscar redes Wi-Fi.'))
        .finally(() => {
          btn.disabled = false;
          btn.textContent = 'Buscar redes';
        });
    }

    function normalizarServerUrl(raw) {
      let u = (raw || '').trim();
      if (!u) return '';
      if (!/^https?:\/\//i.test(u)) {
        u = 'http://' + u;
      }
      return u.replace(/\/+$/, '');
    }

    function testarServidor() {
      const btn = document.getElementById('btn-test-server');
      const msgEl = document.getElementById('server-test-msg');
      const urlVal = normalizarServerUrl(document.getElementById('server_url').value);
      if (!urlVal) {
        msgEl.style.display = 'block';
        msgEl.style.color = 'var(--err)';
        msgEl.textContent = 'Informe o endereço do servidor antes de testar.';
        return;
      }
      document.getElementById('server_url').value = urlVal;
      btn.disabled = true;
      btn.textContent = '...';
      msgEl.style.display = 'block';
      msgEl.style.color = 'var(--info)';
      msgEl.textContent = 'Testando ' + urlVal + '/api/health';

      fetch('/api/server/test?url=' + encodeURIComponent(urlVal))
        .then(r => r.json())
        .then(res => {
          msgEl.style.color = res.ok ? 'var(--ok)' : 'var(--err)';
          msgEl.textContent = res.message || (res.ok ? 'Servidor acessível.' : 'Servidor inacessível.');
        })
        .catch(() => {
          msgEl.style.color = 'var(--err)';
          msgEl.textContent = 'Não foi possível pedir o teste ao dispositivo.';
        })
        .finally(() => {
          btn.disabled = false;
          btn.textContent = 'Testar';
        });
    }

    function salvarConfig(e) {
      e.preventDefault();
      const btn = document.getElementById('btn-save');
      btn.disabled = true;
      btn.textContent = 'Salvando...';

      const serverUrlNorm = normalizarServerUrl(document.getElementById('server_url').value);
      document.getElementById('server_url').value = serverUrlNorm;

      const payload = {
        ssid: document.getElementById('ssid').value.trim(),
        password: document.getElementById('password').value,
        keep_password: document.getElementById('keep-password').checked,
        tempo_corte_s: parseInt(document.getElementById('tempo_corte_s').value, 10) || 0,
        server_url: serverUrlNorm
      };

      fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
        .then(r => r.json())
        .then(res => {
          if (res.success) {
            mostrarMsg(res.restarting ? 'info' : 'ok', res.message || 'Configurações salvas.');
            if (!res.restarting) {
              carregarConfig();
            }
          } else {
            mostrarMsg('err', res.error || 'Erro ao salvar configurações.');
          }
        })
        .catch(() => mostrarMsg('err', 'Falha de comunicação ao salvar.'))
        .finally(() => {
          btn.disabled = false;
          btn.textContent = 'Salvar configurações';
        });
    }

    function esquecerWifi() {
      const btn = document.getElementById('btn-forget');
      if (!confirmarEsquecer) {
        confirmarEsquecer = true;
        btn.textContent = 'Toque para confirmar';
        setTimeout(() => { confirmarEsquecer = false; btn.textContent = 'Esquecer Wi-Fi'; }, 4000);
        return;
      }
      fetch('/api/wifi/forget', { method: 'POST' })
        .then(r => r.json())
        .then(res => {
          mostrarMsg('info', res.message || 'Credenciais apagadas. Reiniciando em modo configuração.');
        })
        .catch(() => mostrarMsg('err', 'Erro ao apagar as credenciais do Wi-Fi.'));
    }

    carregarConfig();
  </script>
</body>
</html>
)rawliteral";
