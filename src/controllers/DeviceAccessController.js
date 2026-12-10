const DeviceAuthorizationService = require('../services/DeviceAuthorizationService');
const DeviceModel = require('../models/DeviceModel');
const AccessLogModel = require('../models/AccessLogModel');
const RoomUsageModel = require('../models/RoomUsageModel');
const RealtimeService = require('../services/RealtimeService');
const EnrollmentService = require('../services/EnrollmentService');
const RemoteCommandService = require('../services/RemoteCommandService');
const { verifyApiKey } = require('../utils/apiKeyUtils');
const { success, error } = require('../utils/responseHelper');

class DeviceAccessController {
    /**
     * Endpoint Primário de Autorização de Acesso (Contrato ESP32):
     * POST /api/v1/device/access-requests
     */
    static async handleAccessRequest(req, res, next) {
        try {
            const { device_id, rfid_uid, request_id } = req.body;
            const apiKey = req.deviceApiKey;
            const ipAddress = req.ip || req.connection.remoteAddress;

            const result = await DeviceAuthorizationService.processAccessRequest({
                deviceId: device_id,
                rfidUid: rfid_uid,
                requestId: request_id,
                apiKey,
                ipAddress
            });

            return res.status(result.httpStatus).json(result.body);
        } catch (err) {
            console.error('[DeviceAccessController] Erro não tratado:', err);
            // REGRA: Nunca aprove acesso por falha inesperada
            return res.status(500).json({
                decision: 'ERROR',
                request_id: req.body?.request_id || 'UNKNOWN',
                reason_code: 'SERVER_EXCEPTION',
                message: 'Ocorreu um erro no servidor. Abertura não autorizada.'
            });
        }
    }

