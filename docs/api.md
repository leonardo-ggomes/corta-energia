# ESPECIFICAÇÃO DA API REST (v1) — SENTRY

> **Base URL:** `http://localhost:3000/api/v1`  
> **Formato de Troca:** `application/json; charset=utf-8`  
> **Autenticação Web:** Sessão segura via cookie `sentry.sid` (`httpOnly`)  
> **Autenticação IoT:** Header `X-Device-Api-Key: <TOKEN>`

---

## 1. Endpoints de Autenticação Web (`/auth`)

### 1.1. Realizar Login
- **Método / Rota:** `POST /api/v1/auth/login`
- **Acesso:** Público
- **Corpo da Requisição:**
  ```json
  {
    "email": "admin@sentry.senai.br",
    "password": "senha_do_usuario"
  }
  ```
- **Resposta Sucesso (HTTP 200):**
  ```json
  {
    "success": true,
    "message": "Login realizado com sucesso.",
    "data": {
      "user": {
        "id": 1,
        "name": "Administrador do Sistema",
        "email": "admin@sentry.senai.br",
        "job_title": "COORDENADOR",
        "role_name": "ADMIN"
      }
    }
  }
  ```
- **Erros Possíveis:** `400 Bad Request` (campos faltantes), `401 Unauthorized` (credenciais inválidas), `403 Forbidden` (conta inativa).

---

### 1.2. Encerrar Sessão (Logout)
- **Método / Rota:** `POST /api/v1/auth/logout`
- **Acesso:** Autenticado
- **Resposta Sucesso (HTTP 200):** Cookie destruído e sessão invalidada.

---

### 1.3. Consultar Usuário Autenticado
- **Método / Rota:** `GET /api/v1/auth/me`
- **Acesso:** Autenticado
- **Resposta Sucesso (HTTP 200):** Retorna os dados seguros do usuário logado na sessão atual.

---

## 2. Endpoints de Integração IoT / ESP32 (`/device`)

### 2.1. Solicitação de Acesso RFID (Contrato Principal)
- **Método / Rota:** `POST /api/v1/device/access-requests`
- **Acesso:** Dispositivo ESP32 autenticado via header `X-Device-Api-Key`
- **Payload:**
  ```json
  {
    "device_id": "ESP32-ELETRO-A",
    "rfid_uid": "00A1B2C3D4",
    "request_id": "REQ-ESP32-1729598400000"
  }
  ```
- **Resposta Aprovada (HTTP 200):**
  ```json
  {
    "decision": "APPROVED",
    "request_id": "REQ-ESP32-1729598400000",
    "reason_code": "ACCESS_GRANTED",
    "log_id": 150
  }
  ```
- **Resposta Recusada (HTTP 200):**
  ```json
  {
    "decision": "DENIED",
    "request_id": "REQ-ESP32-1729598400000",
    "reason_code": "NO_ROOM_PERMISSION",
    "log_id": 151
  }
  ```
- **Respostas de Erro:**
  - `400 Bad Request`: `MALFORMED_REQUEST`
  - `401 Unauthorized`: `DEVICE_NOT_AUTHENTICATED`
  - `403 Forbidden`: `DEVICE_INACTIVE` ou `ROOM_INACTIVE`
  - `404 Not Found`: `DEVICE_NOT_FOUND`
  - `500 Server Error`: `INTERNAL_SERVER_ERROR` (fail-closed, nunca abre a trava)

---

### 2.2. Confirmação Física de Abertura
- **Método / Rota:** `POST /api/v1/device/confirm-open`
- **Acesso:** Dispositivo ESP32 autenticado
- **Payload:** `{"device_id": "ESP32-ELETRO-A", "request_id": "REQ-ESP32-..."}`
- **Resposta Sucesso (HTTP 200):** `{"success": true, "data": {"confirmed": true}}`

---

### 2.3. Heartbeat e Telemetria do Microcontrolador
- **Método / Rota:** `POST /api/v1/device/heartbeat`
- **Payload:** `{"device_id": "ESP32-ELETRO-A", "firmware_version": "1.0.0"}`
- **Resposta Sucesso (HTTP 200):** Atualiza o status `ONLINE`, IP de origem e horário do último batimento.

---

## 3. Endpoints Administrativos (`ADMIN`)

| Rota | Método | Descrição |
| :--- | :---: | :--- |
| `/api/v1/users` | `GET` | Lista usuários com filtros (`search`, `status`, `role_id`). |
| `/api/v1/users` | `POST` | Cadastra novo usuário institucional. |
| `/api/v1/users/:id` | `GET` | Retorna dados completos, crachás e permissões do usuário. |
| `/api/v1/users/:id` | `PUT` | Atualiza dados cadastrais e senha opcional. |
| `/api/v1/users/:id/status` | `PATCH` | Alterna status da conta entre `ACTIVE` e `INACTIVE`. |
| `/api/v1/rooms` | `GET` | Lista salas com contagem de ESP32 e professores autorizados. |
| `/api/v1/rooms` | `POST` | Cria nova sala escolar. |
| `/api/v1/rooms/:id` | `PUT` | Edita dados da sala. |
| `/api/v1/rooms/:id/status` | `PATCH` | Alterna status da sala entre `ACTIVE` e `INACTIVE`. |
| `/api/v1/devices` | `GET` | Lista controladores com status de conectividade. |
| `/api/v1/devices` | `POST` | Cadastra ESP32 e **retorna chave de API única**. |
| `/api/v1/devices/:id/regenerate-key` | `POST` | Redefine chave de API e retorna novo token. |
| `/api/v1/cards` | `GET` | Lista cartões RFID cadastrados. |
| `/api/v1/cards` | `POST` | Vincula novo UID hexadecimal a um usuário. |
| `/api/v1/cards/:id/status` | `PATCH` | Atualiza situação (`ACTIVE`, `INACTIVE`, `LOST`, `REVOKED`). |
| `/api/v1/permissions` | `GET` | Lista permissões usuário-sala. |
| `/api/v1/permissions` | `POST` | Concede acesso sem expiração temporal. |
| `/api/v1/permissions/:id` | `DELETE`| Revoga permissão expressamente. |
| `/api/v1/access-logs` | `GET` | Histórico geral com filtros avançados. |
| `/api/v1/dashboard/admin` | `GET` | Métricas consolidadas, contadores e gráficos. |
| `/api/v1/notifications` | `GET` | Lista notificações e alertas de desconexão. |

---

## 4. Endpoints do Usuário Comum (`USER`)

| Rota | Método | Descrição |
| :--- | :---: | :--- |
| `/api/v1/access-logs/my` | `GET` | Lista exclusivamente o próprio histórico do usuário logado na sessão (Proteção LGPD). |
| `/api/v1/dashboard/user` | `GET` | Retorna contadores pessoais, cartões ativos e salas liberadas. |
