# CONTRATO DE INTEGRAÇÃO — ESP32 & BACKEND SENTRY

> **Público-Alvo:** Equipe de Eletroeletrônica (Firmware ESP32) e Equipe de Desenvolvimento de Sistemas (DEV).  
> **Versão do Contrato:** 1.0  
> **Status:** Proposta de Integração Aprovada por DEV (Aguardando homologação com hardware real).

---

## 1. Princípios de Segurança e Comportamento Físico

1. **Autorização Centralizada no Backend:** O ESP32 **nunca** decide autonomamente se uma porta deve ser destravada. Toda decisão reside no servidor SENTRY.
2. **Determinação da Sala pelo Dispositivo:** A sala associada é obtida pelo cadastro do `device_id` no banco de dados. O ESP32 não deve enviar nomes arbitrários de sala.
3. **Comportamento Seguro em Falhas (Fail-Secure / Fail-Closed):**
   - Em caso de timeout de rede, perda de sinal Wi-Fi, erro HTTP 5xx ou resposta malformada, o ESP32 **NÃO DEVE** acionar a fechadura sob hipótese alguma.
   - A trava física só pode ser liberada mediante recebimento de uma resposta HTTP 200 contendo explicitamente `"decision": "APPROVED"`.
4. **Idempotência e Rastreabilidade:** Cada aproximação do cartão RFID deve gerar um `request_id` exclusivo (UUID v4 ou timestamp com identificador local) para evitar repetições indesejadas e garantir auditoria.

---

## 2. Autenticação do Microcontrolador ESP32

Cada dispositivo possui uma Chave de API única gerada no momento de seu cadastro no painel SENTRY.

O ESP32 deve obrigatoriamente enviar essa chave no cabeçalho HTTP:

```http
X-Device-Api-Key: sentry_esp32_secret_token_lab_a_2026
```

> **Aviso de Segurança:** Requisições sem este cabeçalho ou com chaves divergentes receberão `HTTP 401 Unauthorized` e a tentativa será registrada no painel com alerta crítico de segurança.

---

## 3. Endpoints da API para o ESP32

### 3.1. Solicitação de Acesso por RFID

- **Rota:** `POST /api/v1/device/access-requests`
- **Cabeçalhos:**
  - `Content-Type: application/json`
  - `X-Device-Api-Key: <CHAVE_DE_API_DO_DISPOSITIVO>`

#### Exemplo de Requisição (JSON Enviado pelo ESP32)

```json
{
  "device_id": "ESP32-ELETRO-A",
  "rfid_uid": "00A1B2C3D4",
  "request_id": "ESP32-A-1729598400-001"
}
```

| Campo | Tipo | Obrigatório | Descrição |
| :--- | :--- | :---: | :--- |
| `device_id` | String | Sim | Identificador exclusivo gravado no firmware (ex: `ESP32-ELETRO-A`). |
| `rfid_uid` | String | Sim | UID hexadecimal lido do cartão RFID (sem hífens ou espaços). |
| `request_id` | String | Sim | Identificador único da tentativa para idempotência e auditoria. |

---

#### Respostas do Servidor

##### Acesso Autorizado (Aprovação Válida)
- **Status HTTP:** `200 OK`
- **Ação do Firmware:** Ligar o relé por 3 a 5 segundos e emitir bipe curto / LED verde. Em seguida, enviar confirmação física para o endpoint `/confirm-open`.

```json
{
  "decision": "APPROVED",
  "request_id": "ESP32-A-1729598400-001",
  "reason_code": "ACCESS_GRANTED",
  "log_id": 142
}
```

##### Acesso Negado (Recusa Explícita)
- **Status HTTP:** `200 OK` (ou `403 Forbidden` dependendo da violação de estado)
- **Ação do Firmware:** **Manter fechadura travada**, acender LED vermelho e emitir bipe longo de recusa.

```json
{
  "decision": "DENIED",
  "request_id": "ESP32-A-1729598400-001",
  "reason_code": "NO_ROOM_PERMISSION",
  "log_id": 143
}
```

---

### 3.2. Catálogo de Códigos de Motivo (`reason_code`)

| Código | Decisão | Significado Físico / Administrativo |
| :--- | :---: | :--- |
| `ACCESS_GRANTED` | `APPROVED` | Usuário ativo, cartão ativo e permissão vigente na sala. **Liberar trava**. |
| `NO_ROOM_PERMISSION` | `DENIED` | Usuário possui crachá cadastrado, mas **não tem autorização** para esta sala específica. |
| `UNKNOWN_CARD` | `DENIED` | Cartão RFID não cadastrado na base de dados da instituição. |
| `CARD_INACTIVE` | `DENIED` | Cartão foi desativado, marcado como perdido ou revogado. |
| `USER_INACTIVE` | `DENIED` | A conta institucional do professor ou servidor está desativada. |
| `DEVICE_NOT_AUTHENTICATED` | `DENIED` | Chave de API enviada pelo ESP32 está incorreta ou ausente (`HTTP 401`). |
| `DEVICE_INACTIVE` | `DENIED` | O controlador ESP32 está marcado como desativado ou em manutenção (`HTTP 403`). |
| `ROOM_INACTIVE` | `DENIED` | A sala física vinculada está desativada para uso institucional (`HTTP 403`). |
| `MALFORMED_REQUEST` | `DENIED` | JSON recebido com campos ausentes ou formato inválido (`HTTP 400`). |
| `INTERNAL_SERVER_ERROR` | `ERROR` | Falha temporária no banco ou servidor. **Não abrir por segurança** (`HTTP 500`). |