    /**
     * Confirmação física de acionamento da fechadura
     * POST /api/v1/device/confirm-open
     */
    static async confirmDoorOpen(req, res, next) {
        try {
            const { request_id, device_id } = req.body;
            const apiKey = req.deviceApiKey;

            if (!request_id || !device_id) {
                return error(res, 'Campos request_id e device_id são obrigatórios.', 400);
            }

            const device = await DeviceModel.findByDeviceId(device_id);
            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autenticado.', 401, 'UNAUTHORIZED');
            }

            const confirmed = await DeviceAuthorizationService.confirmDoorOpen(request_id);
            return success(res, { confirmed, request_id }, 'Abertura física confirmada com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    /**
     * Encerra a sessão de uso da sala quando o cartão RFID é retirado do leitor
     * POST /api/v1/device/session-end
     */
    static async endRoomSession(req, res, next) {
        try {
            const { device_id, reason } = req.body;
            const apiKey = req.deviceApiKey;

            if (!device_id) {
                return error(res, 'Campo device_id é obrigatório.', 400);
            }

            const device = await DeviceModel.findByDeviceId(device_id);
            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autenticado.', 401, 'UNAUTHORIZED');
            }

            const closedSessions = await RoomUsageModel.endActiveByDevice(
                device.id,
                device.room_id,
                reason || 'CARD_REMOVED'
            );

            closedSessions.forEach(s => {
                RealtimeService.emitRoomUsageEvent({
                    type: 'ROOM_USAGE_ENDED',
                    session_id: s.id,
                    room_id: s.room_id,
                    user_id: s.user_id,
                    status: 'COMPLETED',
                    source: 'api'
                });
            });

            return success(
                res,
                { closed_count: closedSessions.length, closed_sessions: closedSessions },
                'Sessão de uso da sala encerrada com sucesso.'
            );
        } catch (err) {
            next(err);
        }
    }

    /**
     * Heartbeat periódico enviado pelo ESP32 para indicar conectividade
     * POST /api/v1/device/heartbeat
     */
    static async handleHeartbeat(req, res, next) {
        try {
            const { device_id, firmware_version } = req.body;
            const apiKey = req.deviceApiKey;

            if (!device_id) {
                return error(res, 'Identificador device_id é obrigatório.', 400);
            }

            const device = await DeviceModel.findByDeviceId(device_id);
            if (!device) {
                return error(res, 'Dispositivo não encontrado.', 404, 'DEVICE_NOT_FOUND');
            }

            if (!verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Credenciais do dispositivo inválidas.', 401, 'UNAUTHORIZED');
            }

            const ipAddress = req.ip || req.connection.remoteAddress;
            await DeviceModel.updateHeartbeat(device.id, { ipAddress, connectionStatus: 'ONLINE' });

            if (firmware_version && firmware_version !== device.firmware_version) {
                await DeviceModel.update(device.id, {
                    name: device.name,
                    room_id: device.room_id,
                    status: device.status,
                    firmware_version,
                    mac_address: device.mac_address
                });
            }

            const pendingCommand = RemoteCommandService.getPending(device.device_id);

            return success(res, {
                device_id: device.device_id,
                status: device.status,
                connection_status: 'ONLINE',
                pending_command: pendingCommand,
                server_time: new Date().toISOString()
            }, 'Heartbeat registrado.');
        } catch (err) {
            next(err);
        }
    }

    /**
     * Retorna os últimos registros de acesso da sala vinculada para o painel do ESP32
     * GET /api/v1/device/recent-logs
     */
    static async getRecentLogs(req, res, next) {
        try {
            const apiKey = req.deviceApiKey;
            const deviceId = req.query.device_id || req.headers['x-device-id'];

            if (!apiKey) {
                return error(res, 'Chave de API do dispositivo não informada.', 401, 'UNAUTHORIZED');
            }

            let device = null;
            if (deviceId) {
                device = await DeviceModel.findByDeviceId(deviceId);
            } else {
                const allDevices = await DeviceModel.listAll();
                device = allDevices.find(d => verifyApiKey(apiKey, d.api_key_hash));
            }

            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autorizado ou chave inválida.', 401, 'UNAUTHORIZED');
            }

            const rawLogs = await AccessLogModel.listAll({
                roomId: device.room_id,
                limit: 15
            });

            const deviceLogs = rawLogs.map(l => {
                let horarioStr = l.event_time;
                try {
                    const dt = new Date(l.event_time);
                    if (!isNaN(dt.getTime())) {
                        horarioStr = dt.toLocaleString('pt-BR');
                    }
                } catch {
                    horarioStr = l.event_time;
                }

                return {
                    id: l.log_id,
                    cartao: l.rfid_uid_received || 'N/A',
                    usuario: l.user_name || 'Desconhecido',
                    horario: horarioStr,
                    resultado: l.decision === 'APPROVED' ? 'Permitido' : 'Negado'
                };
            });

            return success(res, {
                device_id: device.device_id,
                room_name: device.room_name,
                logs: rawLogs,
                device_logs: deviceLogs
            }, 'Logs recentes recuperados do banco de dados com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    /**
     * Recebe leitura direta de um cartão RFID enviada pelo ESP32 para cadastro no painel
     * POST /api/v1/device/card-scan
     */
    static async handleCardScan(req, res, next) {
        try {
            const { device_id, rfid_uid } = req.body;
            const apiKey = req.deviceApiKey;

            if (!device_id || !rfid_uid) {
                return error(res, 'Campos device_id e rfid_uid são obrigatórios.', 400);
            }

            const cleanUid = String(rfid_uid).trim().toUpperCase();
            if (!/^[0-9A-F]{4,32}$/i.test(cleanUid)) {
                return error(res, 'Formato de UID inválido.', 400, 'INVALID_UID_FORMAT');
            }

            const device = await DeviceModel.findByDeviceId(device_id);
            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autenticado.', 401, 'UNAUTHORIZED');
            }

            if (device.status !== 'ACTIVE') {
                return error(res, 'Dispositivo inativo.', 403, 'DEVICE_INACTIVE');
            }

            const ipAddress = req.ip || req.connection.remoteAddress;
            await DeviceModel.updateHeartbeat(device.id, { ipAddress, connectionStatus: 'ONLINE' });

            const scanEvent = await EnrollmentService.recordScan({
                device,
                rfidUid: cleanUid,
                source: 'device_card_scan'
            });

            return success(res, scanEvent, 'Leitura de cartão registrada para cadastro.');
        } catch (err) {
            next(err);
        }
    }

    /**
     * Consulta leve de comandos remotos pendentes pelo ESP32 (HTTP Polling)
     * GET /api/v1/device/commands?device_id=ESP32-ELETRO-A
     */
    static async pollCommands(req, res, next) {
        try {
            const apiKey = req.deviceApiKey;
            const deviceId = req.query.device_id || req.headers['x-device-id'];

            if (!deviceId || !apiKey) {
                return error(res, 'Identificador device_id e chave de API são obrigatórios.', 401, 'UNAUTHORIZED');
            }

            const device = await DeviceModel.findByDeviceId(deviceId);
            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autenticado.', 401, 'UNAUTHORIZED');
            }

            const command = RemoteCommandService.getPending(device.device_id);
            return success(res, {
                device_id: device.device_id,
                has_command: Boolean(command),
                command,
                server_time: new Date().toISOString()
            });
        } catch (err) {
            next(err);
        }
    }

    /**
     * Confirmação de execução de comando remoto enviada pelo ESP32
     * POST /api/v1/device/commands/ack
     */
    static async acknowledgeCommand(req, res, next) {
        try {
            const { device_id, command_id, power_state, note } = req.body || {};
            const apiKey = req.deviceApiKey;

            if (!device_id || !apiKey) {
                return error(res, 'Campos device_id e chave de API são obrigatórios.', 401, 'UNAUTHORIZED');
            }

            const device = await DeviceModel.findByDeviceId(device_id);
            if (!device || !verifyApiKey(apiKey, device.api_key_hash)) {
                return error(res, 'Dispositivo não autenticado.', 401, 'UNAUTHORIZED');
            }

            const ack = RemoteCommandService.acknowledge(device.device_id, command_id, {
                powerState: power_state || null,
                note: note || null
            });

            return success(res, { ack }, 'Execução de comando remoto confirmada.');
        } catch (err) {
            next(err);
        }
    }
}

module.exports = DeviceAccessController;
