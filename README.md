# 🛡️ SENTRY — SISTEMA DE CONTROLE DE ACESSO IOT E MONITORAMENTO ESCOLAR

> **Projeto de Conclusão de Curso (TCC) — SENAI**  
> **Curso:** Técnico em Desenvolvimento de Sistemas integrado com Eletroeletrônica  
> **Tecnologias:** Node.js, Express, MariaDB / MySQL, SQLite, HTML5, CSS3, JavaScript Puro e ESP32 (RFID).

---

## 1. Sobre o SENTRY

O **SENTRY** é uma solução completa para gestão, autorização e monitoramento do acesso físico às salas de uma instituição de ensino.

O sistema integra fechaduras controladas por microcontroladores **ESP32** equipados com leitores de cartões **RFID** a um backend centralizado em **Node.js/Express**. Quando um crachá é aproximado do leitor:

1. O ESP32 lê o UID do cartão e envia uma requisição `POST /api/v1/device/access-requests` para a API REST.
2. O backend autentica a chave do dispositivo via hash SHA-256 e identifica a sala física associada.
3. O backend verifica no banco de dados se o cartão e o usuário estão ativos e se há permissão vigente para aquela sala.
4. O backend registra a tentativa em `access_logs` e devolve uma decisão explícita (`APPROVED` ou `DENIED`).
5. O ESP32 interpreta a resposta e somente aciona o relé da fechadura se a aprovação for válida.
6. Em caso de queda de rede, timeout ou erro no banco, o sistema opera em modo **fail-secure** (mantém a porta travada).

---

## 2. Tecnologias Utilizadas

- **Front-end:** HTML5 semântico, CSS3 com design system dark glassmorphism (sem frameworks como Bootstrap ou Tailwind) e JavaScript puro assíncrono.
- **Backend:** Node.js com Express.js seguindo rigorosamente a arquitetura **Model-View-Controller (MVC)**.
- **Banco de Dados:** **MariaDB 10.4+ / MySQL 8.0+** como SGBD oficial de produção (com suporte nativo a SQLite 3 via `better-sqlite3` para desenvolvimento local offline e testes automatizados imediatos).
- **Segurança:** Hashes de senha com `bcrypt` (10 rounds), autenticação de controladores por hash SHA-256 (`timingSafeEqual`), proteção de sessão via cookies `httpOnly`, idempotência por `request_id` e isolamento de logs conforme a LGPD.
- **Testes:** Suites de teste automatizadas com **Jest** e **Supertest**.

---

## 3. Pré-Requisitos de Ambiente

- **Sistema Operacional:** Windows 10/11 ou Linux.
- **Node.js:** Versão 18.x ou superior (Recomendado: `v20.x`).
- **NPM:** Versão 9.x ou superior.
- **HeidiSQL:** Para gerenciamento visual do banco de dados MariaDB/MySQL (opcional para desenvolvimento local rápido via SQLite).

---

## 4. Instalação e Execução Rápida (Passo a Passo)

### Passo 1: Clonar ou abrir o diretório do projeto no terminal
```bash
cd "c:\Users\49084375807\Downloads\TCC - ELETRODEV IOT"
```

### Passo 2: Instalar as dependências do projeto
```bash
npm install
```

### Passo 3: Criar as tabelas e carregar dados de teste
O comando abaixo aplica o esquema relacional e popula os dados iniciais de demonstração (usuários, salas, ESP32 e permissões):
```bash
npm run seed
```

### Passo 4: Iniciar o servidor SENTRY
```bash
npm start
```
> O servidor iniciará em: **`http://localhost:3000`**

---

## 5. Credenciais de Demonstração para Testes

| Perfil | E-mail | Senha | Prerrogativas de Acesso |
| :--- | :--- | :--- | :--- |
| **Coordenação (ADMIN)** | `admin@sentry.senai.br` | `admin123` | Acesso completo ao painel administrativo, gestão de usuários, salas, ESP32, permissões e histórico global. |
| **Docente (USER)** | `jose.oliveira@sentry.senai.br` | `senha123` | Acesso restrito ao próprio histórico de passagens pelas portas e salas liberadas (Conforme LGPD). |
| **Docente (USER)** | `ronaldo.garcia@sentry.senai.br` | `senha123` | Usuário com permissão apenas para a sala Coordenação Pedagógica. |
| **Conta Inativa** | `carlos.inativo@sentry.senai.br` | `senha123` | Utilizada para validar o bloqueio automático de acesso (`USER_INACTIVE`). |

### Chave de API de Teste dos Controladores ESP32:
- Dispositivo: `ESP32-ELETRO-A` (Sala Lab Eletro A)
- Chave de API (Token): `sentry_esp32_secret_token_lab_a_2026`

---

## 6. Como Executar os Testes Automatizados

O SENTRY possui uma suite completa de testes cobrindo todas as 17 regras críticas do sistema (login, autorização RFID, bloqueio por perfil, cartões revogados, etc.):

```bash
npm test
```

---

## 7. Como Executar o Simulador de Hardware ESP32