---

### 3.3. Confirmação Física de Abertura

Após acionar efetivamente o pino do relé que controla a solenoide, o ESP32 deve reportar o sucesso do acionamento físico para preenchimento da coluna `door_open_confirmed_at`:

- **Rota:** `POST /api/v1/device/confirm-open`
- **Cabeçalhos:**
  - `Content-Type: application/json`
  - `X-Device-Api-Key: <CHAVE_DE_API_DO_DISPOSITIVO>`

```json
{
  "device_id": "ESP32-ELETRO-A",
  "request_id": "ESP32-A-1729598400-001"
}
```

- **Resposta Esperada:** `HTTP 200 OK`

---

### 3.4. Telemetria e Heartbeat Periódico

Para que o painel administrativo exiba o status de conectividade em tempo real (`ONLINE` ou `OFFLINE`), o ESP32 deve enviar um pacote a cada 60 segundos:

- **Rota:** `POST /api/v1/device/heartbeat`
- **Payload:**

```json
{
  "device_id": "ESP32-ELETRO-A",
  "firmware_version": "1.0.0"
}
```

---

## 4. Exemplo de Código para o Firmware (Arduino C++)

Abaixo, fornecemos um modelo de referência pronto para teste na IDE do Arduino:

```cpp
#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>

const char* ssid = "WIFI_SENAI_IOT";
const char* password = "SENHA_WIFI_AQUI";

const char* serverUrl = "http://192.168.1.100:3000/api/v1/device/access-requests";
const char* deviceId = "ESP32-ELETRO-A";
const char* apiKey = "sentry_esp32_secret_token_lab_a_2026";

const int PINO_RELE = 26;   // Pino ligado ao relé da fechadura
const int PINO_LED_OK = 32; // LED Verde (Aprovado)
const int PINO_LED_ERRO = 33; // LED Vermelho (Negado)

void setup() {
  Serial.begin(115200);
  pinMode(PINO_RELE, OUTPUT);
  pinMode(PINO_LED_OK, OUTPUT);
  pinMode(PINO_LED_ERRO, OUTPUT);

  digitalWrite(PINO_RELE, LOW); // Garante fechadura travada na inicialização

  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println("\nWi-Fi Conectado!");
}

void processarCartaoRFID(String uidLido) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("Erro: Sem conexão Wi-Fi. Não autorizando abertura.");
    sinalizarNegado();
    return;
  }

  HTTPClient http;
  http.begin(serverUrl);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Api-Key", apiKey);
  http.setTimeout(3000); // Timeout máximo de 3 segundos

  String requestId = String(deviceId) + "-" + String(millis());

  StaticJsonDocument<200> doc;
  doc["device_id"] = deviceId;
  doc["rfid_uid"] = uidLido;
  doc["request_id"] = requestId;

  String requestBody;
  serializeJson(doc, requestBody);

  int httpCode = http.POST(requestBody);

  if (httpCode == 200) {
    String response = http.getString();
    StaticJsonDocument<300> resDoc;
    deserializeJson(resDoc, response);

    const char* decision = resDoc["decision"];
    const char* reason = resDoc["reason_code"];

    if (decision != NULL && strcmp(decision, "APPROVED") == 0) {
      Serial.printf("ACESSO APROVADO! Motivo: %s\n", reason);
      acionarFechadura();
    } else {
      Serial.printf("ACESSO NEGADO! Motivo: %s\n", reason);
      sinalizarNegado();
    }
  } else {
    Serial.printf("FALHA DE COMUNICAÇÃO (HTTP %d). Mantendo travada por segurança.\n", httpCode);
    sinalizarNegado();
  }

  http.end();
}

void acionarFechadura() {
  digitalWrite(PINO_LED_OK, HIGH);
  digitalWrite(PINO_RELE, HIGH); // Destrava a fechadura física
  delay(3000); // Mantém aberto por 3 segundos
  digitalWrite(PINO_RELE, LOW);  // Trava novamente
  digitalWrite(PINO_LED_OK, LOW);
}

void sinalizarNegado() {
  digitalWrite(PINO_LED_ERRO, HIGH);
  delay(1500);
  digitalWrite(PINO_LED_ERRO, LOW);
}

void loop() {
  // Chamado quando o leitor RFID detecta um cartão físico
}
```
