const DeviceModel = require('../models/DeviceModel');
const RoomModel = require('../models/RoomModel');
const RfidCardModel = require('../models/RfidCardModel');
const UserModel = require('../models/UserModel');
const AccessPermissionModel = require('../models/AccessPermissionModel');
const AccessLogModel = require('../models/AccessLogModel');
const NotificationModel = require('../models/NotificationModel');
const RoomUsageModel = require('../models/RoomUsageModel');
const RealtimeService = require('./RealtimeService');
const EnrollmentService = require('./EnrollmentService');
const { verifyApiKey } = require('../utils/apiKeyUtils');

class DeviceAuthorizationService {
    /**
     * Processa a solicitação de acesso RFID enviada pelo ESP32
     * 
     * @param {Object} params
     * @param {string} params.deviceId Identificador do ESP32 (ex: 'ESP32-ELETRO-A')
     * @param {string} params.rfidUid UID lido do cartão RFID
     * @param {string} params.requestId Identificador único da solicitação (idempotência)
     * @param {string} params.apiKey Chave de API do dispositivo para autenticação
     * @param {string} [params.ipAddress] Endereço IP de origem
     * @returns {Promise<Object>} Resposta explícita com decision, request_id, reason_code e log_id
     */
    static async processAccessRequest({ deviceId, rfidUid, requestId, apiKey, ipAddress = null }) {
        // Validação sintática inicial
        if (!deviceId || !rfidUid || !requestId) {
            return {
                httpStatus: 400,
                body: {
                    decision: 'DENIED',
                    request_id: requestId || 'MALFORMED_REQUEST_ID',
                    reason_code: 'MALFORMED_REQUEST',
                    message: 'Os campos device_id, rfid_uid e request_id são obrigatórios.'
                }
            };
        }

        const normalizedDeviceId = String(deviceId).trim().toUpperCase();
        const normalizedRfidUid = String(rfidUid).trim().toUpperCase();
        const cleanRequestId = String(requestId).trim();

        try {
            // 1. Verificação de Idempotência
            // Se esta solicitação com o mesmo request_id já foi registrada anteriormente, retorna a mesma decisão
            const existingLog = await AccessLogModel.findByRequestId(cleanRequestId);
            if (existingLog) {
                return {
                    httpStatus: 200,
                    body: {
                        decision: existingLog.decision,
                        request_id: existingLog.request_id,
                        reason_code: existingLog.reason_code,
                        log_id: existingLog.id,
                        is_repeat: true
                    }
                };
            }

            // 2. Localização e Autenticação do Dispositivo ESP32
            const device = await DeviceModel.findByDeviceId(normalizedDeviceId);
            if (!device) {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'DEVICE_NOT_FOUND',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 404,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'DEVICE_NOT_FOUND',
                        log_id: logId
                    }
                };
            }

