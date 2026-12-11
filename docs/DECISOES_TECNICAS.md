# REGISTRO DE DECISÕES TÉCNICAS (ADR) — SENTRY

> **Objetivo:** Registrar e justificar as decisões de arquitetura, padrões adotados, impactos no projeto e procedimentos para futuras alterações, orientando os estudantes do SENAI e os avaliadores técnicos da banca de TCC.

---

## Decisão 01: Driver de Banco de Dados Duplo (MariaDB / MySQL e SQLite Fallback)

- **Contexto:** A especificação oficial exige MariaDB como banco de referência institucional. No entanto, em estações de trabalho educacionais dos estudantes do SENAI, nem sempre um serviço MariaDB ou MySQL está ativo em segundo plano durante a programação ou execução de testes unitários.
- **Decisão:** O adaptador `src/config/db.js` foi construído com suporte transparente a dois drivers através de interface assíncrona idêntica (`query`, `get`, `run`, `exec`):
  1. **MariaDB 10.4+ / MySQL 8.0+** via `mysql2/promise` com pool de conexões (modo produção/HeidiSQL).
  2. **SQLite 3** via `better-sqlite3` com WAL mode (modo desenvolvimento local e testes automatizados sem dependência externa).
- **Impacto:** O projeto inicia imediatamente em qualquer máquina Windows sem exigir instalação prévia de banco, ao mesmo tempo em que mantém 100% de conformidade com o script SQL relacional corporativo para a banca.

---

## Decisão 02: Interface Front-end em HTML5, CSS3 e JavaScript Puro

- **Contexto:** A Seção 5 do regulamento proíbe frameworks pesados (React, Vue, Angular) e bibliotecas de estilização (Bootstrap, Tailwind CSS).
- **Decisão:** Construção de uma biblioteca de componentes própria utilizando variáveis CSS modernas (`--bg-base`, `--primary`, `--border-card`), glassmorphism nativo (`backdrop-filter: blur`), grid responsivo e manipulação direta de DOM em JavaScript puro assíncrono (`fetch` modular em `public/js/api.js`).
- **Impacto:** Código limpo, sem dependências de compilação ou bundlers (Webpack/Vite), de fácil leitura para alunos iniciantes e com estética premium de alta performance.

---

## Decisão 03: Modelo de Permissões Indeterminado (Sem Expiração Temporal)

- **Contexto:** A Seção 4.4 do Master Prompt estabeleceu: *"Não implemente datas de início ou término de validade das permissões. Não crie campos valid_from ou valid_until."*
- **Decisão:** A tabela `access_permissions` possui apenas as colunas `user_id`, `room_id`, `status` (`ACTIVE` ou `REVOKED`) e `granted_by_user_id`. Uma permissão só deixa de valer se for expressamente revogada pela coordenação.
- **Impacto:** Simplificação das regras de autorização no backend, eliminando checagens de fuso horário ou agendamentos periódicos e evitando revogações indesejadas de professores durante o ano letivo.

---

## Decisão 04: Autenticação de Dispositivos por Hash SHA-256 (API Key)

- **Contexto:** Não é seguro confiar apenas no campo `device_id` enviado no corpo JSON da requisição, pois qualquer pessoa na rede poderia falsificar uma requisição e forjar a identidade do ESP32.
- **Decisão:** Cada ESP32 recebe um token aleatório gerado pelo servidor (`sentry_esp32_...`). O servidor armazena apenas o hash criptográfico SHA-256 do token na coluna `devices.api_key_hash`. Na requisição, a comparação é feita via `crypto.timingSafeEqual` contra ataques de temporização.
- **Impacto:** Mesmo que um invasor descubra o `device_id` de uma fechadura, não conseguirá acionar a abertura sem a chave de API correspondente.

---

## Decisão 05: Idempotência de Requisições via `request_id`

- **Contexto:** Em redes Wi-Fi institucionais com instabilidade, o ESP32 pode reenviar uma requisição caso não receba o ACK a tempo, gerando múltiplos logs no banco para uma única passagem de cartão.
- **Decisão:** O campo `request_id` na tabela `access_logs` é único (`UNIQUE`). Se o backend recebe uma solicitação com um `request_id` já existente, retorna a mesma decisão já tomada com o atributo `"is_repeat": true`, sem duplicar o histórico.
- **Impacto:** Integridade auditável dos relatórios administrativos e imunidade a replay attacks acidentais.

---

## Decisão 06: Distinção entre Conexão e Estado Físico da Porta

- **Contexto:** A Seção 10.4 determina: *"Não confunda desconexão do ESP32 com estado físico de porta aberta ou fechada. Não afirme que uma porta abriu fisicamente apenas porque o backend aprovou o acesso."*
- **Decisão:**
  - O estado de conectividade é tratado pelo campo `devices.connection_status` (`ONLINE` / `OFFLINE`), alimentado por batimentos periódicos (`/heartbeat`).
  - A autorização lógica é registrada como `decision = 'APPROVED'`.
  - A confirmação física de abertura depende de chamada explícita enviada pelo hardware ao endpoint `/confirm-open`, preenchendo o campo `door_open_confirmed_at`.
- **Impacto:** Relatórios precisos e confiabilidade operacional frente a falhas mecânicas ou quedas de energia.

---

## Decisão 07: Preservação Histórica e Exclusão Lógica

- **Contexto:** Se uma conta de usuário ou cartão fosse deletado com `CASCADE`, todo o histórico de quem entrou nas salas nos últimos meses seria perdido.
- **Decisão:** Desativação lógica com campos `status = 'INACTIVE'` ou `status = 'REVOKED'`, mantendo integridade referencial com `ON DELETE SET NULL` ou `RESTRICT` nas tabelas de logs.
- **Impacto:** Auditoria permanente preservada em conformidade com as boas práticas de segurança institucional.
