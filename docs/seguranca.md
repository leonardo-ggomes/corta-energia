# DIRETRIZES DE SEGURANÇA DA INFORMAÇÃO — SENTRY

> **Conformidade:** Boas Práticas OWASP Top 10, Lei Geral de Proteção de Dados (LGPD - Lei 13.709/2018) e Padrões de Segurança IoT.

---

## 1. Armazenamento Seguro de Credenciais e Senhas

- **Algoritmo de Hash:** Todas as senhas de usuários utilizam a função de derivação de chave **bcrypt** com fator de custo (`salt rounds`) fixado em **10**.
- **Imunidade:** Senhas em texto plano **nunca** são persistidas no banco de dados e são omitidas em todas as projeções SQL de retorno (`SELECT` exclui `password_hash` por padrão).
- **Redefinição:** O sistema não permite recuperação de senha que exponha a anterior; a coordenação atribui uma nova senha segura.

---

## 2. Autenticação e Integridade de Dispositivos IoT (ESP32)

- **Tokens Aleatórios de Alta Entropia:** Chaves de API são geradas via `crypto.randomBytes(24)` com prefixo identificador.
- **Armazenamento Seguro de Segredos:** O banco de dados armazena apenas o hash criptográfico **SHA-256** da chave de API (`devices.api_key_hash`).
- **Prevenção contra Timing Attacks:** A validação compara o hash recebido com o hash armazenado utilizando tempo constante via `crypto.timingSafeEqual()`, impedindo que invasores meçam discrepâncias de milissegundos para adivinhar tokens.
- **Revogação Instantânea:** Se uma placa ESP32 for furtada ou violada, o administrador clica em "Chave API" no painel e gera um novo segredo, invalidando imediatamente o acesso anterior.

---

## 3. Prevenção Contra Injeção de SQL (SQL Injection)

- **100% de Consultas Parametrizadas:** Toda comunicação com o banco de dados (MariaDB, MySQL ou SQLite) utiliza placeholders `?` e passagem de parâmetros em arrays separados.
- **Proibição de Concatenação:** Nenhuma consulta concatena entradas do usuário diretamente no texto SQL.

---

## 4. Proteção de Sessão e Ataques Web

- **Cookies `httpOnly`:** O cookie de sessão `sentry.sid` é configurado com flag `httpOnly: true`, impedindo seu acesso via scripts JavaScript maliciosos no navegador (Mitigação de XSS).
- **Proteção CSRF / SameSite:** Configurado como `sameSite: 'lax'`, prevenindo envio involuntário de cookies em requisições forjadas originadas de domínios externos.
- **HTTPS em Produção:** Flag `secure: true` ativada automaticamente quando `NODE_ENV === 'production'`.

---

## 5. Privacidade e Conformidade com a LGPD

- **Isolamento de Histórico (Mínimo Acesso):**
  - Usuários com perfil comum (`USER` - Professores e Funcionários) só conseguem consultar as **suas próprias tentativas de acesso** através da rota `/api/v1/access-logs/my`.
  - A rota geral `/api/v1/access-logs` é estritamente bloqueada para não-administradores com status `HTTP 403 Forbidden`.
- **Rastreabilidade e Auditoria:** Alterações críticas (criação de usuários, concessão de permissões, vinculação de cartões RFID) são gravadas na tabela `admin_audit_logs` com autor, IP, data/hora e detalhes sanitizados.

---

## 6. Tratamento de Falhas e Princípio "Fail-Secure"

- **Sem Falso Positivo:** Se houver timeout de rede, erro no MariaDB, queda no Wi-Fi ou desconexão de cabos, o backend **sempre retorna decisão de recusa** (`DENIED` ou `ERROR`).
- **Fechadura Travada por Padrão:** A trava física opera em modo normalmente travado (`fail-secure`). O microcontrolador só aciona o relé com aprovação explícita e válida recebida pela API REST.
