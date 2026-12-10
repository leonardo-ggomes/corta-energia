# MATRIZ DE PENDÊNCIAS E DEPENDÊNCIAS — SENTRY

> **Objetivo:** Registrar com clareza quais dados, recursos e especificações ainda dependem de equipes externas, hardware ou infraestrutura de hospedagem para a conclusão definitiva do SENTRY.

---

## 1. Classificação de Severidade

- **BLOQUEANTE:** Sem a informação, o sistema não pode operar em ambiente de produção ou executar uma regra essencial.
- **NECESSÁRIA PARA INTEGRAÇÃO REAL:** O desenvolvimento e os testes podem prosseguir por meio de simulação (como já implementado), mas o acionamento físico definitivo exige os dados.
- **MELHORIA FUTURA:** Não impede a entrega atual ou a operação básica do sistema.

---

## 2. Relação de Pendências Detalhadas

### ID: INT-001
- **Funcionalidade Afetada:** Comunicação HTTP/HTTPS entre o ESP32 e a API REST do SENTRY.
- **Classificação:** `NECESSÁRIA PARA INTEGRAÇÃO REAL`
- **Informação Necessária:** Confirmar o modelo exato do microcontrolador ESP32 (ex: ESP32-WROOM-32D, ESP32-S3), o ambiente de desenvolvimento do firmware (Arduino IDE, ESP-IDF ou PlatformIO) e as bibliotecas de cliente HTTP (`WiFiClientSecure` ou `HTTPClient`).
- **Motivo Técnico:** A seleção do ambiente e da memória disponível afeta a validação de certificados SSL/TLS para chamadas HTTPS seguras em produção.
- **Responsável por Fornecer:** Equipe de Eletroeletrônica.
- **Como Obter ou Verificar:** Reunião técnica conjunta entre os líderes de DEV e Eletroeletrônica, com inspeção física da placa de desenvolvimento.
- **O que foi Desenvolvido enquanto Pendente:** Toda a API REST (`POST /api/v1/device/access-requests`), middlewares de autenticação com chave de API e o script `scripts/simular-esp32.js` que emula com fidelidade o comportamento esperado do microcontrolador.
- **Critério de Resolução:** Um dispositivo ESP32 real conectado à rede local do SENAI envia uma requisição POST válida e recebe a resposta JSON aprovando ou negando a entrada.

---

### ID: INT-002
- **Funcionalidade Afetada:** Formato físico e codificação dos UIDs lidos pelo leitor RFID (RC522 / PN532).
- **Classificação:** `NECESSÁRIA PARA INTEGRAÇÃO REAL`
- **Informação Necessária:** Especificação do padrão de cartões utilizados (Mifare Classic 1K, 13.56 MHz, 4 bytes ou 7 bytes de UID) e formatação da string enviada ao backend (se maiúscula, com ou sem espaçamento/hífens).
- **Motivo Técnico:** O UID do cartão deve ser normalizado no padrão hexadecimal contínuo (ex: `00A1B2C3D4`) sem perda de zeros à esquerda.
- **Responsável por Fornecer:** Equipe de Eletroeletrônica.
- **Como Obter ou Verificar:** Leitura de um lote de 3 cartões de teste com gravação no monitor serial da IDE Arduino para conferência do array de bytes.
- **O que foi Desenvolvido enquanto Pendente:** Normalização no backend com `String(rfidUid).trim().toUpperCase()` e validação por expressão regular `^[0-9A-F]{4,32}$`.
- **Critério de Resolução:** Leitura de um crachá físico no leitor do ESP32 cujo UID recebido no backend corresponda exatamente ao valor cadastrado no banco MariaDB.

---

### ID: INT-003
- **Funcionalidade Afetada:** Circuito e confirmação de acionamento do relé / solenoide da fechadura.
- **Classificação:** `NECESSÁRIA PARA INTEGRAÇÃO REAL`
- **Informação Necessária:** Confirmação se o hardware possuirá sensor de fim de curso (reed switch) ou detector de abertura para emitir a chamada de confirmação física (`POST /api/v1/device/confirm-open`).
- **Motivo Técnico:** Separar a decisão lógica (`APPROVED`) do evento físico de abertura da porta (`door_open_confirmed_at`). O backend não pode afirmar falsamente que a porta abriu se a trava emperrar ou a energia cair.
- **Responsável por Fornecer:** Equipe de Eletroeletrônica.
- **Como Obter ou Verificar:** Diagrama esquemático do circuito da fechadura e pinagem do microcontrolador.
- **O que foi Desenvolvido enquanto Pendente:** Rota `/confirm-open` implementada e testada no backend, aguardando apenas o envio do `request_id` pelo firmware após o acionamento do relé.
- **Critério de Resolução:** ESP32 aciona o relé por 3 segundos e envia um pacote confirmando o evento, preenchendo a coluna `door_open_confirmed_at` no banco de dados.

---

### ID: INF-001
- **Funcionalidade Afetada:** Hospedagem em nuvem e conectividade da rede escolar.
- **Classificação:** `BLOQUEANTE` para Produção (Não bloqueia desenvolvimento local)
- **Informação Necessária:** Definição do provedor de hospedagem oficial do backend (Vercel, Render, Railway ou servidor local no laboratório do SENAI) e da topologia de rede (se os ESP32 terão acesso direto via IP/DNS à nuvem ou se haverá proxy/firewall institucional).
- **Motivo Técnico:** Dispositivos IoT dependem de baixa latência e resolução de DNS estável para que a trava abra sem atraso perceptível ao usuário (timeout limite: 3000 ms).
- **Responsável por Fornecer:** Coordenação Técnica do SENAI e Infraestrutura de TI.
- **Como Obter ou Verificar:** Teste de ping e requisição cURL a partir da rede Wi-Fi onde os ESP32 serão conectados.
- **O que foi Desenvolvido enquanto Pendente:** Arquitetura do backend preparada para execução tanto em servidor local quanto em nuvem, com variáveis de ambiente configuráveis via `.env`.
- **Critério de Resolução:** Deploy efetuado com certificado HTTPS ativo e ESP32 com handshake validado em menos de 1000 ms.

---

### ID: SGBD-001
- **Funcionalidade Afetada:** Servidor MariaDB / MySQL de Produção no laboratório.
- **Classificação:** `NECESSÁRIA PARA INTEGRAÇÃO REAL`
- **Informação Necessária:** Credenciais definitivas do servidor MariaDB configurado no laboratório do SENAI (Host, Porta, Usuário, Senha e Nome do Banco).
- **Motivo Técnico:** Migrar da base SQLite utilizada durante o desenvolvimento para o servidor MariaDB corporativo via HeidiSQL.
- **Responsável por Fornecer:** Equipe de Desenvolvimento de Sistemas (DEV) e Instrutor Orientador.
- **Como Obter ou Verificar:** Conexão direta via HeidiSQL no IP do servidor de banco.
- **O que foi Desenvolvido enquanto Pendente:** Driver duplo totalmente funcional (`src/config/db.js`), script de criação relacional DDL compatível (`database/schema.sql`) e migrador automático (`database/migrate.js`).
- **Critério de Resolução:** Importação com sucesso do arquivo `database/schema.sql` e execução do comando `node database/migrate.js --seed` apontando para o MariaDB.