Para validar o fluxo de ponta a ponta sem necessidade do microcontrolador físico no momento:

1. Certifique-se de que o servidor está rodando em um terminal (`npm start`).
2. Em outro terminal, execute o simulador:
```bash
npm run simulate
```
> O simulador executará 6 cenários reais (Aprovação, Sem Permissão, Cartão Desconhecido, Cartão Revogado, Usuário Inativo e Tentativa de Dispositivo Não Autenticado) e exibirá os resultados detalhados no console.

---

## 8. Configuração com MariaDB / MySQL via HeidiSQL

Caso queira utilizar o MariaDB local em vez do SQLite:

1. Abra o **HeidiSQL**, conecte-se ao seu servidor local (Host: `127.0.0.1`, Porta: `3306`, Usuário: `root`).
2. Clique em **Arquivo > Carregar arquivo SQL...** e selecione `database/schema.sql`.
3. Pressione `F9` para executar o script e criar o banco `sentry_db` e todas as tabelas e views.
4. Em seguida, carregue e execute o arquivo `database/seeds.sql`.
5. Edite o arquivo `.env` do projeto para apontar para o MariaDB:
   ```env
   DB_TYPE=mysql
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=sua_senha
   DB_NAME=sentry_db
   ```
6. Reinicie a aplicação (`npm start`).

---

## 9. Estrutura de Diretórios do Projeto

```text
sentry/
├── public/                       # Front-end estático (HTML5, CSS3, JS Puro)
│   ├── index.html                # Roteador de sessão inicial
│   ├── login.html                # Tela de autenticação institucional
│   ├── dashboard-admin.html      # Painel administrativo geral
│   ├── dashboard-user.html       # Painel individual do docente (LGPD)
│   ├── users.html                # Gestão de usuários e cartões
│   ├── rooms.html                # Gestão de salas e controladores
│   ├── devices.html              # Gestão de ESP32 e tokens de API
│   ├── permissions.html          # Concessão e revogação de permissões
│   ├── css/                      # Design system (main, layout, components, charts)
│   └── js/                       # Controladores e cliente HTTP da interface
├── src/                          # Backend Node.js em arquitetura MVC
│   ├── config/                   # Configuração e adaptador de banco (db.js)
│   ├── controllers/              # Controladores de requisições HTTP REST
│   ├── models/                   # Modelos de dados com SQL parametrizado
│   ├── services/                 # Regras de negócio (DeviceAuthorizationService)
│   ├── middleware/               # Autenticação de sessão, perfil e chave de ESP32
│   ├── utils/                    # Utilitários de hash (bcrypt), tokens e respostas
│   └── app.js                    # Configuração da aplicação Express
├── database/                     # Scripts de persistência relacional
│   ├── schema.sql                # DDL oficial para MariaDB / MySQL / HeidiSQL
│   ├── seeds.sql                 # Dados de inicialização e teste
│   └── migrate.js                # Migrador automatizado com suporte duplo
├── scripts/                      # Ferramentas auxiliares
│   └── simular-esp32.js          # Simulador de requisições IoT para testes
├── tests/                        # Testes automatizados (Jest / Supertest)
│   └── integration/              # Testes de segurança, login e autorização RFID
├── docs/                         # Documentação técnica do projeto
│   ├── STATUS_DO_PROJETO.md      # Estado real e matriz de entrega
│   ├── PENDENCIAS_E_DEPENDENCIAS.md # Pendências classificadas
│   ├── integracao-esp32.md       # Contrato formal de integração com o hardware
│   ├── DECISOES_TECNICAS.md      # Registro de decisões de arquitetura (ADR)
│   ├── arquitetura.md            # Diagramas MVC e fluxos em Mermaid
│   ├── banco-de-dados.md         # Dicionário de tabelas e DER
│   ├── api.md                    # Especificação detalhada da API REST
│   └── seguranca.md              # Diretrizes de proteção, criptografia e LGPD
├── .env.example                  # Modelo de variáveis de ambiente
├── .gitignore                    # Arquivos ignorados pelo Git
├── package.json                  # Manifesto do projeto e dependências
├── server.js                     # Ponto de entrada do servidor HTTP
└── README.md                     # Este manual de instruções
```

---

## 10. Documentação para a Banca e Orientadores

Consulte a pasta `docs/` para obter todos os detalhes técnicos aprofundados sobre a arquitetura, segurança, modelo de dados e contrato com a equipe de Eletroeletrônica:
- [Status Oficial do Projeto](docs/STATUS_DO_PROJETO.md)
- [Contrato de Integração com ESP32](docs/integracao-esp32.md)
- [Matriz de Pendências e Dependências](docs/PENDENCIAS_E_DEPENDENCIAS.md)
- [Decisões Técnicas e Arquitetura](docs/DECISOES_TECNICAS.md)
- [Dicionário de Banco de Dados e DER](docs/banco-de-dados.md)
- [Especificação da API REST](docs/api.md)
- [Políticas de Segurança da Informação](docs/seguranca.md)
