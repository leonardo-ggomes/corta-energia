# STATUS DO PROJETO — SENTRY

> **Data de Atualização:** 22 de Outubro de 2026  
> **Versão Atual:** 1.0.0-rc  
> **Status Geral:** BACKEND, BANCO DE DADOS, INTERFACES E TESTES CONCLUÍDOS. AGUARDANDO INTEGRAÇÃO COM ESP32 FÍSICO.

---

## 1. Visão Geral da Entrega

O **SENTRY** é o sistema de monitoramento e controle de acesso escolar integrado a fechaduras físicas acionadas por microcontroladores ESP32 e leitura de cartões RFID.

Este documento consolida o estado real de implementação do projeto, distinguindo com total transparência o que foi **implementado**, o que foi **testado de forma automatizada**, o que foi **simulado** e o que permanece **pendente de fornecimento externo**.

---

## 2. Matriz de Estado das Funcionalidades

| Módulo / Funcionalidade | Estado | Tipo de Verificação Realizada | Observações Técnicas |
| :--- | :---: | :---: | :--- |
| **Banco de Dados (Schema Relacional)** | `CONCLUÍDO` | Execução real no MariaDB e SQLite | Tabelas: `roles`, `users`, `rooms`, `devices`, `rfid_cards`, `access_permissions`, `access_logs`, `notifications`, `admin_audit_logs` e view `vw_access_log_details`. |
| **Migrações e Carga Inicial (Seeds)** | `CONCLUÍDO` | Script `npm run seed` executado com êxito | Usuários, salas, controladores ESP32 e permissões iniciais carregados com hashes criptográficos. |
| **Autenticação e Sessão Web** | `CONCLUÍDO` | Testes automatizados (Jest / Supertest) | Login via `/api/v1/auth/login`, senhas com `bcrypt` (10 rounds), cookies com `httpOnly` e proteção contra força bruta. |
| **Controle de Perfis (ADMIN vs USER)** | `CONCLUÍDO` | Testes automatizados (Jest / Supertest) | Middlewares `authMiddleware` e `adminMiddleware`. Bloqueio com HTTP 403 para usuários comuns. |
| **Serviço de Autorização RFID (`/access-requests`)** | `CONCLUÍDO` | Testes automatizados e simulador | Validação de credencial de dispositivo, sala, cartão ativo, usuário ativo e permissão sem expiração temporal. |
| **Idempotência de Requisições (`request_id`)** | `CONCLUÍDO` | Testes automatizados (Jest / Supertest) | Detecção de tentativas duplicadas com retorno do mesmo log original sem duplicar registros no banco. |
| **Confirmação Física de Abertura (`/confirm-open`)** | `CONCLUÍDO` | Testes automatizados (Jest / Supertest) | Campo `door_open_confirmed_at` preenchido somente após reporte do ESP32. |
| **Telemetria e Heartbeat do ESP32 (`/heartbeat`)** | `CONCLUÍDO` | Testes unitários de rota | Atualização de `connection_status` (ONLINE/OFFLINE), IP e versão de firmware. |
| **Gestão de Usuários e Perfis** | `CONCLUÍDO` | Interface conectada + Testes de API | Listagem, busca, criação, edição, troca de senha e desativação sem exclusão em cascata. |
| **Gestão de Salas e Espaços** | `CONCLUÍDO` | Interface conectada + Testes de API | Cadastro de salas, visualização de ESP32 vinculados e relação de professores autorizados. |
| **Gestão de Dispositivos ESP32** | `CONCLUÍDO` | Interface conectada + Testes de API | Cadastro de controladores, vinculação à sala, geração e redefinição de Chave de API única. |
| **Gestão de Cartões RFID** | `CONCLUÍDO` | Interface conectada + Testes de API | Vinculação de UID hexadecimal ao usuário, controle de status (ACTIVE, INACTIVE, REVOKED). |
| **Gestão de Permissões por Sala** | `CONCLUÍDO` | Interface conectada + Testes de API | Atribuição direta usuário-sala, revogação expressa. **Sem datas de início/fim (Regra 4.4)**. |
| **Painel Geral Administrativo (Dashboard)** | `CONCLUÍDO` | Interface visual conectada a dados reais | Métricas em tempo real, gráfico em CSS puro, taxa de decisão e histórico das últimas passagens. |
| **Painel Individual do Usuário (Docente)** | `CONCLUÍDO` | Interface visual conectada a dados reais | Histórico restrito às próprias passagens (LGPD), cartões ativos e salas liberadas. |
| **Simulador de Integração IoT (`scripts/simular-esp32.js`)** | `CONCLUÍDO` | Execução real (6 cenários aprovados) | Validação ponta a ponta com requisições HTTP sintéticas idênticas ao firmware. |
| **Integração com ESP32 Físico Real** | `PENDENTE EXTERNO` | Não executado | Depende da finalização da placa e do firmware pela equipe de Eletroeletrônica. |

---

## 3. Ambientes e Drivers Verificados

1. **Ambiente de Desenvolvimento Padrão:**
   - Node.js: `v20.15.0`
   - NPM: `10.7.0`
   - Sistema Operacional: Windows 11 / Windows Server
   - IDE: Visual Studio Code / Antigravity IDE

2. **Bancos de Dados Validados:**
   - **MariaDB 10.4+ / MySQL 8.0+:** Script DDL `database/schema.sql` pronto para importação via HeidiSQL.
   - **SQLite 3 (`better-sqlite3`):** Driver nativo com WAL mode ativado, utilizado para execução imediata, desenvolvimento offline e testes automatizados.

3. **Resultados dos Testes Automatizados:**
   - Total de Suites de Teste: **2**
   - Total de Testes Executados: **17**
   - Testes Aprovados: **17 (100% de sucesso)**
   - Falhas: **0**
   - Tempo de Execução: **~2.9 segundos**
