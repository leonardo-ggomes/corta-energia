# DICIONÁRIO DE DADOS E MODELAGEM RELACIONAL — SENTRY

> **Banco de Dados:** `sentry_db`  
> **SGBD Referência:** MariaDB 10.4+ / MySQL 8.0+ / SQLite 3 (Fallback)  
> **Charset e Collate:** `utf8mb4` / `utf8mb4_unicode_ci`

---

## 1. Diagrama Entidade-Relacionamento (DER)

```mermaid
erDiagram
    roles ||--o{ users : "possui"
    users ||--o{ rfid_cards : "possui"
    users ||--o{ access_permissions : "recebe"
    rooms ||--o{ access_permissions : "vincula"
    rooms ||--o{ devices : "abriga"
    devices ||--o{ access_logs : "origina"
    rooms ||--o{ access_logs : "registra_em"
    users ||--o{ access_logs : "identificado_em"
    rfid_cards ||--o{ access_logs : "utilizado_em"
    devices ||--o{ notifications : "alerta"
    users ||--o{ admin_audit_logs : "executa"

    roles {
        int id PK
        varchar name UK
        varchar description
    }

    users {
        int id PK
        int role_id FK
        varchar name
        varchar email UK
        varchar password_hash
        varchar job_title
        varchar institutional_id UK
        varchar status
    }

    rooms {
        int id PK
        varchar room_code UK
        varchar name
        varchar block
        varchar status
    }

    devices {
        int id PK
        varchar device_id UK
        varchar name
        int room_id FK
        varchar api_key_hash
        varchar status
        varchar connection_status
        datetime last_heartbeat_at
    }

    rfid_cards {
        int id PK
        int user_id FK
        varchar rfid_uid UK
        varchar label
        varchar status
    }

    access_permissions {
        int id PK
        int user_id FK
        int room_id FK
        varchar status
        int granted_by_user_id FK
    }

    access_logs {
        int id PK
        varchar request_id UK
        int device_id FK
        int room_id FK
        int user_id FK
        int card_id FK
        varchar decision
        varchar reason_code
        datetime door_open_confirmed_at
    }
```

---

## 2. Dicionário de Tabelas

### 2.1. Tabela `roles` (Perfis de Acesso Web)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária do perfil |
| `name` | VARCHAR(30) | Não | — | Nome único do perfil (`ADMIN` ou `USER`) |
| `description` | VARCHAR(255) | Sim | NULL | Descrição das prerrogativas de acesso |
| `created_at` | DATETIME | Sim | CURRENT_TIMESTAMP | Data de cadastro |

---

### 2.2. Tabela `users` (Usuários do Sistema)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária do usuário |
| `role_id` | INT | Não | — | FK referenciando `roles(id)` |
| `name` | VARCHAR(120) | Não | — | Nome completo do usuário |
| `email` | VARCHAR(120) | Não | — | E-mail institucional único para login |
| `password_hash`| VARCHAR(255) | Não | — | Hash da senha gerado com bcrypt (10 rounds) |
| `job_title` | VARCHAR(80) | Sim | 'PROFESSOR' | Cargo ou função (ex: PROFESSOR, COORDENADOR) |
| `institutional_id` | VARCHAR(50) | Sim | NULL | Matrícula ou crachá institucional único |
| `status` | VARCHAR(20) | Sim | 'ACTIVE' | Situação da conta (`ACTIVE` ou `INACTIVE`) |
| `avatar_url` | VARCHAR(255) | Sim | NULL | URL para foto de perfil |
| `created_at` | DATETIME | Sim | CURRENT_TIMESTAMP | Data de criação |
| `updated_at` | DATETIME | Sim | CURRENT_TIMESTAMP | Data de última atualização cadastral |

---

### 2.3. Tabela `rooms` (Salas e Espaços Físicos)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária da sala |
| `room_code` | VARCHAR(50) | Não | — | Código único da sala (ex: `LAB-ELETRO-A`) |
| `name` | VARCHAR(100) | Não | — | Nome amigável de exibição |
| `block` | VARCHAR(50) | Sim | NULL | Bloco predial ou setor da instituição |
| `description`| TEXT | Sim | NULL | Detalhes sobre bancadas, computadores, etc. |
| `status` | VARCHAR(20) | Sim | 'ACTIVE' | Situação da sala (`ACTIVE` ou `INACTIVE`) |

---

