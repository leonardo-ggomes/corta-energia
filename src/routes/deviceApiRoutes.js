const express = require('express');
const router = express.Router();
const DeviceAccessController = require('../controllers/DeviceAccessController');
const deviceAuthMiddleware = require('../middleware/deviceAuthMiddleware');

// Endpoint Primário de Autorização de Acesso por RFID (Contrato Seção 7)
router.post('/access-requests', deviceAuthMiddleware, DeviceAccessController.handleAccessRequest);

// Endpoint de Confirmação Física de Abertura da Fechadura
router.post('/confirm-open', deviceAuthMiddleware, DeviceAccessController.confirmDoorOpen);

// Endpoint de Encerramento de Sessão de Uso da Sala (cartão retirado do leitor)
router.post('/session-end', deviceAuthMiddleware, DeviceAccessController.endRoomSession);

// Endpoint de Telemetria e Heartbeat do ESP32
router.post('/heartbeat', deviceAuthMiddleware, DeviceAccessController.handleHeartbeat);

// Endpoint para consulta de logs recentes pelo ESP32 (para o painel web local)
router.get('/recent-logs', deviceAuthMiddleware, DeviceAccessController.getRecentLogs);

// Endpoint para leitura direta de cartão RFID para cadastro no painel
router.post('/card-scan', deviceAuthMiddleware, DeviceAccessController.handleCardScan);

// Endpoints de comando remoto (acionamento de energia pela plataforma sem MQTT)
router.get('/commands', deviceAuthMiddleware, DeviceAccessController.pollCommands);
router.post('/commands/ack', deviceAuthMiddleware, DeviceAccessController.acknowledgeCommand);

module.exports = router;
