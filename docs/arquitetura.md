# ARQUITETURA DO SISTEMA — SENTRY

> **Padrão Arquitetural:** Model-View-Controller (MVC) em Arquitetura Cliente-Servidor Distribuída com Integração IoT.

---

## 1. Visão Geral da Arquitetura

O sistema SENTRY opera em uma arquitetura cliente-servidor híbrida, onde coexistem dois tipos distintos de clientes com responsabilidades e protocolos próprios:

1. **Cliente Web (Navegador):** Interface gráfica responsiva construída em HTML5, CSS3 e JavaScript puro, consumindo a API REST via JSON sobre HTTP/HTTPS para autenticação, consultas gerenciais e auditoria.
2. **Cliente Físico / IoT (Controladores ESP32):** Microcontroladores embarcados conectados a leitores RFID e fechaduras elétricas, comunicando-se diretamente com o backend via requisições HTTP REST dedicadas e autenticadas por chaves de API exclusivas.

```mermaid
graph TD
    subgraph Clientes
        WEB["Navegador Web<br>(HTML5 / CSS3 / Vanilla JS)"]
        ESP["Controlador ESP32<br>(Leitor RFID + Fechadura)"]
    end

    subgraph Servidor SENTRY (Node.js / Express - MVC)
        ROUTER["Roteadores REST<br>(/api/v1/...)"]
        MIDD["Middlewares<br>(Autenticação, Sessão, Chave de API, Erros)"]
        CTRL["Controladores<br>(AuthController, DeviceAccessController, etc.)"]
        SERV["Serviços de Domínio<br>(DeviceAuthorizationService, AuthService)"]
        MODELS["Modelos de Dados<br>(UserModel, DeviceModel, AccessPermissionModel, etc.)"]
    end

    subgraph Persistência
        DB[("Banco de Dados Relacional<br>MariaDB / MySQL ou SQLite")]
    end

    WEB -->|"Sessão Cookie / JSON"| ROUTER
    ESP -->|"X-Device-Api-Key / JSON"| ROUTER
    ROUTER --> MIDD
    MIDD --> CTRL
    CTRL --> SERV
    SERV --> MODELS
    MODELS -->|"Consultas Parametrizadas"| DB
```

---

## 2. Camadas do MVC e Responsabilidades

### 2.1. Model (Camada de Dados)
- **Localização:** `src/models/`
- **Responsabilidade:** Encapsular todo o acesso a dados e tabelas relacionais (`users`, `roles`, `rooms`, `devices`, `rfid_cards`, `access_permissions`, `access_logs`, `notifications`, `admin_audit_logs`).
- **Regras:**
  - Todas as consultas utilizam SQL parametrizado com placeholders `?` para imunidade a SQL Injection.
  - Não contém código de requisição HTTP (sem `req` ou `res`).
  - Suporta transparentemente o driver MariaDB/MySQL e o driver SQLite.

### 2.2. View (Camada de Apresentação)
- **Localização:** `public/`
- **Responsabilidade:** Renderizar as páginas no navegador e interagir com o usuário.
- **Estrutura:**
  - `login.html`: Tela de autenticação institucional com design dark glassmorphism.
  - `dashboard-admin.html`: Painel geral com indicadores, métricas, alertas e logs recentes.
  - `dashboard-user.html`: Painel individual para professores consultarem apenas o próprio histórico.
  - `users.html`: Gestão completa de contas e vinculação de cartões RFID.
  - `rooms.html`: Gestão de salas e visualização de dispositivos vinculados.
  - `devices.html`: Gestão de controladores ESP32 e geração de tokens.
  - `permissions.html`: Gestão de permissões de acesso físico por sala.

### 2.3. Controller (Camada de Controle)
- **Localização:** `src/controllers/`
- **Responsabilidade:** Receber requisições HTTP, extrair parâmetros, invocar as regras de negócio nos Services e retornar respostas JSON padronizadas através do utilitário `responseHelper.js`.

### 2.4. Services (Regras de Negócio e Domínio)
- **Localização:** `src/services/`
- **Responsabilidade:** Concentrar as regras críticas do sistema. O destaque é o `DeviceAuthorizationService`, responsável pelo fluxo completo de decisão RFID:
  1. Validação de formato da solicitação.
  2. Autenticação criptográfica da chave do ESP32.
  3. Checagem de idempotência (`request_id`).
  4. Identificação da sala a partir do dispositivo.
  5. Verificação da credencial RFID e conta do usuário.
  6. Checagem de permissão ativa na sala.
  7. Persistência da decisão e emissão de resposta explícita.

---

## 3. Diagrama do Fluxo de Decisão de Acesso RFID

```mermaid
sequenceDiagram
    autonumber
    actor Prof as Professor (Cartão RFID)
    participant ESP as ESP32 (Fechadura)
    participant API as API REST SENTRY
    participant BD as Banco de Dados

    Prof->>ESP: Aproxima o Cartão RFID no Leitor
    ESP->>ESP: Lê UID e gera request_id único
    ESP->>API: POST /api/v1/device/access-requests (com X-Device-Api-Key)
    API->>BD: 1. Consulta dispositivo e valida hash da API Key
    alt Chave de API inválida ou Dispositivo Inativo
        API-->>ESP: Retorna HTTP 401/403 - DENIED (DEVICE_NOT_AUTHENTICATED)
        ESP->>ESP: Mantém trava fechada e acende LED vermelho
    else Dispositivo Autenticado
        API->>BD: 2. Identifica a sala física vinculada ao dispositivo
        API->>BD: 3. Consulta UID do cartão e status da conta do usuário
        API->>BD: 4. Verifica se existe permissão ACTIVE para a sala
        alt Alguma validação falhou (Cartão desconhecido ou Sem Permissão)
            API->>BD: Registra log de recusa com reason_code
            API-->>ESP: Retorna HTTP 200 - DENIED (NO_ROOM_PERMISSION)
            ESP->>ESP: Mantém trava fechada e emite bipe de recusa
        else Todas as condições válidas
            API->>BD: Registra log de aprovação (ACCESS_GRANTED)
            API-->>ESP: Retorna HTTP 200 - APPROVED (ACCESS_GRANTED)
            ESP->>ESP: Aciona relé por 3 segundos (Destrava a fechadura física)
            ESP->>API: POST /api/v1/device/confirm-open (Confirmação física)
            API->>BD: Atualiza door_open_confirmed_at
        end
    end
```
