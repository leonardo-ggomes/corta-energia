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

#include "pagina_portal_html.h"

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
#define INTERVALO_COMANDO_REMOTO_MS 2500
#define HTTP_TIMEOUT_MS 5000
#endif

#ifndef INTERVALO_COMANDO_REMOTO_MS
#define INTERVALO_COMANDO_REMOTO_MS 2500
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
unsigned long ultimoPollComandoMs = 0;
unsigned long ultimoNegadoMs = 0;
unsigned long ultimaChecagemPresencaMs = 0;

bool energiaLigada = false;
bool energiaRemota = false;
bool cartaoFisicoInserido = false;
bool cortePendente = false;
unsigned long inicioContagemCorteMs = 0;
unsigned long ultimoPiscaLedMs = 0;
bool estadoLedPisca = false;

String uidAtivo = "";
String uidBloqueadoRemoto = "";
String ultimoUidNegado = "";
int falhasConsecutivasLeitura = 0;
int falhasBloqueioRemoto = 0;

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
  energiaRemota = (uid == "REMOTO");
  cartaoFisicoInserido = fisico;
  cortePendente = false;
  uidAtivo = uid;
  uidBloqueadoRemoto = "";
  falhasBloqueioRemoto = 0;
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

void desligarEnergia(const String &motivo, bool notificarServidor = true) {
  bool estavaLigada = energiaLigada;

  digitalWrite(PINO_RELE, RELE_NIVEL_DESLIGADO);
  digitalWrite(PINO_LED_OK, LOW);

  energiaLigada = false;
  energiaRemota = false;
  cartaoFisicoInserido = false;
  cortePendente = false;
  uidAtivo = "";
  falhasConsecutivasLeitura = 0;

  if (estavaLigada) {
    // Beep curto indicando corte de energia
    digitalWrite(PINO_BUZZER, HIGH);
    delay(120);
    digitalWrite(PINO_BUZZER, LOW);
    Serial.printf("[ATUADOR] Relé DESLIGADO (D%d) -> LED desligado (%s).\n",
                  PINO_RELE, motivo.c_str());
    if (notificarServidor) {
      enviarFimSessao(motivo);
    }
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
 * Confirma ao servidor a execução de um comando remoto (POWER_ON / POWER_OFF)
 */
void confirmarComandoRemoto(const String &commandId, const String &powerState,
                            const String &note) {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0)
    return;

  HTTPClient http;
  String url = cfgServerUrl + "/api/v1/device/commands/ack";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(HTTP_TIMEOUT_MS);

  String payload = "{\"device_id\":\"" + String(DEVICE_ID) +
                   "\",\"command_id\":\"" + commandId +
                   "\",\"power_state\":\"" + powerState +
                   "\",\"note\":\"" + note + "\"}";
  int code = http.POST(payload);
  Serial.printf("[REMOTO] ACK enviado (%s -> %s, HTTP %d)\n", commandId.c_str(),
                powerState.c_str(), code);
  http.end();
}

/**
 * Consulta comandos remotos pendentes enviados pela plataforma (HTTP Polling — sem MQTT)
 * Permite ligar ou desligar o relé mesmo quando há um cartão físico encaixado.
 */
void verificarComandosRemotos() {
  if (WiFi.status() != WL_CONNECTED || cfgServerUrl.length() == 0)
    return;

  HTTPClient http;
  String url =
      cfgServerUrl + "/api/v1/device/commands?device_id=" + String(DEVICE_ID);
  http.begin(url);
  http.addHeader("X-Device-Api-Key", DEVICE_API_KEY);
  http.setTimeout(2500);

  int code = http.GET();
  if (code == 200) {
    String body = http.getString();
    DynamicJsonDocument doc(768);
    if (!deserializeJson(doc, body) && doc["data"]["has_command"] == true) {
      String cmdId = doc["data"]["command"]["id"] | "";
      String action = doc["data"]["command"]["action"] | "";
      action.toUpperCase();

      if (action == "POWER_ON") {
        Serial.println("[REMOTO] Comando POWER_ON recebido da plataforma.");
        ligarEnergia("REMOTO", false);
        confirmarComandoRemoto(cmdId, "ON", "Ligado remotamente pela plataforma");
      } else if (action == "POWER_OFF") {
        Serial.println("[REMOTO] Comando POWER_OFF recebido da plataforma.");
        // Se um cartão físico ainda estiver no leitor, bloqueia re-leitura imediata
        if (cartaoFisicoInserido && uidAtivo.length() > 0) {
          uidBloqueadoRemoto = uidAtivo;
          falhasBloqueioRemoto = 0;
        }
        desligarEnergia("comando remoto da plataforma", false);
        confirmarComandoRemoto(cmdId, "OFF", "Desligado remotamente pela plataforma");
      }
    }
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

  // 1.2. Polling leve de comandos remotos (ligar/desligar pela plataforma)
  if (!portalAtivo && WiFi.status() == WL_CONNECTED &&
      (agora - ultimoPollComandoMs >= INTERVALO_COMANDO_REMOTO_MS)) {
    ultimoPollComandoMs = agora;
    verificarComandosRemotos();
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
    // Se a sala foi desligada remotamente com um cartão ainda encaixado,
    // aguarda a retirada física do cartão antes de permitir nova leitura dele.
    if (uidBloqueadoRemoto.length() > 0 &&
        (agora - ultimaChecagemPresencaMs >= INTERVALO_CHECAGEM_PRESENCA_MS)) {
      ultimaChecagemPresencaMs = agora;
      byte bufferATQA[2];
      byte bufferSize = sizeof(bufferATQA);
      MFRC522::StatusCode wakeStatus =
          mfrc522.PICC_WakeupA(bufferATQA, &bufferSize);
      if ((wakeStatus == MFRC522::STATUS_OK ||
           wakeStatus == MFRC522::STATUS_COLLISION) &&
          mfrc522.PICC_ReadCardSerial()) {
        String uidPresente = lerUidHex();
        mfrc522.PICC_HaltA();
        mfrc522.PCD_StopCrypto1();
        if (uidPresente == uidBloqueadoRemoto) {
          falhasBloqueioRemoto = 0; // Mesmo cartão segue apoiado -> mantém desligado
        } else {
          // Outro cartão foi inserido: libera bloqueio e processa
          uidBloqueadoRemoto = "";
          falhasBloqueioRemoto = 0;
          processarAcesso(uidPresente, true);
        }
      } else {
        falhasBloqueioRemoto++;
        if (falhasBloqueioRemoto >= MAX_FALHAS_PRESENCA) {
          Serial.printf("[REMOTO] Cartão %s retirado do leitor. Leitor liberado.\n",
                        uidBloqueadoRemoto.c_str());
          uidBloqueadoRemoto = "";
          falhasBloqueioRemoto = 0;
        }
      }
    } else if (uidBloqueadoRemoto.length() == 0 &&
               mfrc522.PICC_IsNewCardPresent() &&
               mfrc522.PICC_ReadCardSerial()) {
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
