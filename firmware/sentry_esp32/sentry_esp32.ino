/**
 * ============================================================
 *  SENTRY — Sistema de Controle de Acesso IoT
 *  Firmware ESP32 — Arduino IDE
 * ============================================================
 *
 *  TCC SENAI — Desenvolvimento de Sistemas & Eletroeletrônica
 *
 *  Recursos integrados com o Banco de Dados (Firebase Cloud Firestore):
 *    1. Autorização Centralizada de Acesso RFID via API REST
 *    2. Confirmação Física de Abertura (/api/v1/device/confirm-open)
 *    3. Telemetria e Heartbeat periódico para monitoramento ONLINE (/heartbeat)
 *    4. Sincronização do histórico de acessos reais do banco no painel local
 *    5. Leitura de cartões RFID físicos via MFRC522 (RC522)
 *    6. Simulador de leitura via Monitor Serial e via Painel Web local
 *    7. Portal Captive estilo roteador (AP + DNS + Preferences/NVS) para
 *       cadastro da rede Wi-Fi e configuração do tempo de corte após retirada
 *       do cartão
 *
 *  Bibliotecas necessárias (Instalar pelo Gerenciador da Arduino IDE):
 *    - "MFRC522" por GithubCommunity (para o leitor RFID RC522)
 *    - "ArduinoJson" por Benoit Blanchon (versão 6 ou 7)
 *    - "WiFi", "HTTPClient", "WebServer", "DNSServer", "Preferences", "SPI"
 *      (já inclusas no ESP32 Core)
 *
 *  Placa: "ESP32 Dev Module"
 *  Velocidade do Serial Monitor: 115200 baud
 * ============================================================
 */

#include <ArduinoJson.h>
#include <DNSServer.h>
#include <HTTPClient.h>
#include <MFRC522.h>
#include <Preferences.h>
#include <SPI.h>
#include <WebServer.h>
#include <WiFi.h>

// Tenta carregar o arquivo externo config.h (se estiver na mesma pasta).
// Caso o código tenha sido copiado para um sketch avulso, usa as configurações
// abaixo:
#if __has_include("config.h")
#include "config.h"
#else
  // ─── CONFIGURAÇÕES EMBARCADAS DE CONTINGÊNCIA ──────────────────────────────
#define WIFI_SSID "EDU914LAB2PC33 3151"
#define WIFI_PASSWORD "c20@7K46"
#define SERVER_URL "http://192.168.137.1:3000"
#define DEVICE_ID "ESP32-ELETRO-A"
#define DEVICE_LOCAL "Lab Eletro A"
#define DEVICE_API_KEY "sentry_esp32_secret_token_lab_a_2026"
#define FIRMWARE_VERSION "1.0.0"

  // Pinos do Hardware
#define PINO_RELE 33
#define PINO_LED_OK 25
#define PINO_LED_ERRO 32
#define PINO_BUZZER 26
#define RELE_NIVEL_LIGADO HIGH
#define RELE_NIVEL_DESLIGADO LOW

#define PINO_RFID_SCK  14
#define PINO_RFID_MISO 13
#define PINO_RFID_MOSI 12
#define PINO_RFID_SS   27
#define PINO_RFID_RST  5

#define PINO_BOTAO_PORTAL 0

  // Portal Captive (Ponto de Acesso)
#define AP_SSID_PREFIX "SENTRY-"
#define AP_PASSWORD ""
#define WIFI_CONNECT_TIMEOUT_MS 15000
#define PORTAL_AUTO_RECONECTAR_MS 60000
#define TEMPO_BOTAO_PORTAL_MS 3000

  // Temporizadores
#define INTERVALO_CHECAGEM_PRESENCA_MS 250
#define MAX_FALHAS_PRESENCA 4
#define TEMPO_CORTE_PADRAO_SEG 5
#define TEMPO_CORTE_MAX_SEG 3600
#define DEBOUNCE_NEGADO_MS 2500
#define HEARTBEAT_INTERVALO_MS 60000
#define HTTP_TIMEOUT_MS 5000
#endif

// ─── INSTÂNCIAS DE HARDWARE E SERVIDOR
// ─────────────────────────────────────────
WebServer server(80);
DNSServer dnsServer;
Preferences preferences;
MFRC522 mfrc522(PINO_RFID_SS, PINO_RFID_RST);

// ─── CONFIGURAÇÕES PERSISTENTES (NVS / PREFERENCES)
// ─────────────────────────────────────────
String cfgSsid = "";
String cfgPass = "";
String cfgServerUrl = SERVER_URL;
int cfgTempoCorteSeg = TEMPO_CORTE_PADRAO_SEG;

// ─── CONTROLE DO PORTAL CAPTIVE E WI-FI
// ─────────────────────────────────────────
bool portalAtivo = false;
bool portalForcadoManualmente = false;
bool sessaoRebootEnviada = false;
String apSsidAtivo = "";
unsigned long ultimaTentativaReconexaoMs = 0;
bool rebootPendente = false;
unsigned long rebootAgendadoMs = 0;
unsigned long botaoPortalPressionadoMs = 0;
bool botaoPortalTratado = false;

// ─── CONTROLE DE ESTADO E TEMPORIZADORES
// ───────────────────────────────────────
unsigned long ultimoHeartbeatMs = 0;
unsigned long ultimoNegadoMs = 0;
unsigned long ultimaChecagemPresencaMs = 0;

bool energiaLigada = false;
bool cartaoFisicoInserido = false;
bool cortePendente = false;
unsigned long inicioContagemCorteMs = 0;
unsigned long ultimoPiscaLedMs = 0;
bool estadoLedPisca = false;

String uidAtivo = "";
String ultimoUidNegado = "";
int falhasConsecutivasLeitura = 0;

// Buffer em memória para registros recentes locais (fallback caso offline)
struct RegistroLocal {
  int id;
  String cartao;
  String usuario;
  String horario;
  String resultado;
};

#define MAX_LOGS_LOCAIS 10
RegistroLocal logsLocais[MAX_LOGS_LOCAIS];
int totalLogsLocais = 0;

