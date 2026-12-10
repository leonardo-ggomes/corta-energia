/**
 * SENTRY - Script de Simulação de Requisições do ESP32 (IoT)
 * 
 * ATENÇÃO: Este script executa requisições sintéticas contra a API REST do SENTRY
 * para validar a lógica de negócio do backend e o contrato de integração.
 * O HARDWARE ESP32 REAL AINDA NÃO PARTICIPOU DESTE TESTE.
 */

const http = require('http');
const crypto = require('crypto');

const BASE_URL = process.env.API_URL || 'http://localhost:3000';
const DEVICE_ID = 'ESP32-ELETRO-A';
const VALID_API_KEY = 'sentry_esp32_secret_token_lab_a_2026';
const INVALID_API_KEY = 'chave_falsa_nao_autorizada_123';

function sendRequest({ path, method = 'POST', headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, BASE_URL);
        const data = body ? JSON.stringify(body) : '';

        const req = http.request(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data),
                ...headers
            }
        }, (res) => {
            let resBody = '';
            res.on('data', chunk => resBody += chunk);
            res.on('end', () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(resBody);
                } catch {
                    parsed = resBody;
                }
                resolve({ status: res.statusCode, body: parsed });
            });
        });

        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

async function runSimulation() {
    console.log('================================================================');
    console.log('🛡️  SENTRY - SIMULADOR DE FLUXO DE ACESSO ESP32 (RFID)');
    console.log('================================================================');
    console.log('⚠️  AVISO DE CONFORMIDADE:');
    console.log('   Este simulador gera solicitações HTTP locais para testar a');
    console.log('   lógica do backend. Não representa dispositivo físico conectado.');
    console.log('================================================================\n');

    const scenarios = [
        {
            title: 'Cenário 1: Cartão Válido + Permissão Ativa (Prof. José no Lab Eletro A)',
            apiKey: VALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '00A1B2C3D4',
                request_id: `SIM-REQ-${Date.now()}-01`
            },
            expectedDecision: 'APPROVED',
            expectedReason: 'ACCESS_GRANTED'
        },
        {
            title: 'Cenário 2: Cartão Válido, mas SEM Permissão nesta Sala (Prof. Ronaldo no Lab Eletro A)',
            apiKey: VALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '11E2F3A4B5',
                request_id: `SIM-REQ-${Date.now()}-02`
            },
            expectedDecision: 'DENIED',
            expectedReason: 'NO_ROOM_PERMISSION'
        },
        {
            title: 'Cenário 3: Cartão Desconhecido / Não Cadastrado',
            apiKey: VALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '9999999999',
                request_id: `SIM-REQ-${Date.now()}-03`
            },
            expectedDecision: 'DENIED',
            expectedReason: 'UNKNOWN_CARD'
        },
        {
            title: 'Cenário 4: Cartão Revogado / Perdido',
            apiKey: VALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '99DEADBEEF',
                request_id: `SIM-REQ-${Date.now()}-04`
            },
            expectedDecision: 'DENIED',
            expectedReason: 'CARD_INACTIVE'
        },
        {
            title: 'Cenário 5: Usuário com Conta Inativa / Desativada',
            apiKey: VALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '55AABBCCDD',
                request_id: `SIM-REQ-${Date.now()}-05`
            },
            expectedDecision: 'DENIED',
            expectedReason: 'USER_INACTIVE'
        },
        {
            title: 'Cenário 6: Dispositivo ESP32 Não Autenticado (Chave de API Inválida)',
            apiKey: INVALID_API_KEY,
            body: {
                device_id: DEVICE_ID,
                rfid_uid: '00A1B2C3D4',
                request_id: `SIM-REQ-${Date.now()}-06`
            },
            expectedDecision: 'DENIED',
            expectedReason: 'DEVICE_NOT_AUTHENTICATED'
        }
    ];

    let passed = 0;
    let failed = 0;

    for (const [idx, sc] of scenarios.entries()) {
        console.log(`[TESTE ${idx + 1}/6] ${sc.title}`);
        console.log(`  > Requisição: POST /api/v1/device/access-requests`);
        console.log(`  > Payload:`, JSON.stringify(sc.body));

        try {
            const res = await sendRequest({
                path: '/api/v1/device/access-requests',
                headers: { 'X-Device-Api-Key': sc.apiKey },
                body: sc.body
            });

            console.log(`  < Status HTTP: ${res.status}`);
            console.log(`  < Resposta:`, JSON.stringify(res.body));

            const decisionOk = res.body.decision === sc.expectedDecision;
            const reasonOk = res.body.reason_code === sc.expectedReason;

            if (decisionOk && reasonOk) {
                console.log(`  ✅ SUCESSO: Decisão [${res.body.decision}] e Motivo [${res.body.reason_code}] correspondem ao esperado.\n`);
                passed++;
            } else {
                console.log(`  ❌ FALHA: Esperado [${sc.expectedDecision} / ${sc.expectedReason}], recebido [${res.body.decision} / ${res.body.reason_code}].\n`);
                failed++;
            }
        } catch (err) {
            console.log(`  ❌ ERRO DE CONEXÃO: Certifique-se de que o servidor SENTRY está rodando na porta 3000.`);
            console.log(`     Detalhes: ${err.message}\n`);
            failed++;
        }
    }

    console.log('================================================================');
    console.log(`RESULTADO DA SIMULAÇÃO: ${passed} APROVADOS, ${failed} FALHAS`);
    console.log('================================================================');
}

if (require.main === module) {
    runSimulation();
}

module.exports = { runSimulation };