### 2.4. Tabela `devices` (Controladores ESP32)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária do controlador |
| `device_id` | VARCHAR(64) | Não | — | Identificador exclusivo gravado no firmware |
| `name` | VARCHAR(100) | Não | — | Nome identificador amigável |
| `room_id` | INT | Não | — | FK referenciando `rooms(id)` vinculada |
| `api_key_hash`| VARCHAR(255) | Não | — | Hash SHA-256 da chave de API do dispositivo |
| `status` | VARCHAR(20) | Sim | 'ACTIVE' | Situação (`ACTIVE`, `INACTIVE` ou `MAINTENANCE`) |
| `connection_status` | VARCHAR(20) | Sim | 'OFFLINE' | Conectividade recente (`ONLINE` ou `OFFLINE`) |
| `last_heartbeat_at` | DATETIME | Sim | NULL | Horário da última telemetria recebida |
| `firmware_version` | VARCHAR(50) | Sim | '1.0.0' | Versão do software embarcado |
| `ip_address` | VARCHAR(45) | Sim | NULL | Último endereço IP reportado pelo ESP32 |

---

### 2.5. Tabela `rfid_cards` (Cartões e Crachás RFID)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária do cartão |
| `user_id` | INT | Não | — | FK referenciando o usuário proprietário |
| `rfid_uid` | VARCHAR(64) | Não | — | UID hexadecimal maiúsculo com zeros à esquerda |
| `label` | VARCHAR(100) | Sim | NULL | Rótulo (ex: "Crachá Titular José") |
| `status` | VARCHAR(20) | Sim | 'ACTIVE' | Situação (`ACTIVE`, `INACTIVE`, `LOST`, `REVOKED`) |

---

### 2.6. Tabela `access_permissions` (Permissões Físicas por Sala)
> **Atenção:** Em conformidade com a Seção 4.4, não existem campos de data limite (`valid_from`/`valid_until`).

| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária da permissão |
| `user_id` | INT | Não | — | FK referenciando `users(id)` |
| `room_id` | INT | Não | — | FK referenciando `rooms(id)` |
| `status` | VARCHAR(20) | Sim | 'ACTIVE' | Situação (`ACTIVE` ou `REVOKED`) |
| `granted_by_user_id` | INT | Sim | NULL | FK referenciando o administrador concedente |

---

### 2.7. Tabela `access_logs` (Histórico de Tentativas)
| Campo | Tipo | Nulo | Padrão | Descrição |
| :--- | :--- | :---: | :---: | :--- |
| `id` | INT | Não | AUTO_INC | Chave primária do log |
| `request_id` | VARCHAR(128) | Não | — | UUID exclusivo da tentativa (Idempotência) |
| `device_id` | INT | Sim | NULL | FK referenciando o ESP32 (se identificado) |
| `room_id` | INT | Sim | NULL | FK referenciando a sala no momento da tentativa |
| `user_id` | INT | Sim | NULL | FK referenciando o usuário identificado |
| `card_id` | INT | Sim | NULL | FK referenciando o cartão utilizado |
| `device_code_received` | VARCHAR(64) | Não | — | Identificador de hardware bruto recebido |
| `rfid_uid_received` | VARCHAR(64) | Não | — | UID RFID recebido bruto |
| `decision` | VARCHAR(20) | Não | — | Decisão emitida (`APPROVED`, `DENIED`, `ERROR`) |
| `reason_code` | VARCHAR(50) | Não | — | Código do motivo (ex: `ACCESS_GRANTED`) |
| `door_open_confirmed_at`| DATETIME | Sim | NULL | Preenchido apenas após confirmação física |
| `created_at` | DATETIME | Sim | CURRENT_TIMESTAMP | Horário registrado pelo servidor |

---

## 3. Visão SQL `vw_access_log_details`

Visão otimizada para listagem e auditoria rápida nos painéis, combinando registros com nomes de usuários, salas e controladores:

```sql
SELECT 
    al.id AS log_id,
    al.request_id,
    al.created_at AS event_time,
    al.decision,
    al.reason_code,
    al.rfid_uid_received,
    al.device_code_received,
    al.door_open_confirmed_at,
    r.room_code,
    r.name AS room_name,
    d.device_id AS registered_device_code,
    d.name AS device_name,
    u.name AS user_name,
    u.email AS user_email,
    c.label AS card_label
FROM access_logs al
LEFT JOIN devices d ON al.device_id = d.id
LEFT JOIN rooms r ON al.room_id = r.id
LEFT JOIN users u ON al.user_id = u.id
LEFT JOIN rfid_cards c ON al.card_id = c.id;
```