            // Verifica autenticação da chave do dispositivo (API Key)
            const isDeviceAuthValid = verifyApiKey(apiKey, device.api_key_hash);
            if (!isDeviceAuthValid) {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: device.room_id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'DEVICE_NOT_AUTHENTICATED',
                    ip_address: ipAddress
                });

                // Alerta de segurança no painel
                await NotificationModel.create({
                    title: 'Tentativa de Acesso com Dispositivo Não Autenticado',
                    message: `O dispositivo ${device.device_id} enviou uma requisição com chave de API inválida.`,
                    severity: 'CRITICAL',
                    device_id: device.id,
                    room_id: device.room_id,
                    access_log_id: logId
                });

                return {
                    httpStatus: 401,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'DEVICE_NOT_AUTHENTICATED',
                        log_id: logId
                    }
                };
            }

            // Atualiza batimento e conectividade do dispositivo autenticado
            await DeviceModel.updateHeartbeat(device.id, { ipAddress, connectionStatus: 'ONLINE' });

            // Verifica se o dispositivo está ativo
            if (device.status !== 'ACTIVE') {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: device.room_id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'DEVICE_INACTIVE',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 403,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'DEVICE_INACTIVE',
                        log_id: logId
                    }
                };
            }

            // 2.5. Modo Leitura para Cadastro de Cartão (se ativado pelo painel admin)
            const enrollmentScan = await EnrollmentService.captureIfListening({
                device,
                rfidUid: normalizedRfidUid
            });
            if (enrollmentScan) {
                return {
                    httpStatus: 200,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'ENROLLMENT_SCAN_CAPTURED',
                        rfid_uid: normalizedRfidUid,
                        already_registered: enrollmentScan.already_registered,
                        message: 'Cartão lido em modo de cadastro. Relé mantido desligado.'
                    }
                };
            }

            // 3. Identificação e Verificação da Sala Vinculada ao Dispositivo
            const room = await RoomModel.findById(device.room_id);
            if (!room || room.status !== 'ACTIVE') {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: device.room_id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'ROOM_INACTIVE',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 403,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'ROOM_INACTIVE',
                        log_id: logId
                    }
                };
            }

            // 4. Identificação do Cartão RFID
            const card = await RfidCardModel.findByUid(normalizedRfidUid);
            if (!card) {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: room.id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'UNKNOWN_CARD',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 200, // Retorno 200 com decisão explícita DENIED conforme contrato IoT
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'UNKNOWN_CARD',
                        log_id: logId
                    }
                };
            }

            // Verifica se o cartão está ativo
            if (card.status !== 'ACTIVE') {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: room.id,
                    user_id: card.user_id,
                    card_id: card.id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'CARD_INACTIVE',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 200,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'CARD_INACTIVE',
                        log_id: logId
                    }
                };
            }

            // 5. Identificação e Verificação do Usuário Proprietário do Cartão
            const user = await UserModel.findById(card.user_id);
            if (!user || user.status !== 'ACTIVE') {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: room.id,
                    user_id: user ? user.id : card.user_id,
                    card_id: card.id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'USER_INACTIVE',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 200,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'USER_INACTIVE',
                        log_id: logId
                    }
                };
            }

            // 6. Verificação de Permissão Específica para a Sala
            // REGRA: Sem datas de expiração; verifica apenas existência de registro ACTIVE
            const hasPermission = await AccessPermissionModel.checkPermission(user.id, room.id);
            if (!hasPermission) {
                const logId = await this.recordAccessLog({
                    request_id: cleanRequestId,
                    device_id: device.id,
                    room_id: room.id,
                    user_id: user.id,
                    card_id: card.id,
                    device_code_received: normalizedDeviceId,
                    rfid_uid_received: normalizedRfidUid,
                    decision: 'DENIED',
                    reason_code: 'NO_ROOM_PERMISSION',
                    ip_address: ipAddress
                });

                return {
                    httpStatus: 200,
                    body: {
                        decision: 'DENIED',
                        request_id: cleanRequestId,
                        reason_code: 'NO_ROOM_PERMISSION',
                        log_id: logId
                    }
                };
            }

            // 7. Todas as validações foram satisfeitas -> APROVADO!
            const logId = await this.recordAccessLog({
                request_id: cleanRequestId,
                device_id: device.id,
                room_id: room.id,
                user_id: user.id,
                card_id: card.id,
                device_code_received: normalizedDeviceId,
                rfid_uid_received: normalizedRfidUid,
                decision: 'APPROVED',
                reason_code: 'ACCESS_GRANTED',
                ip_address: ipAddress
            });

            const usageSession = await RoomUsageModel.startSession({
                room_id: room.id,
                device_id: device.id,
                device_code: device.device_id,
                user_id: user.id,
                card_id: card.id,
                rfid_uid: normalizedRfidUid,
                request_id: cleanRequestId
            });

            RealtimeService.emitRoomUsageEvent({
                type: 'ROOM_USAGE_STARTED',
                session_id: usageSession.id,
                room_id: room.id,
                user_id: user.id,
                status: 'ACTIVE',
                source: 'api'
            });

            return {
                httpStatus: 200,
                body: {
                    decision: 'APPROVED',
                    request_id: cleanRequestId,
                    reason_code: 'ACCESS_GRANTED',
                    log_id: logId,
                    usage_session_id: usageSession.id
                }
            };

        } catch (error) {
            console.error('[DeviceAuthorizationService] Falha interna ou no banco:', error);

            // REGRA FUNDAMENTAL: Em caso de falha de banco ou sistema, NUNCA autorize!
            return {
                httpStatus: 500,
                body: {
                    decision: 'ERROR',
                    request_id: cleanRequestId,
                    reason_code: 'INTERNAL_SERVER_ERROR',
                    message: 'Erro interno ao consultar autorização. Abertura não autorizada por segurança.'
                }
            };
        }
    }

    static async recordAccessLog(logData) {
        const logId = await AccessLogModel.create(logData);
        RealtimeService.emitAccessLogEvent({
            type: 'ACCESS_LOG_CREATED',
            log_id: logId,
            user_id: logData.user_id || null,
            device_id: logData.device_id || null,
            room_id: logData.room_id || null,
            decision: logData.decision,
            reason_code: logData.reason_code,
            rfid_uid: logData.rfid_uid_received,
            source: 'api'
        });
        return logId;
    }

    /**
     * Registra a confirmação física de abertura emitida pelo ESP32 (após a fechadura realmente acionar)
     * @param {string} requestId 
     * @returns {Promise<boolean>}
     */
    static async confirmDoorOpen(requestId) {
        if (!requestId) return false;
        const confirmed = await AccessLogModel.confirmDoorOpen(requestId);
        if (confirmed) {
            RealtimeService.emitAccessLogEvent({
                type: 'DOOR_OPEN_CONFIRMED',
                request_id: requestId,
                source: 'api'
            });
        }
        return confirmed;
    }
}

module.exports = DeviceAuthorizationService;