// ─── INTERFACE WEB EMBARCADA (HTML/CSS/JS)
// ────────────────────────────────────
const char pagina_html[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SENTRY — Dispositivo IoT ESP32</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; }
    body { background-color: #f0f4f8; color: #1e293b; padding: 20px; }
    .container { max-width: 980px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 28px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 24px; flex-wrap: wrap; gap: 10px; }
    .header h1 { font-size: 1.35rem; color: #1e293b; display: flex; align-items: center; gap: 8px; }
    .header h1 span { color: #4f46e5; }
    .badges { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .badge { font-size: 0.75rem; padding: 5px 12px; border-radius: 20px; font-weight: 700; }
    .badge-primary { background: #ede9fe; color: #4338ca; }
    .badge-online { background: #d1fae5; color: #065f46; }
    .badge-offline { background: #fee2e2; color: #991b1b; }
    .badge-warn { background: #fef3c7; color: #92400e; }
    .btn-link { text-decoration: none; background: #0f172a; color: #fff; padding: 7px 14px; border-radius: 8px; font-size: 0.8rem; font-weight: 600; border: none; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    .btn-link:hover { background: #334155; }
    
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 24px; }
    .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 18px; }
    .card .label { font-size: 0.72rem; color: #64748b; text-transform: uppercase; font-weight: 600; letter-spacing: 0.5px; }
    .card .value { font-size: 1.15rem; font-weight: 700; color: #1e293b; margin-top: 4px; word-break: break-all; }
    .card .value.ok { color: #059669; }
    .card .value.negado { color: #dc2626; }
    .card .value.warn { color: #d97706; }

    /* Seção de Teste / Simulação */
    .sim-box { background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 10px; padding: 16px; margin-bottom: 24px; }
    .sim-box h3 { font-size: 0.9rem; color: #334155; margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
    .sim-form { display: flex; gap: 10px; flex-wrap: wrap; }
    .sim-form input { flex: 1; min-width: 200px; padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 0.88rem; text-transform: uppercase; }
    .sim-form button { background: #4f46e5; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-size: 0.88rem; font-weight: 600; cursor: pointer; transition: 0.2s; }
    .sim-form button:hover { background: #4338ca; }
    .sim-feedback { margin-top: 8px; font-size: 0.82rem; font-weight: 600; }

    h2 { font-size: 1rem; color: #475569; margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #e2e8f0; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; }
    th, td { text-align: left; padding: 10px 12px; border-bottom: 1px solid #f1f5f9; font-size: 0.85rem; }
    th { background: #f8fafc; color: #64748b; text-transform: uppercase; font-size: 0.75rem; letter-spacing: 0.4px; }
    tr:hover { background: #f8fafc; }
    .resultado { padding: 3px 10px; border-radius: 12px; font-size: 0.72rem; font-weight: 700; display: inline-block; }
    .resultado.permitido { background: #d1fae5; color: #065f46; }
    .resultado.negado    { background: #fee2e2; color: #991b1b; }

    .footer { margin-top: 24px; text-align: center; font-size: 0.78rem; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🛡️ <span>SENTRY</span> — Dispositivo IoT (ESP32)</h1>
      <div class="badges">
        <span class="badge badge-primary" id="device-id">Carregando...</span>
        <span class="badge badge-online" id="db-status">BANCO CONECTADO</span>
        <a href="/portal" class="btn-link">⚙️ Configurar Wi-Fi &amp; Corte</a>
      </div>
    </div>

    <div class="cards">
      <div class="card">
        <div class="label">Sala Monitorada</div>
        <div class="value" id="device-local">—</div>
      </div>
      <div class="card">
        <div class="label">Rede Wi-Fi / IP</div>
        <div class="value" style="font-size:0.95rem;" id="device-ip">—</div>
      </div>
      <div class="card">
        <div class="label">Servidor SENTRY (DB)</div>
        <div class="value" style="font-size:0.9rem; font-weight:600;" id="server-url">—</div>
      </div>
      <div class="card">
        <div class="label">Corte após Retirada</div>
        <div class="value warn" id="tempo-corte-card">—</div>
      </div>
      <div class="card">
        <div class="label">Acessos Permitidos</div>
        <div class="value ok" id="total-permitidos">0</div>
      </div>
      <div class="card">
        <div class="label">Acessos Negados</div>
        <div class="value negado" id="total-negados">0</div>
      </div>
    </div>

    <!-- Simulador Rápido de Cartão RFID -->
    <div class="sim-box">
      <h3>💳 Testar Leitura de Cartão RFID no Banco de Dados</h3>
      <div class="sim-form">
        <input type="text" id="sim-uid" placeholder="Ex: 00A1B2C3D4 (José) ou 11E2F3A4B5 (Ronaldo)" value="00A1B2C3D4">
        <button onclick="simularLeitura()">Verificar Permissão no Banco</button>
      </div>
      <div class="sim-feedback" id="sim-msg"></div>
    </div>

    <h2>Histórico de Acessos Recentes (Sincronizado do Banco)</h2>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>UID Cartão</th>
          <th>Usuário Vinculado</th>
          <th>Horário (Evento)</th>
          <th>Decisão</th>
        </tr>
      </thead>
      <tbody id="tabela-acessos">
        <tr><td colspan="5" style="text-align:center;">Carregando histórico do banco de dados...</td></tr>
      </tbody>
    </table>

    <div class="footer">
      SENTRY IoT Firmware 1.0 — Integração com Google Cloud Firestore &amp; ESP32 © 2026
    </div>
  </div>

  <script>
    function carregarStatus() {
      fetch('/api/status')
        .then(res => res.json())
        .then(data => {
          document.getElementById('device-id').textContent    = data.device_id;
          document.getElementById('device-local').textContent = data.local;
          document.getElementById('device-ip').textContent    = (data.wifi_ssid || 'Sem Wi-Fi') + ' (' + data.ip + ')';
          document.getElementById('server-url').textContent   = data.server_url;

          const tcEl = document.getElementById('tempo-corte-card');
          if (data.corte_pendente) {
            tcEl.textContent = 'Cortando em ' + data.tempo_restante_corte_s + 's';
            tcEl.className = 'value negado';
          } else if (data.tempo_corte_s === 0) {
            tcEl.textContent = 'Imediato (0s)';
            tcEl.className = 'value warn';
          } else {
            tcEl.textContent = data.tempo_corte_s + 's após retirar';
            tcEl.className = 'value warn';
          }

          if (data.db_connected) {
            document.getElementById('db-status').className = 'badge badge-online';
            document.getElementById('db-status').textContent = 'BANCO CONECTADO';
          } else {
            document.getElementById('db-status').className = 'badge badge-offline';
            document.getElementById('db-status').textContent = data.portal_ativo ? 'MODO PORTAL AP' : 'SERVIDOR OFFLINE';
          }
        })
        .catch(() => {
          document.getElementById('db-status').className = 'badge badge-offline';
          document.getElementById('db-status').textContent = 'FALHA DE COMUNICAÇÃO';
        });
    }

    function carregarAcessos() {
      fetch('/api/acessos')
        .then(res => res.json())
        .then(data => {
          const tbody = document.getElementById('tabela-acessos');
          tbody.innerHTML = '';
          if (!data || data.length === 0) {
            tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Nenhum registro encontrado no banco de dados.</td></tr>';
            return;
          }

          let permitidos = 0;
          let negados = 0;

          data.forEach(reg => {
            const classe = (reg.resultado || '').toLowerCase() === 'permitido' ? 'permitido' : 'negado';
            if (classe === 'permitido') permitidos++;
            else negados++;

            const tr = document.createElement('tr');
            tr.innerHTML = `
              <td>#${reg.id}</td>
              <td><code>${reg.cartao}</code></td>
              <td><strong>${reg.usuario}</strong></td>
              <td>${reg.horario}</td>
              <td><span class="resultado ${classe}">${reg.resultado}</span></td>
            `;
            tbody.appendChild(tr);
          });

          document.getElementById('total-permitidos').textContent = permitidos;
          document.getElementById('total-negados').textContent    = negados;
        })
        .catch(() => {
          document.getElementById('tabela-acessos').innerHTML =
            '<tr><td colspan="5" style="text-align:center;color:#dc2626;">Erro ao sincronizar com o banco de dados.</td></tr>';
        });
    }

    function simularLeitura() {
      const uid = document.getElementById('sim-uid').value.trim();
      const msg = document.getElementById('sim-msg');
      if (!uid) return;

      msg.style.color = '#4f46e5';
      msg.textContent = 'Enviando UID para autorização no banco...';

      fetch('/api/simular-leitura?uid=' + encodeURIComponent(uid))
        .then(res => res.json())
        .then(res => {
          if (res.decision === 'APPROVED') {
            msg.style.color = '#059669';
            msg.textContent = '✅ Acesso APROVADO pelo Banco! Relé LIGADO (LED na porta D25 aceso). Motivo: ' + res.reason_code;
          } else {
            msg.style.color = '#dc2626';
            msg.textContent = '❌ Acesso NEGADO pelo Banco! Motivo: ' + res.reason_code;
          }
          setTimeout(carregarAcessos, 1500);
        })
        .catch(err => {
          msg.style.color = '#dc2626';
          msg.textContent = 'Erro ao se comunicar com o microcontrolador ESP32.';
        });
    }

    carregarStatus();
    carregarAcessos();
    setInterval(carregarStatus, 3000);
    setInterval(carregarAcessos, 10000); // Atualiza os logs a cada 10 segundos
  </script>
</body>
</html>
)rawliteral";

// ─── PORTAL CAPTIVE (ESTILO ROTEADOR) PARA WI-FI E TEMPORIZADOR DE CORTE
// ─────────────────────────────────────────────────────────────────────
const char pagina_portal_html[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SENTRY — Portal de Configuração</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    body { background: #0f172a; color: #e2e8f0; min-height: 100vh; padding: 16px; display: flex; justify-content: center; align-items: flex-start; }
    .portal { width: 100%; max-width: 540px; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; box-shadow: 0 20px 45px rgba(0,0,0,0.45); margin: 8px 0; }
    .top { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; border-bottom: 1px solid #334155; padding-bottom: 14px; margin-bottom: 18px; }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-icon { width: 38px; height: 38px; border-radius: 10px; background: linear-gradient(135deg, #4f46e5, #06b6d4); display: flex; align-items: center; justify-content: center; font-size: 1.2rem; }
    .brand h1 { font-size: 1.1rem; color: #f8fafc; }
    .brand p { font-size: 0.76rem; color: #94a3b8; }
    .pill { font-size: 0.72rem; font-weight: 700; padding: 4px 10px; border-radius: 999px; background: #312e81; color: #c7d2fe; }
    .pill.ok { background: #064e3b; color: #6ee7b7; }
    .pill.ap { background: #78350f; color: #fde68a; }

    .status-strip { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; background: #0f172a; border: 1px solid #334155; border-radius: 10px; padding: 12px; margin-bottom: 18px; font-size: 0.78rem; }
    .status-strip span { display: block; color: #64748b; font-size: 0.68rem; text-transform: uppercase; font-weight: 700; }
    .status-strip strong { color: #f1f5f9; word-break: break-all; }

    .section { background: #0f172a; border: 1px solid #334155; border-radius: 12px; padding: 16px; margin-bottom: 16px; }
    .section h2 { font-size: 0.92rem; color: #f8fafc; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
    .field { margin-bottom: 12px; }
    .field:last-child { margin-bottom: 0; }
    .field label { display: block; font-size: 0.78rem; font-weight: 600; color: #cbd5e1; margin-bottom: 6px; }
    .hint { font-size: 0.73rem; color: #94a3b8; margin-top: 5px; line-height: 1.35; }

    input[type="text"], input[type="password"], input[type="number"], input[type="url"] {
      width: 100%; padding: 10px 12px; background: #1e293b; border: 1px solid #475569; border-radius: 8px; color: #f8fafc; font-size: 0.92rem; outline: none;
    }
    input:focus { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.25); }

    .pass-wrap { display: flex; gap: 8px; }
    .pass-wrap input { flex: 1; }
    .btn-eye { background: #334155; color: #e2e8f0; border: 1px solid #475569; border-radius: 8px; padding: 0 12px; font-size: 0.78rem; cursor: pointer; font-weight: 600; }

    .btn-scan { width: 100%; padding: 10px; border-radius: 8px; border: 1px dashed #6366f1; background: rgba(99,102,241,0.12); color: #c7d2fe; font-size: 0.85rem; font-weight: 600; cursor: pointer; margin-bottom: 10px; }
    .btn-scan:hover { background: rgba(99,102,241,0.22); }
    .wifi-list { max-height: 185px; overflow-y: auto; border: 1px solid #334155; border-radius: 8px; margin-bottom: 12px; display: none; }
    .wifi-item { display: flex; justify-content: space-between; align-items: center; padding: 9px 12px; border-bottom: 1px solid #1e293b; cursor: pointer; font-size: 0.84rem; background: #162032; }
    .wifi-item:last-child { border-bottom: none; }
    .wifi-item:hover { background: #26354d; }
    .wifi-meta { font-size: 0.74rem; color: #94a3b8; display: flex; align-items: center; gap: 8px; }

    .presets { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .preset-btn { background: #1e293b; color: #cbd5e1; border: 1px solid #475569; border-radius: 6px; padding: 5px 10px; font-size: 0.75rem; font-weight: 600; cursor: pointer; }
    .preset-btn.active, .preset-btn:hover { background: #4f46e5; border-color: #6366f1; color: #fff; }

    .check-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; font-size: 0.78rem; color: #cbd5e1; }
    .check-row input { width: 16px; height: 16px; accent-color: #6366f1; }

    .actions { display: flex; flex-direction: column; gap: 10px; margin-top: 6px; }
    .btn-primary { width: 100%; padding: 12px; border: none; border-radius: 10px; background: linear-gradient(135deg, #4f46e5, #4338ca); color: #fff; font-size: 0.95rem; font-weight: 700; cursor: pointer; }
    .btn-primary:hover { filter: brightness(1.08); }
    .btn-primary:disabled { opacity: 0.6; cursor: wait; }

    .sub-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .btn-sec { padding: 9px 10px; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #cbd5e1; font-size: 0.78rem; font-weight: 600; cursor: pointer; text-align: center; text-decoration: none; }
    .btn-sec:hover { background: #334155; }
    .btn-danger { border-color: #7f1d1d; color: #fca5a5; }
    .btn-danger:hover { background: #7f1d1d; color: #fff; }

    .alert { padding: 11px 14px; border-radius: 8px; font-size: 0.82rem; font-weight: 600; margin-bottom: 14px; display: none; line-height: 1.4; }
    .alert.ok { display: block; background: #064e3b; border: 1px solid #10b981; color: #d1fae5; }
    .alert.err { display: block; background: #7f1d1d; border: 1px solid #ef4444; color: #fee2e2; }
    .alert.info { display: block; background: #1e3a8a; border: 1px solid #3b82f6; color: #dbeafe; }

    .foot { text-align: center; margin-top: 14px; font-size: 0.72rem; color: #64748b; }
  </style>
</head>
<body>
  <div class="portal">
    <div class="top">
      <div class="brand">
        <div class="brand-icon">🛡️</div>
        <div>
          <h1>Portal SENTRY ESP32</h1>
          <p id="sub-title">Configuração de Rede &amp; Energia</p>
        </div>
      </div>
      <span class="pill" id="mode-pill">Carregando...</span>
    </div>

    <div class="status-strip">
      <div><span>Dispositivo</span><strong id="st-device">—</strong></div>
      <div><span>Status Wi-Fi</span><strong id="st-wifi">—</strong></div>
      <div><span>IP Atual</span><strong id="st-ip">—</strong></div>
      <div><span>Corte Atual</span><strong id="st-corte">—</strong></div>
      <div style="grid-column: 1 / -1;"><span>URL do Servidor SENTRY</span><strong id="st-server">—</strong></div>
    </div>

    <div id="feedback" class="alert"></div>

    <form id="portal-form" onsubmit="salvarConfig(event)">
      <div class="section">
        <h2>📶 1. Rede Wi-Fi (2.4 GHz)</h2>
        <button type="button" class="btn-scan" id="btn-scan" onclick="escanearWifi()">🔍 Procurar Redes Wi-Fi Próximas</button>
        <div class="wifi-list" id="wifi-list"></div>

        <div class="field">
          <label for="ssid">Nome da Rede Wi-Fi (SSID)</label>
          <input type="text" id="ssid" name="ssid" placeholder="Digite ou selecione uma rede acima" autocomplete="off" required>
        </div>

        <div class="field">
          <label for="password">Senha do Wi-Fi</label>
          <div class="pass-wrap">
            <input type="password" id="password" name="password" placeholder="Digite a senha da rede Wi-Fi" autocomplete="off">
            <button type="button" class="btn-eye" onclick="toggleSenha(this)">Mostrar</button>
          </div>
          <label class="check-row" id="keep-pass-row" style="display:none;">
            <input type="checkbox" id="keep-password" checked>
            <span>Manter a senha já salva para esta rede</span>
          </label>
          <p class="hint">O ESP32 suporta apenas redes Wi-Fi de 2.4 GHz. Deixe a senha vazia se a rede for aberta.</p>
        </div>
      </div>

      <div class="section">
        <h2>⏱️ 2. Corte de Energia ao Retirar o Cartão</h2>
        <div class="field">
          <label for="tempo_corte_s">Tempo de tolerância antes de cortar a energia (segundos)</label>
          <input type="number" id="tempo_corte_s" name="tempo_corte_s" min="0" max="3600" step="1" value="5" required oninput="atualizarPresets()">
          <div class="presets">
            <button type="button" class="preset-btn" data-sec="0" onclick="setTempo(0)">Imediato (0s)</button>
            <button type="button" class="preset-btn" data-sec="5" onclick="setTempo(5)">5s</button>
            <button type="button" class="preset-btn" data-sec="15" onclick="setTempo(15)">15s</button>
            <button type="button" class="preset-btn" data-sec="30" onclick="setTempo(30)">30s</button>
            <button type="button" class="preset-btn" data-sec="60" onclick="setTempo(60)">1 min</button>
            <button type="button" class="preset-btn" data-sec="300" onclick="setTempo(300)">5 min</button>
          </div>
          <p class="hint">
            Define quanto tempo o relé mantém a energia ligada após o cartão RFID ser retirado do leitor.
            Se o mesmo cartão for reinserido antes do prazo acabar, o corte é cancelado. Use <strong>0</strong> para corte imediato.
          </p>
        </div>
      </div>

      <div class="section">
        <h2>🌐 3. URL do Servidor Backend SENTRY</h2>
        <div class="field">
          <label for="server_url">Endereço do Servidor SENTRY (API)</label>
          <div class="pass-wrap">
            <input type="text" id="server_url" name="server_url" placeholder="http://192.168.1.100:3000" autocomplete="off" required>
            <button type="button" class="btn-eye" id="btn-test-server" onclick="testarServidor()">Testar</button>
          </div>
          <p class="hint">Informe o IP e porta onde o servidor Node.js do SENTRY está rodando (ex: <code>http://192.168.1.100:3000</code>). Se omitir <code>http://</code>, será adicionado automaticamente.</p>
          <p class="hint" id="server-test-msg" style="display:none; font-weight:600;"></p>
        </div>
      </div>

      <div class="actions">
        <button type="submit" class="btn-primary" id="btn-save">💾 Salvar Configurações</button>
        <div class="sub-actions">
          <a href="/painel" class="btn-sec">📊 Painel do ESP32</a>
          <button type="button" class="btn-sec btn-danger" id="btn-forget" onclick="esquecerWifi()">🗑️ Esquecer Wi-Fi</button>
        </div>
      </div>
    </form>

    <div class="foot">
      SENTRY Portal Captive • Gateway 192.168.4.1 • TCC SENAI
    </div>
  </div>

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
          document.getElementById('st-wifi').textContent = d.wifi_connected ? ('Conectado: ' + d.ssid) : (d.ssid ? 'Desconectado (' + d.ssid + ')' : 'Não configurado');
          document.getElementById('st-ip').textContent = d.wifi_connected ? d.sta_ip : d.ap_ip;
          document.getElementById('st-corte').textContent = d.tempo_corte_s === 0 ? 'Imediato (0s)' : (d.tempo_corte_s + 's');
          document.getElementById('st-server').textContent = d.server_url || 'Não configurado';

          const pill = document.getElementById('mode-pill');
          if (d.portal_ativo && !d.wifi_connected) {
            pill.className = 'pill ap';
            pill.textContent = 'Modo Hotspot AP';
          } else if (d.wifi_connected) {
            pill.className = 'pill ok';
            pill.textContent = 'Wi-Fi Conectado';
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
        .catch(() => mostrarMsg('err', 'Não foi possível carregar as configurações do ESP32.'));
    }

    function escanearWifi() {
      const btn = document.getElementById('btn-scan');
      const lista = document.getElementById('wifi-list');
      btn.disabled = true;
      btn.textContent = '⏳ Buscando redes Wi-Fi próximas...';

      fetch('/api/wifi/scan')
        .then(r => r.json())
        .then(redes => {
          lista.innerHTML = '';
          lista.style.display = 'block';
          if (!redes || redes.length === 0) {
            lista.innerHTML = '<div class="wifi-item">Nenhuma rede 2.4 GHz encontrada.</div>';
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
            metaEl.textContent = (net.secure ? '🔒 ' : '🔓 ') + sinal + ' (' + net.rssi + ' dBm)';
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
        .catch(() => mostrarMsg('err', 'Erro ao escanear redes Wi-Fi.'))
        .finally(() => {
          btn.disabled = false;
          btn.textContent = '🔍 Procurar Redes Wi-Fi Próximas';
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
        msgEl.style.color = '#fca5a5';
        msgEl.textContent = 'Informe a URL do servidor antes de testar.';
        return;
      }
      document.getElementById('server_url').value = urlVal;
      btn.disabled = true;
      btn.textContent = '...';
      msgEl.style.display = 'block';
      msgEl.style.color = '#93c5fd';
      msgEl.textContent = 'Testando conexão com ' + urlVal + '/api/health ...';

      fetch('/api/server/test?url=' + encodeURIComponent(urlVal))
        .then(r => r.json())
        .then(res => {
          msgEl.style.color = res.ok ? '#6ee7b7' : '#fca5a5';
          msgEl.textContent = res.message || (res.ok ? 'Servidor acessível!' : 'Servidor inacessível.');
        })
        .catch(() => {
          msgEl.style.color = '#fca5a5';
          msgEl.textContent = 'Erro ao solicitar teste de conexão ao ESP32.';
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
      btn.textContent = '⏳ Salvando...';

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
            mostrarMsg(res.restarting ? 'info' : 'ok', res.message || 'Configurações salvas!');
            if (!res.restarting) {
              carregarConfig();
            }
          } else {
            mostrarMsg('err', res.error || 'Erro ao salvar configurações.');
          }
        })
        .catch(() => mostrarMsg('err', 'Falha de comunicação ao salvar configurações.'))
        .finally(() => {
          btn.disabled = false;
          btn.textContent = '💾 Salvar Configurações';
        });
    }

    function esquecerWifi() {
      const btn = document.getElementById('btn-forget');
      if (!confirmarEsquecer) {
        confirmarEsquecer = true;
        btn.textContent = '⚠️ Clique novamente p/ confirmar';
        setTimeout(() => { confirmarEsquecer = false; btn.textContent = '🗑️ Esquecer Wi-Fi'; }, 4000);
        return;
      }
      fetch('/api/wifi/forget', { method: 'POST' })
        .then(r => r.json())
        .then(res => {
          mostrarMsg('info', res.message || 'Credenciais apagadas. Reiniciando em Modo Portal AP...');
        })
        .catch(() => mostrarMsg('err', 'Erro ao apagar credenciais Wi-Fi.'));
    }

    carregarConfig();
  </script>
</body>
</html>
)rawliteral";

// ─────────────────────────────────────────────────────────────────────────────
//  FEEDBACK DE HARDWARE: SINALIZAÇÃO E ATUAÇÃO FÍSICA (RELÉ -> LED D25)
// ─────────────────────────────────────────────────────────────────────────────

void enviarFimSessao(const String &motivo);
void iniciarPortalCaptivo(const String &motivo, bool forcarManual = false);

void ligarEnergia(const String &uid, bool fisico) {
  bool estavaDesligada = !energiaLigada;

  digitalWrite(PINO_LED_OK, HIGH);
  digitalWrite(PINO_LED_ERRO, LOW);
  digitalWrite(PINO_RELE, RELE_NIVEL_LIGADO);

  energiaLigada = true;
  cartaoFisicoInserido = fisico;
  cortePendente = false;
  uidAtivo = uid;
  ultimoUidNegado = "";
  falhasConsecutivasLeitura = 0;
  ultimaChecagemPresencaMs = millis();

  if (estavaDesligada) {
    // Beep duplo de confirmação ao inserir cartão válido
    digitalWrite(PINO_BUZZER, HIGH);
    delay(80);
    digitalWrite(PINO_BUZZER, LOW);
    delay(60);
    digitalWrite(PINO_BUZZER, HIGH);
    delay(80);
    digitalWrite(PINO_BUZZER, LOW);
  }

  Serial.printf("[ATUADOR] Relé LIGADO (D%d) -> LED energizado! (Cartão: %s)\n",
                PINO_RELE, uid.c_str());
}

void desligarEnergia(const String &motivo) {
  bool estavaLigada = energiaLigada;

  digitalWrite(PINO_RELE, RELE_NIVEL_DESLIGADO);
  digitalWrite(PINO_LED_OK, LOW);

  energiaLigada = false;
  cartaoFisicoInserido = false;
  cortePendente = false;
  uidAtivo = "";
  falhasConsecutivasLeitura = 0;

  if (estavaLigada) {
    // Beep curto indicando corte de energia ao retirar o cartão
    digitalWrite(PINO_BUZZER, HIGH);
    delay(120);
    digitalWrite(PINO_BUZZER, LOW);
    Serial.printf("[ATUADOR] Relé DESLIGADO (D%d) -> LED desligado (%s).\n",
                  PINO_RELE, motivo.c_str());
    enviarFimSessao(motivo);
  }
}

void iniciarContagemCorte(const String &motivo) {
  cartaoFisicoInserido = false;
  falhasConsecutivasLeitura = 0;

  if (!energiaLigada) {
    return;
  }

  if (cfgTempoCorteSeg <= 0) {
    desligarEnergia(motivo);
    return;
  }

  cortePendente = true;
  inicioContagemCorteMs = millis();
  ultimoPiscaLedMs = millis();
  estadoLedPisca = false;

  // Beep curto de aviso indicando início da contagem regressiva
  digitalWrite(PINO_BUZZER, HIGH);
  delay(60);
  digitalWrite(PINO_BUZZER, LOW);

  Serial.printf("[TEMPORIZADOR] %s. Energia será cortada em %d segundos...\n",
                motivo.c_str(), cfgTempoCorteSeg);
}

void sinalizarLeituraCadastro(const String &uid) {
  ultimoNegadoMs = millis();
  if (uid.length() > 0) {
    ultimoUidNegado = uid;
  }

  // Sinalização visual e sonora dedicada para captura de UID no cadastro
  bool ledAnterior = energiaLigada;
  for (int i = 0; i < 2; i++) {
    digitalWrite(PINO_LED_OK, HIGH);
    digitalWrite(PINO_BUZZER, HIGH);
    delay(60);
    digitalWrite(PINO_LED_OK, LOW);
    digitalWrite(PINO_BUZZER, LOW);
    delay(60);
  }
  digitalWrite(PINO_LED_OK, ledAnterior ? HIGH : LOW);
  Serial.printf("[CADASTRO] UID %s capturado e enviado ao painel web (relé mantido desligado).\n",
                uid.c_str());
}

void sinalizarNegado(const String &uid) {
  if (energiaLigada) {
    desligarEnergia("acesso negado");
  } else {
    cortePendente = false;
    digitalWrite(PINO_RELE, RELE_NIVEL_DESLIGADO);
    digitalWrite(PINO_LED_OK, LOW);
  }

  digitalWrite(PINO_LED_ERRO, HIGH);
  ultimoNegadoMs = millis();
  if (uid.length() > 0) {
    ultimoUidNegado = uid;
  }

  // Beep longo de recusa
  digitalWrite(PINO_BUZZER, HIGH);
  delay(600);
  digitalWrite(PINO_BUZZER, LOW);

  delay(600);
  digitalWrite(PINO_LED_ERRO, LOW);
  Serial.println("[ATUADOR] Acesso negado. Relé mantido DESLIGADO.");
}

// ─────────────────────────────────────────────────────────────────────────────
//  PERSISTÊNCIA (NVS) E PORTAL CAPTIVE WI-FI
// ─────────────────────────────────────────────────────────────────────────────

String escaparJson(const String &texto) {
  String out = "";
  out.reserve(texto.length() + 8);
  for (size_t i = 0; i < texto.length(); i++) {
    char c = texto.charAt(i);
    if (c == '"')
      out += "\\\"";
    else if (c == '\\')
      out += "\\\\";
    else if (c == '\n')
      out += "\\n";
    else if (c == '\r')
      out += "\\r";
    else if (c == '\t')
      out += "\\t";
    else
      out += c;
  }
  return out;
}

String normalizarUrlServidor(String url) {
  url.trim();
  while (url.endsWith("/")) {
    url.remove(url.length() - 1);
  }
  if (url.length() > 0 && !url.startsWith("http://") &&
      !url.startsWith("https://")) {
    url = "http://" + url;
  }
  return url;
}

void carregarConfiguracoes() {
  preferences.begin("sentry_cfg", false);
  bool inicializado = preferences.getBool("init", false);

  if (!inicializado) {
    String defaultSsid = String(WIFI_SSID);
    defaultSsid.trim();
    if (defaultSsid == "SUA_REDE_WIFI") {
      defaultSsid = "";
    }
    String defaultPass = defaultSsid.length() > 0 ? String(WIFI_PASSWORD) : "";
    if (defaultPass == "SUA_SENHA_WIFI") {
      defaultPass = "";
    }
    String defaultServer = normalizarUrlServidor(String(SERVER_URL));
    if (defaultServer == "http://SEU_IP_LOCAL:3000") {
      defaultServer = "";
    }

    preferences.putString("ssid", defaultSsid);
    preferences.putString("pass", defaultPass);
    preferences.putString("server_url", defaultServer);
    preferences.putInt("tempo_corte", TEMPO_CORTE_PADRAO_SEG);
    preferences.putBool("init", true);
  }

  cfgSsid = preferences.getString("ssid", "");
  cfgPass = preferences.getString("pass", "");
  cfgServerUrl = preferences.getString("server_url", "");
  cfgTempoCorteSeg = preferences.getInt("tempo_corte", TEMPO_CORTE_PADRAO_SEG);
  preferences.end();

  cfgSsid.trim();
  cfgServerUrl = normalizarUrlServidor(cfgServerUrl);
  if (cfgServerUrl.length() == 0) {
    String fallbackUrl = normalizarUrlServidor(String(SERVER_URL));
    if (fallbackUrl != "http://SEU_IP_LOCAL:3000") {
      cfgServerUrl = fallbackUrl;
    }
  }
  if (cfgTempoCorteSeg < 0)
    cfgTempoCorteSeg = 0;
  if (cfgTempoCorteSeg > TEMPO_CORTE_MAX_SEG)
    cfgTempoCorteSeg = TEMPO_CORTE_MAX_SEG;

  Serial.printf("[CONFIG] Wi-Fi salvo: %s | Corte após retirada: %ds | "
                "Servidor: %s\n",
                cfgSsid.length() > 0 ? cfgSsid.c_str() : "(nenhum)",
                cfgTempoCorteSeg,
                cfgServerUrl.length() > 0 ? cfgServerUrl.c_str() : "(não configurado)");
}

void salvarConfiguracoes(const String &novoSsid, const String &novaSenha,
                         const String &novoServerUrl, int novoTempoCorte) {
  cfgSsid = novoSsid;
  cfgSsid.trim();
  cfgPass = novaSenha;

  cfgServerUrl = normalizarUrlServidor(novoServerUrl);

  if (novoTempoCorte < 0)
    novoTempoCorte = 0;
  if (novoTempoCorte > TEMPO_CORTE_MAX_SEG)
    novoTempoCorte = TEMPO_CORTE_MAX_SEG;
  cfgTempoCorteSeg = novoTempoCorte;

  preferences.begin("sentry_cfg", false);
  preferences.putString("ssid", cfgSsid);
  preferences.putString("pass", cfgPass);
  preferences.putString("server_url", cfgServerUrl);
  preferences.putInt("tempo_corte", cfgTempoCorteSeg);
  preferences.putBool("init", true);
  preferences.end();
}

void pararPortalCaptivo() {
  if (!portalAtivo)
    return;
  dnsServer.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
  portalAtivo = false;
  portalForcadoManualmente = false;
  Serial.println("[PORTAL CAPTIVE] Ponto de acesso encerrado (modo STA ativo).");
}

void iniciarPortalCaptivo(const String &motivo, bool forcarManual) {
  portalForcadoManualmente = forcarManual;
  apSsidAtivo = String(AP_SSID_PREFIX) + String(DEVICE_ID);
  if (apSsidAtivo.length() > 31) {
    apSsidAtivo = apSsidAtivo.substring(0, 31);
  }

  if (WiFi.status() != WL_CONNECTED) {
    WiFi.disconnect(false);
  }
  WiFi.mode(WIFI_AP_STA);

  IPAddress apIP(192, 168, 4, 1);
  IPAddress netMsk(255, 255, 255, 0);
  WiFi.softAPConfig(apIP, apIP, netMsk);

  if (strlen(AP_PASSWORD) >= 8) {
    WiFi.softAP(apSsidAtivo.c_str(), AP_PASSWORD);
  } else {
    WiFi.softAP(apSsidAtivo.c_str());
  }

  dnsServer.setErrorReplyCode(DNSReplyCode::NoError);
  dnsServer.start(53, "*", apIP);

  portalAtivo = true;
  ultimaTentativaReconexaoMs = millis();

  Serial.println(
      "\n------------------------------------------------------------");
  Serial.printf("[PORTAL CAPTIVE] Ativado! Motivo: %s\n", motivo.c_str());
  Serial.printf("[PORTAL CAPTIVE] Conecte-se à rede Wi-Fi: %s\n",
                apSsidAtivo.c_str());
  if (strlen(AP_PASSWORD) >= 8) {
    Serial.printf("[PORTAL CAPTIVE] Senha do Hotspot: %s\n", AP_PASSWORD);
  } else {
    Serial.println("[PORTAL CAPTIVE] Rede aberta (sem senha).");
  }
  Serial.printf("[PORTAL CAPTIVE] Endereço do Portal: http://%s\n",
                WiFi.softAPIP().toString().c_str());
  Serial.println(
      "------------------------------------------------------------");
}

bool conectarWifiSTA(unsigned long timeoutMs) {
  if (cfgSsid.length() == 0) {
    return false;
  }

  Serial.printf("[WIFI] Conectando à rede: %s ", cfgSsid.c_str());
  WiFi.mode(WIFI_STA);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());

  unsigned long inicio = millis();
  while (WiFi.status() != WL_CONNECTED && (millis() - inicio) < timeoutMs) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("[WIFI] Conexão estabelecida com sucesso!");
    Serial.printf("[WIFI] Endereço IP atribuído: http://%s\n",
                  WiFi.localIP().toString().c_str());
    Serial.printf("[CONFIG] Servidor Backend SENTRY: %s\n",
                  cfgServerUrl.c_str());
    return true;
  }

  Serial.println("[WIFI] Não foi possível conectar dentro do tempo limite.");
  return false;
}

// ─────────────────────────────────────────────────────────────────────────────
//  COMUNICAÇÃO COM O BACKEND / BANCO DE DADOS (CLOUD FIRESTORE)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Registra localmente no buffer a tentativa para caso de fallback
 */
void adicionarLogLocal(int id, String cartao, String usuario, String horario,
                       String resultado) {
  if (totalLogsLocais < MAX_LOGS_LOCAIS) {
    logsLocais[totalLogsLocais++] = {id, cartao, usuario, horario, resultado};
  } else {
    for (int i = 0; i < MAX_LOGS_LOCAIS - 1; i++) {
      logsLocais[i] = logsLocais[i + 1];
    }
    logsLocais[MAX_LOGS_LOCAIS - 1] = {id, cartao, usuario, horario, resultado};
  }
}

/**
 * Envia confirmação física de abertura após o relé disparar
 */
void enviarConfirmacaoAbertura(String requestId) {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0)
    return;

  HTTPClient http;
  String url = cfgServerUrl + "/api/v1/device/confirm-open";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(HTTP_TIMEOUT_MS);

  String payload = "{\"device_id\":\"" + String(DEVICE_ID) +
                   "\",\"request_id\":\"" + requestId + "\"}";
  int code = http.POST(payload);
  if (code == 200) {
    Serial.println(
        "[CONFIRM-OPEN] Abertura física confirmada no banco com sucesso!");
  } else {
    Serial.printf("[CONFIRM-OPEN] Aviso: Falha ao reportar confirmação física "
                  "(HTTP %d)\n",
                  code);
  }
  http.end();
}

/**
 * Notifica o servidor que o cartão foi retirado e a sala parou de ser usada
 */
void enviarFimSessao(const String &motivo) {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0)
    return;

  HTTPClient http;
  String url = cfgServerUrl + "/api/v1/device/session-end";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(HTTP_TIMEOUT_MS);

  String cleanReason = motivo;
  cleanReason.replace("\"", "'");
  String payload = "{\"device_id\":\"" + String(DEVICE_ID) +
                   "\",\"reason\":\"" + cleanReason + "\"}";
  int code = http.POST(payload);
  if (code == 200) {
    Serial.println("[SESSÃO] Encerramento de uso da sala registrado no banco.");
  } else {
    Serial.printf("[SESSÃO] Aviso ao encerrar uso da sala (HTTP %d)\n", code);
  }
  http.end();
}

/**
 * Envia o batimento periódico (heartbeat) para o banco de dados
 */
void enviarHeartbeat() {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0)
    return;

  HTTPClient http;
  String url = cfgServerUrl + "/api/v1/device/heartbeat";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(HTTP_TIMEOUT_MS);

  String payload = "{\"device_id\":\"" + String(DEVICE_ID) +
                   "\",\"firmware_version\":\"" + String(FIRMWARE_VERSION) +
                   "\"}";
  int code = http.POST(payload);
  if (code == 200) {
    Serial.println(
        "[HEARTBEAT] Pulso registrado no banco de dados. Status: ONLINE");
  } else {
    Serial.printf("[HEARTBEAT] Falha no registro do pulso de vida (HTTP %d)\n",
                  code);
  }
  http.end();
}

/**
 * Converte os bytes do UID atualmente lido pelo MFRC522 em String Hex maiúscula
 */
String lerUidHex() {
  String uidLido = "";
  for (byte i = 0; i < mfrc522.uid.size; i++) {
    if (mfrc522.uid.uidByte[i] < 0x10)
      uidLido += "0";
    uidLido += String(mfrc522.uid.uidByte[i], HEX);
  }
  uidLido.toUpperCase();
  return uidLido;
}

/**
 * Processa a leitura de uma credencial RFID consultando a regra de negócio e o
 * banco
 */
String processarAcesso(String uid, bool origemFisica) {
  uid.toUpperCase();
  uid.trim();

  Serial.println(
      "\n------------------------------------------------------------");
  Serial.printf("[RFID] Cartão detectado. UID: %s\n", uid.c_str());

  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0) {
    Serial.println("[SEGURANÇA] Sem conexão Wi-Fi ou URL do servidor não configurada. Política Fail-Secure: "
                   "Acesso RECUSADO.");
    sinalizarNegado(uid);
    return "{\"decision\":\"DENIED\",\"reason_code\":\"NETWORK_OFFLINE\"}";
  }

  // Gera identificador único da requisição (Idempotência e Auditoria)
  String requestId = String(DEVICE_ID) + "-" + String(millis()) + "-" +
                     String(random(1000, 9999));

  HTTPClient http;
  String url = cfgServerUrl + "/api/v1/device/access-requests";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(HTTP_TIMEOUT_MS);

  String requestJson = "{\"device_id\":\"" + String(DEVICE_ID) +
                       "\",\"rfid_uid\":\"" + uid + "\",\"request_id\":\"" +
                       requestId + "\"}";

  Serial.printf("[HTTP POST] Enviando ao servidor: %s\n", url.c_str());
  int httpCode = http.POST(requestJson);
  String responseBody = http.getString();
  http.end();

  Serial.printf("[HTTP] Código de resposta: %d | Resposta: %s\n", httpCode,
                responseBody.c_str());

  if (httpCode == 200) {
    // Processamento do JSON retornado pelo backend
    DynamicJsonDocument doc(512);
    DeserializationError err = deserializeJson(doc, responseBody);

    const char *decision = doc["decision"] | "DENIED";
    const char *reasonCode = doc["reason_code"] | "UNKNOWN_RESPONSE";

    if (strcmp(reasonCode, "ENROLLMENT_SCAN_CAPTURED") == 0) {
      sinalizarLeituraCadastro(uid);
      return responseBody;
    } else if (strcmp(decision, "APPROVED") == 0) {
      Serial.printf("[DECISÃO BANCO] ACESSO AUTORIZADO! Motivo: %s\n",
                    reasonCode);
      adicionarLogLocal(doc["log_id"] | (totalLogsLocais + 1), uid,
                        "Usuário Autorizado", "Agora", "Permitido");

      // Liga o relé da contatora (mantém ligado enquanto o cartão estiver inserido)
      ligarEnergia(uid, origemFisica);
      enviarConfirmacaoAbertura(requestId);
      return responseBody;
    } else {
      Serial.printf("[DECISÃO BANCO] ACESSO NEGADO! Motivo: %s\n", reasonCode);
      adicionarLogLocal(doc["log_id"] | (totalLogsLocais + 1), uid,
                        "Crachá Negado", "Agora", "Negado");
      sinalizarNegado(uid);
      return responseBody;
    }
  } else {
    Serial.printf("[AVISO] Servidor central inacessível (HTTP %d). Ativando "
                  "Modo de Contingência Offline...\n",
                  httpCode);

    // ─── MODO DE CONTINGÊNCIA OFFLINE (CACHE LOCAL DE SEGURANÇA)
    // ─────────────── Quando o servidor está temporariamente inacessível, o
    // ESP32 consulta as credenciais mestras em memória local para não travar o
    // acesso físico:
    if (uid == "00A1B2C3D4") {
      Serial.println(
          "[CONTINGÊNCIA] Cartão Autorizado: Prof. José Pereira (00A1B2C3D4)");
      adicionarLogLocal(totalLogsLocais + 1, uid, "Prof. José (Contingência)",
                        "Agora", "Permitido");
      ligarEnergia(uid, origemFisica);
      return "{\"decision\":\"APPROVED\",\"reason_code\":\"CONTINGENCY_ACCESS_"
             "GRANTED\",\"message\":\"Acesso Autorizado em Modo de "
             "Contingência (Servidor Offline)\"}";
    } else if (uid == "11E2F3A4B5") {
      Serial.println("[CONTINGÊNCIA] Cartão Autorizado: Prof. Ronaldo Garcia "
                     "(11E2F3A4B5)");
      adicionarLogLocal(totalLogsLocais + 1, uid,
                        "Prof. Ronaldo (Contingência)", "Agora", "Permitido");
      ligarEnergia(uid, origemFisica);
      return "{\"decision\":\"APPROVED\",\"reason_code\":\"CONTINGENCY_ACCESS_"
             "GRANTED\",\"message\":\"Acesso Autorizado em Modo de "
             "Contingência (Servidor Offline)\"}";
    } else {
      Serial.printf("[CONTINGÊNCIA] Cartão não autorizado no cache local: %s\n",
                    uid.c_str());
      adicionarLogLocal(totalLogsLocais + 1, uid, "Desconhecido", "Agora",
                        "Negado");
      sinalizarNegado(uid);
      return "{\"decision\":\"DENIED\",\"reason_code\":\"UNKNOWN_CARD_"
             "OFFLINE\",\"message\":\"Cartão não autorizado ou não cadastrado "
             "no cache local\"}";
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  ROTAS DO SERVIDOR WEB LOCAL E DO PORTAL CAPTIVE DO ESP32
// ─────────────────────────────────────────────────────────────────────────────

bool isIpString(const String &str) {
  if (str.length() == 0)
    return false;
  for (size_t i = 0; i < str.length(); i++) {
    char c = str.charAt(i);
    if (c != '.' && (c < '0' || c > '9'))
      return false;
  }
  return true;
}

bool redirecionarSeCaptiveExterno() {
  if (!portalAtivo)
    return false;
  String host = server.hostHeader();
  int colonIdx = host.indexOf(':');
  if (colonIdx > 0) {
    host = host.substring(0, colonIdx);
  }
  String apIp = WiFi.softAPIP().toString();
  String staIp = (WiFi.status() == WL_CONNECTED) ? WiFi.localIP().toString() : "";

  if (!isIpString(host) || (host != apIp && host != staIp)) {
    server.sendHeader("Location", String("http://") + apIp + "/portal", true);
    server.send(302, "text/plain", "");
    return true;
  }
  return false;
}

// GET / → Se em modo AP Captive, abre o Portal; caso contrário, abre o Painel
void handleRoot() {
  if (redirecionarSeCaptiveExterno())
    return;

  if (portalAtivo && WiFi.status() != WL_CONNECTED) {
    server.send(200, "text/html", pagina_portal_html);
    return;
  }
  server.send(200, "text/html", pagina_html);
}

// GET /painel → Sempre exibe o painel de monitoramento e simulador
void handlePainel() { server.send(200, "text/html", pagina_html); }

// GET /portal e /config → Exibe a interface do Portal Captive estilo roteador
void handlePortal() { server.send(200, "text/html", pagina_portal_html); }

// Probes padrão de detecção de Portal Captive (Android, iOS, macOS, Windows)
void handleCaptiveProbe() {
  if (portalAtivo) {
    String apIp = WiFi.softAPIP().toString();
    server.sendHeader("Location", String("http://") + apIp + "/portal", true);
    server.send(302, "text/plain", "");
    return;
  }
  server.send(204, "text/plain", "");
}

// GET /api/status → Telemetria e diagnóstico do dispositivo
void handleApiStatus() {
  bool dbConnected = (WiFi.status() == WL_CONNECTED);
  String ipAtivo = dbConnected ? WiFi.localIP().toString()
                               : (portalAtivo ? WiFi.softAPIP().toString() : "0.0.0.0");

  int restanteCorte = 0;
  if (cortePendente) {
    unsigned long decorridoMs = millis() - inicioContagemCorteMs;
    unsigned long limiteMs = (unsigned long)cfgTempoCorteSeg * 1000UL;
    if (limiteMs > decorridoMs) {
      restanteCorte = (int)((limiteMs - decorridoMs + 999) / 1000);
    }
  }

  String json = "{";
  json += "\"device_id\":\"" + escaparJson(String(DEVICE_ID)) + "\",";
  json += "\"local\":\"" + escaparJson(String(DEVICE_LOCAL)) + "\",";
  json += "\"ip\":\"" + ipAtivo + "\",";
  json += "\"wifi_ssid\":\"" + escaparJson(cfgSsid) + "\",";
  json += "\"server_url\":\"" + escaparJson(cfgServerUrl) + "\",";
  json += "\"rssi\":" + String(WiFi.RSSI()) + ",";
  json += "\"energia_ligada\":" + String(energiaLigada ? "true" : "false") + ",";
  json += "\"corte_pendente\":" + String(cortePendente ? "true" : "false") + ",";
  json += "\"tempo_corte_s\":" + String(cfgTempoCorteSeg) + ",";
  json += "\"tempo_restante_corte_s\":" + String(restanteCorte) + ",";
  json += "\"portal_ativo\":" + String(portalAtivo ? "true" : "false") + ",";
  json += "\"ap_ssid\":\"" + escaparJson(apSsidAtivo) + "\",";
  json += "\"uid_ativo\":\"" + escaparJson(uidAtivo) + "\",";
  json += "\"db_connected\":" + String(dbConnected ? "true" : "false");
  json += "}";

  server.send(200, "application/json", json);
}

// GET /api/config → Retorna as configurações atuais para o Portal Captive
void handleApiConfigGet() {
  bool wifiConnected = (WiFi.status() == WL_CONNECTED);

  String json = "{";
  json += "\"device_id\":\"" + escaparJson(String(DEVICE_ID)) + "\",";
  json += "\"local\":\"" + escaparJson(String(DEVICE_LOCAL)) + "\",";
  json += "\"ssid\":\"" + escaparJson(cfgSsid) + "\",";
  json += "\"has_password\":" + String(cfgPass.length() > 0 ? "true" : "false") + ",";
  json += "\"server_url\":\"" + escaparJson(cfgServerUrl) + "\",";
  json += "\"tempo_corte_s\":" + String(cfgTempoCorteSeg) + ",";
  json += "\"portal_ativo\":" + String(portalAtivo ? "true" : "false") + ",";
  json += "\"wifi_connected\":" + String(wifiConnected ? "true" : "false") + ",";
  json += "\"sta_ip\":\"" + (wifiConnected ? WiFi.localIP().toString() : String("0.0.0.0")) + "\",";
  json += "\"ap_ip\":\"" + (portalAtivo ? WiFi.softAPIP().toString() : String("192.168.4.1")) + "\"";
  json += "}";

  server.send(200, "application/json", json);
}

// POST /api/config → Salva Wi-Fi, tempo de corte após retirada e servidor
void handleApiConfigSave() {
  String novoSsid = "";
  String novaSenha = "";
  bool keepPass = false;
  String novoServerUrl = cfgServerUrl;
  int novoTempoCorte = cfgTempoCorteSeg;

  String body = server.arg("plain");
  body.trim();

  if (body.startsWith("{")) {
    DynamicJsonDocument doc(1024);
    DeserializationError err = deserializeJson(doc, body);
    if (err) {
      server.send(400, "application/json",
                  "{\"success\":false,\"error\":\"JSON inválido.\"}");
      return;
    }
    novoSsid = String((const char *)(doc["ssid"] | ""));
    novaSenha = String((const char *)(doc["password"] | ""));
    keepPass = doc["keep_password"] | false;
    novoServerUrl = String((const char *)(doc["server_url"] | cfgServerUrl.c_str()));
    if (doc.containsKey("tempo_corte_s")) {
      novoTempoCorte = doc["tempo_corte_s"].as<int>();
    }
  } else {
    if (server.hasArg("ssid"))
      novoSsid = server.arg("ssid");
    if (server.hasArg("password"))
      novaSenha = server.arg("password");
    if (server.hasArg("keep_password"))
      keepPass = (server.arg("keep_password") == "true" || server.arg("keep_password") == "1");
    if (server.hasArg("server_url"))
      novoServerUrl = server.arg("server_url");
    if (server.hasArg("tempo_corte_s"))
      novoTempoCorte = server.arg("tempo_corte_s").toInt();
  }

  novoSsid.trim();
  novoServerUrl = normalizarUrlServidor(novoServerUrl);
  if (novoSsid.length() == 0) {
    server.send(400, "application/json",
                "{\"success\":false,\"error\":\"Informe o nome da rede Wi-Fi (SSID).\"}");
    return;
  }
  if (novoServerUrl.length() == 0 || novoServerUrl == "http://SEU_IP_LOCAL:3000") {
    server.send(400, "application/json",
                "{\"success\":false,\"error\":\"Informe a URL válida do servidor SENTRY (ex: http://192.168.1.100:3000).\"}");
    return;
  }
  if (novoTempoCorte < 0 || novoTempoCorte > TEMPO_CORTE_MAX_SEG) {
    server.send(400, "application/json",
                "{\"success\":false,\"error\":\"Tempo de corte deve ser entre 0 e 3600 segundos.\"}");
    return;
  }

  if (keepPass && novaSenha.length() == 0 && novoSsid == cfgSsid) {
    novaSenha = cfgPass;
  }

  bool wifiAlterado = (novoSsid != cfgSsid) || (novaSenha != cfgPass) ||
                      (WiFi.status() != WL_CONNECTED);

  salvarConfiguracoes(novoSsid, novaSenha, novoServerUrl, novoTempoCorte);

  Serial.printf("[PORTAL] Configurações salvas! SSID: %s | Corte: %ds | "
                "Servidor: %s | Reiniciar Wi-Fi: %s\n",
                cfgSsid.c_str(), cfgTempoCorteSeg, cfgServerUrl.c_str(),
                wifiAlterado ? "SIM" : "NAO");

  String resp = "{";
  resp += "\"success\":true,";
  resp += "\"restarting\":" + String(wifiAlterado ? "true" : "false") + ",";
  resp += "\"tempo_corte_s\":" + String(cfgTempoCorteSeg) + ",";
  if (wifiAlterado) {
    resp += "\"message\":\"Configurações salvas! O ESP32 vai reiniciar agora para conectar à rede Wi-Fi '" +
            escaparJson(cfgSsid) + "'.\"";
    rebootPendente = true;
    rebootAgendadoMs = millis();
  } else {
    resp += "\"message\":\"Configurações atualizadas! Corte: " +
            String(cfgTempoCorteSeg) + "s | Servidor: " +
            escaparJson(cfgServerUrl) + "\"";
  }
  resp += "}";

  server.send(200, "application/json", resp);
}

// GET /api/wifi/scan → Lista redes Wi-Fi 2.4 GHz próximas ordenadas por sinal
void handleApiWifiScan() {
  int n = WiFi.scanNetworks(false, false);
  if (n < 0 && WiFi.status() != WL_CONNECTED) {
    WiFi.disconnect(false);
    delay(100);
    n = WiFi.scanNetworks(false, false);
  }

  struct RedeEncontrada {
    String ssid;
    int rssi;
    bool secure;
  };

  const int MAX_REDES = 20;
  RedeEncontrada redes[MAX_REDES];
  int total = 0;

  for (int i = 0; i < n; i++) {
    String ssid = WiFi.SSID(i);
    if (ssid.length() == 0)
      continue;
    int rssi = WiFi.RSSI(i);
    bool secure = (WiFi.encryptionType(i) != WIFI_AUTH_OPEN);

    int existente = -1;
    for (int j = 0; j < total; j++) {
      if (redes[j].ssid == ssid) {
        existente = j;
        break;
      }
    }

    if (existente >= 0) {
      if (rssi > redes[existente].rssi) {
        redes[existente].rssi = rssi;
        redes[existente].secure = secure;
      }
    } else if (total < MAX_REDES) {
      redes[total++] = {ssid, rssi, secure};
    }
  }
  WiFi.scanDelete();

  for (int i = 0; i < total - 1; i++) {
    for (int j = i + 1; j < total; j++) {
      if (redes[j].rssi > redes[i].rssi) {
        RedeEncontrada tmp = redes[i];
        redes[i] = redes[j];
        redes[j] = tmp;
      }
    }
  }

  String json = "[";
  for (int i = 0; i < total; i++) {
    json += "{";
    json += "\"ssid\":\"" + escaparJson(redes[i].ssid) + "\",";
    json += "\"rssi\":" + String(redes[i].rssi) + ",";
    json += "\"secure\":" + String(redes[i].secure ? "true" : "false");
    json += "}";
    if (i < total - 1)
      json += ",";
  }
  json += "]";

  server.send(200, "application/json", json);
}

// POST /api/wifi/forget → Apaga credenciais Wi-Fi e reinicia em Modo Portal AP
void handleApiWifiForget() {
  salvarConfiguracoes("", "", cfgServerUrl, cfgTempoCorteSeg);
  server.send(200, "application/json",
              "{\"success\":true,\"message\":\"Rede Wi-Fi removida! Reiniciando em modo Portal Captive...\"}");
  rebootPendente = true;
  rebootAgendadoMs = millis();
}

// POST /api/portal/start → Ativa manualmente o Hotspot AP do Portal Captive
void handleApiPortalStart() {
  iniciarPortalCaptivo("Solicitado pela interface web", true);
  server.send(200, "application/json",
              "{\"success\":true,\"ap_ssid\":\"" + escaparJson(apSsidAtivo) +
                  "\",\"ap_ip\":\"192.168.4.1\"}");
}

// GET /api/server/test?url=... → Testa conectividade com /api/health do servidor
void handleApiServerTest() {
  if (WiFi.status() != WL_CONNECTED) {
    server.send(200, "application/json",
                "{\"ok\":false,\"message\":\"Conecte o ESP32 ao Wi-Fi primeiro para testar o servidor.\"}");
    return;
  }
  String targetUrl = server.hasArg("url") ? normalizarUrlServidor(server.arg("url")) : cfgServerUrl;
  if (targetUrl.length() == 0) {
    server.send(400, "application/json",
                "{\"ok\":false,\"message\":\"Informe uma URL válida.\"}");
    return;
  }

  HTTPClient http;
  http.begin(targetUrl + "/api/health");
  http.setTimeout(HTTP_TIMEOUT_MS);
  int code = http.GET();
  http.end();

  if (code == 200) {
    server.send(200, "application/json",
                "{\"ok\":true,\"http_code\":200,\"message\":\"✅ Servidor SENTRY respondeu normalmente (HTTP 200)!\"}");
  } else {
    server.send(200, "application/json",
                "{\"ok\":false,\"http_code\":" + String(code) +
                    ",\"message\":\"❌ Não foi possível acessar " + escaparJson(targetUrl) +
                    " (HTTP " + String(code) + "). Verifique o IP, porta e firewall.\"}");
  }
}

// GET /api/acessos → Consulta logs reais do banco de dados e repassa para o
// painel
void handleApiAcessos() {
  if (WiFi.status() == WL_CONNECTED && cfgServerUrl.length() > 0) {
    HTTPClient http;
    String url = cfgServerUrl +
                 "/api/v1/device/recent-logs?device_id=" + String(DEVICE_ID);
    http.begin(url);
    http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
    http.setTimeout(HTTP_TIMEOUT_MS);

    int code = http.GET();
    if (code == 200) {
      String payload = http.getString();
      http.end();

      DynamicJsonDocument doc(4096);
      deserializeJson(doc, payload);

      if (doc["success"] && doc["data"]["device_logs"]) {
        String logsJson;
        serializeJson(doc["data"]["device_logs"], logsJson);
        server.send(200, "application/json", logsJson);
        return;
      }
    }
    http.end();
  }

  // Fallback caso o servidor esteja fora: retorna os logs locais
  String json = "[";
  for (int i = 0; i < totalLogsLocais; i++) {
    json += "{";
    json += "\"id\":" + String(logsLocais[i].id) + ",";
    json += "\"cartao\":\"" + escaparJson(logsLocais[i].cartao) + "\",";
    json += "\"usuario\":\"" + escaparJson(logsLocais[i].usuario) + "\",";
    json += "\"horario\":\"" + escaparJson(logsLocais[i].horario) + "\",";
    json += "\"resultado\":\"" + escaparJson(logsLocais[i].resultado) + "\"";
    json += "}";
    if (i < totalLogsLocais - 1)
      json += ",";
  }
  json += "]";
  server.send(200, "application/json", json);
}

// GET /api/simular-leitura?uid=00A1B2C3D4 → Teste de leitura via navegador
void handleSimularLeitura() {
  if (!server.hasArg("uid")) {
    server.send(400, "application/json",
                "{\"error\":\"Parâmetro 'uid' ausente.\"}");
    return;
  }
  String uid = server.arg("uid");
  String resultado = processarAcesso(uid, false);
  server.send(200, "application/json", resultado);
}

void handleNotFound() {
  if (redirecionarSeCaptiveExterno())
    return;
  if (portalAtivo && WiFi.status() != WL_CONNECTED) {
    server.sendHeader("Location",
                      String("http://") + WiFi.softAPIP().toString() + "/portal",
                      true);
    server.send(302, "text/plain", "");
    return;
  }
  server.send(404, "text/plain", "404: Rota não encontrada no ESP32.");
}

// ─────────────────────────────────────────────────────────────────────────────
//  SETUP
// ─────────────────────────────────────────────────────────────────────────────
void setup() {
  Serial.begin(115200);
  delay(1000);
  Serial.println(
      "\n============================================================");
  Serial.println("🛡️  SENTRY — INICIALIZANDO FIRMWARE IOT ESP32");
  Serial.println(
      "============================================================");

  // Configuração dos pinos de atuadores e sensores
  pinMode(PINO_RELE, OUTPUT);
  pinMode(PINO_LED_OK, OUTPUT);
  pinMode(PINO_LED_ERRO, OUTPUT);
  pinMode(PINO_BUZZER, OUTPUT);
  pinMode(PINO_BOTAO_PORTAL, INPUT_PULLUP);

  // Garante relé desligado e LEDs apagados no boot (Fail-Secure)
  digitalWrite(PINO_RELE, RELE_NIVEL_DESLIGADO);
  digitalWrite(PINO_LED_OK, LOW);
  digitalWrite(PINO_LED_ERRO, LOW);
  digitalWrite(PINO_BUZZER, LOW);
  Serial.printf("[HARDWARE] Relé do LED inicializado no GPIO %d (DESLIGADO).\n",
                PINO_RELE);

  // Carrega Wi-Fi, URL do servidor e tempo de corte da memória flash (NVS)
  carregarConfiguracoes();

  // Inicializa barramento SPI com os pinos customizados e o leitor RFID RC522
  SPI.begin(PINO_RFID_SCK, PINO_RFID_MISO, PINO_RFID_MOSI, PINO_RFID_SS);
  mfrc522.PCD_Init();
  delay(50);
  byte rfidVersao = mfrc522.PCD_ReadRegister(MFRC522::VersionReg);
  if (rfidVersao == 0x00 || rfidVersao == 0xFF) {
    Serial.println("[HARDWARE] AVISO: Leitor RFID MFRC522 não respondeu no SPI "
                   "(verifique conexões e alimentação 3.3V).");
  } else {
    Serial.printf("[HARDWARE] Leitor RFID MFRC522 inicializado (Versão: 0x%02X).\n",
                  rfidVersao);
  }

  // Conexão Wi-Fi ou ativação automática do Portal Captive estilo roteador
  if (cfgSsid.length() > 0 && conectarWifiSTA(WIFI_CONNECT_TIMEOUT_MS)) {
    Serial.printf("[CONFIG] Dispositivo ID: %s (%s)\n", DEVICE_ID,
                  DEVICE_LOCAL);

    // Envia o primeiro heartbeat e garante que sessões antigas após queda de energia sejam encerradas
    enviarHeartbeat();
    enviarFimSessao("DEVICE_REBOOT");
    sessaoRebootEnviada = true;
  } else {
    String motivo = cfgSsid.length() == 0
                        ? "Nenhuma rede Wi-Fi configurada"
                        : "Falha ao conectar à rede Wi-Fi salva";
    iniciarPortalCaptivo(motivo, false);
  }

  // Configuração das rotas do Web Server local e Captive Portal
  server.on("/", handleRoot);
  server.on("/painel", handlePainel);
  server.on("/portal", handlePortal);
  server.on("/config", handlePortal);

  // Rotas de detecção automática de Captive Portal (Android / iOS / Windows)
  server.on("/generate_204", handleCaptiveProbe);
  server.on("/gen_204", handleCaptiveProbe);
  server.on("/hotspot-detect.html", handleCaptiveProbe);
  server.on("/library/test/success.html", handleCaptiveProbe);
  server.on("/ncsi.txt", handleCaptiveProbe);
  server.on("/connecttest.txt", handleCaptiveProbe);
  server.on("/fwlink", handleCaptiveProbe);
  server.on("/redirect", handleCaptiveProbe);
  server.on("/canonical.html", handleCaptiveProbe);
  server.on("/success.txt", handleCaptiveProbe);

  // Rotas da API local
  server.on("/api/status", handleApiStatus);
  server.on("/api/config", HTTP_GET, handleApiConfigGet);
  server.on("/api/config", HTTP_POST, handleApiConfigSave);
  server.on("/api/wifi/scan", handleApiWifiScan);
  server.on("/api/wifi/forget", HTTP_POST, handleApiWifiForget);
  server.on("/api/portal/start", HTTP_POST, handleApiPortalStart);
  server.on("/api/server/test", handleApiServerTest);
  server.on("/api/acessos", handleApiAcessos);
  server.on("/api/simular-leitura", handleSimularLeitura);
  server.onNotFound(handleNotFound);

  server.begin();
  Serial.println("[HTTP] Servidor local / Portal Captive ativo na porta 80.");
  Serial.println("[DICA] Segure BOOT (3s) ou digite PORTAL no Serial para "
                 "abrir o Portal Captive a qualquer momento.");
  Serial.println("[PRONTO] Encaixe um cartão RFID no leitor para ligar a energia "
                 "(ou digite UID / REMOVER / PORTAL no Serial).");
  Serial.println(
      "============================================================\n");
}

// ─────────────────────────────────────────────────────────────────────────────
//  LOOP PRINCIPAL (MODO PORTA-CARTÃO CONTÍNUO DE HOTEL + PORTAL CAPTIVE)
// ─────────────────────────────────────────────────────────────────────────────
void loop() {
  // 0. Processa DNS do Portal Captive (se ativo) e requisições HTTP
  if (portalAtivo) {
    dnsServer.processNextRequest();
  }
  server.handleClient();

  unsigned long agora = millis();

  // Reinício agendado após salvar nova rede Wi-Fi pelo Portal
  if (rebootPendente && (agora - rebootAgendadoMs >= 1500)) {
    Serial.println("[SISTEMA] Reiniciando ESP32 para aplicar nova rede Wi-Fi...");
    delay(100);
    ESP.restart();
  }

  // Botão físico BOOT (GPIO 0) pressionado por 3s ativa o Portal Captive
  if (digitalRead(PINO_BOTAO_PORTAL) == LOW) {
    if (botaoPortalPressionadoMs == 0) {
      botaoPortalPressionadoMs = agora;
      botaoPortalTratado = false;
    } else if (!botaoPortalTratado &&
               (agora - botaoPortalPressionadoMs >= TEMPO_BOTAO_PORTAL_MS)) {
      botaoPortalTratado = true;
      digitalWrite(PINO_BUZZER, HIGH);
      delay(150);
      digitalWrite(PINO_BUZZER, LOW);
      iniciarPortalCaptivo("Acionado pelo botão físico BOOT", true);
    }
  } else {
    botaoPortalPressionadoMs = 0;
    botaoPortalTratado = false;
  }

  // Recuperação automática se o roteador voltar após boot sem clientes no AP
  if (portalAtivo && !portalForcadoManualmente && cfgSsid.length() > 0 &&
      WiFi.softAPgetStationNum() == 0 &&
      (agora - ultimaTentativaReconexaoMs >= PORTAL_AUTO_RECONECTAR_MS)) {
    ultimaTentativaReconexaoMs = agora;
    if (WiFi.status() == WL_CONNECTED) {
      pararPortalCaptivo();
      enviarHeartbeat();
      if (!sessaoRebootEnviada) {
        enviarFimSessao("DEVICE_REBOOT");
        sessaoRebootEnviada = true;
      }
    } else {
      Serial.println("[WIFI] Tentando reconectar automaticamente à rede salva...");
      WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());
    }
  } else if (portalAtivo && !portalForcadoManualmente &&
             WiFi.status() == WL_CONNECTED && WiFi.softAPgetStationNum() == 0) {
    pararPortalCaptivo();
    enviarHeartbeat();
    if (!sessaoRebootEnviada) {
      enviarFimSessao("DEVICE_REBOOT");
      sessaoRebootEnviada = true;
    }
  }

  // 1. Heartbeat periódico para manter o status ONLINE no banco de dados
  if (agora - ultimoHeartbeatMs >= HEARTBEAT_INTERVALO_MS) {
    ultimoHeartbeatMs = agora;
    enviarHeartbeat();
  }

  // 1.5. Temporizador de corte de energia após retirada do cartão
  if (cortePendente) {
    if (agora - ultimoPiscaLedMs >= 400) {
      ultimoPiscaLedMs = agora;
      estadoLedPisca = !estadoLedPisca;
      digitalWrite(PINO_LED_OK, estadoLedPisca ? HIGH : LOW);
    }

    unsigned long decorridoMs = agora - inicioContagemCorteMs;
    unsigned long limiteMs = (unsigned long)cfgTempoCorteSeg * 1000UL;
    if (decorridoMs >= limiteMs) {
      desligarEnergia("tempo após retirada do cartão expirado");
    }
  }

  // 2. Leitura Contínua via Hardware Físico RFID (MFRC522)
  if (!cartaoFisicoInserido) {
    // Aguardando inserção (ou reinserção durante a contagem regressiva)
    if (mfrc522.PICC_IsNewCardPresent() && mfrc522.PICC_ReadCardSerial()) {
      String uidLido = lerUidHex();
      mfrc522.PICC_HaltA();
      mfrc522.PCD_StopCrypto1();

      if (cortePendente && energiaLigada && uidLido == uidAtivo) {
        // Mesmo cartão autorizado reinserido antes do corte: cancela temporizador
        cortePendente = false;
        cartaoFisicoInserido = true;
        falhasConsecutivasLeitura = 0;
        ultimaChecagemPresencaMs = agora;
        digitalWrite(PINO_LED_OK, HIGH);
        digitalWrite(PINO_BUZZER, HIGH);
        delay(60);
        digitalWrite(PINO_BUZZER, LOW);
        Serial.printf("[TEMPORIZADOR] Cartão %s reinserido antes do corte! "
                      "Energia mantida.\n",
                      uidLido.c_str());
      } else {
        if (cortePendente && energiaLigada) {
          desligarEnergia("cartão substituído durante contagem");
        }
        // Evita disparos repetidos caso um cartão negado fique apoiado no leitor
        if (uidLido != ultimoUidNegado ||
            (agora - ultimoNegadoMs >= DEBOUNCE_NEGADO_MS)) {
          processarAcesso(uidLido, true);
        }
      }
    }
  } else {
    // Cartão autorizado inserido: monitora continuamente se continua encaixado
    if (agora - ultimaChecagemPresencaMs >= INTERVALO_CHECAGEM_PRESENCA_MS) {
      ultimaChecagemPresencaMs = agora;

      byte bufferATQA[2];
      byte bufferSize = sizeof(bufferATQA);
      MFRC522::StatusCode wakeStatus =
          mfrc522.PICC_WakeupA(bufferATQA, &bufferSize);

      if ((wakeStatus == MFRC522::STATUS_OK ||
           wakeStatus == MFRC522::STATUS_COLLISION) &&
          mfrc522.PICC_ReadCardSerial()) {
        String uidAtual = lerUidHex();
        mfrc522.PICC_HaltA();
        mfrc522.PCD_StopCrypto1();

        if (uidAtual == uidAtivo) {
          falhasConsecutivasLeitura = 0; // Cartão segue encaixado -> mantém ligado
        } else {
          // Outro cartão foi inserido diretamente no lugar do anterior
          desligarEnergia("cartão substituído");
          processarAcesso(uidAtual, true);
        }
      } else {
        falhasConsecutivasLeitura++;
        if (falhasConsecutivasLeitura >= MAX_FALHAS_PRESENCA) {
          iniciarContagemCorte("cartão retirado do leitor");
        }
      }
    }
  }

  // 3. Leitura via Monitor Serial (Testes, retirada e controle do Portal)
  if (Serial.available() > 0) {
    String comando = Serial.readStringUntil('\n');
    comando.trim();
    if (comando.length() > 0) {
      String cmdUpper = comando;
      cmdUpper.toUpperCase();
      if (cmdUpper == "OFF") {
        Serial.println("[SERIAL] Corte imediato solicitado...");
        desligarEnergia("comando manual OFF");
      } else if (cmdUpper == "REMOVER" || cmdUpper == "RETIRAR") {
        if (cortePendente) {
          Serial.println("[SERIAL] Encerrando contagem e cortando energia...");
          desligarEnergia("comando manual Serial");
        } else {
          Serial.println("[SERIAL] Simulando retirada do cartão...");
          iniciarContagemCorte("comando manual Serial");
        }
      } else if (cmdUpper == "PORTAL" || cmdUpper == "CONFIG") {
        iniciarPortalCaptivo("Comando via Serial Monitor", true);
      } else if (cmdUpper == "RESET_WIFI") {
        Serial.println("[SERIAL] Apagando credenciais Wi-Fi e reiniciando no Portal...");
        salvarConfiguracoes("", "", cfgServerUrl, cfgTempoCorteSeg);
        delay(300);
        ESP.restart();
      } else if (cmdUpper.startsWith("CORTE ")) {
        int seg = comando.substring(6).toInt();
        if (seg < 0)
          seg = 0;
        if (seg > TEMPO_CORTE_MAX_SEG)
          seg = TEMPO_CORTE_MAX_SEG;
        salvarConfiguracoes(cfgSsid, cfgPass, cfgServerUrl, seg);
        Serial.printf("[SERIAL] Tempo de corte após retirada atualizado para %ds.\n",
                      cfgTempoCorteSeg);
      } else {
        Serial.printf("[SERIAL] UID digitado para teste: %s\n",
                      comando.c_str());
        processarAcesso(comando, false);
      }
    }
  }
}
