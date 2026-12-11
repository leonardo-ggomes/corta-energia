const RoomModel = require('../models/RoomModel');
const RoomUsageModel = require('../models/RoomUsageModel');
const RealtimeService = require('../services/RealtimeService');
const RemoteCommandService = require('../services/RemoteCommandService');
const AuditService = require('../services/AuditService');
const { success, error } = require('../utils/responseHelper');

class RoomController {
    /**
     * Garante que um ambiente da planta baixa esteja vinculado a no máximo uma sala.
     * Retorna mensagem de erro ou null quando o vínculo é permitido.
     */
    static async validateMapArea(mapAreaId, currentRoomId) {
        const normalized = RoomModel.normalizeMapAreaId(mapAreaId);
        if (!normalized) return null;

        if (!/^[a-z0-9-]{2,50}$/.test(normalized)) {
            return 'Identificador de ambiente da planta baixa inválido.';
        }

        const owner = await RoomModel.findByMapArea(normalized);
        if (owner && Number(owner.id) !== Number(currentRoomId)) {
            return `O ambiente "${normalized}" já está vinculado à sala ${owner.name} (${owner.room_code}).`;
        }
        return null;
    }

    static async listRooms(req, res, next) {
        try {
            const { search, status } = req.query;
            const rooms = await RoomModel.listAll({ search, status });
            return success(res, { rooms });
        } catch (err) {
            next(err);
        }
    }

    static async getRoom(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const room = await RoomModel.findById(id);
            if (!room) {
                return error(res, 'Sala não encontrada.', 404, 'NOT_FOUND');
            }
            const devices = await RoomModel.getAttachedDevices(id);
            const authorizedUsers = await RoomModel.getAuthorizedUsers(id);

            return success(res, { room, devices, authorizedUsers });
        } catch (err) {
            next(err);
        }
    }

    static async createRoom(req, res, next) {
        try {
            const { room_code, name, block, description, status, map_area_id } = req.body;

            if (!room_code || !name) {
                return error(res, 'Código da sala e nome são obrigatórios.', 400);
            }

            const existing = await RoomModel.findByCode(room_code);
            if (existing) {
                return error(res, 'Já existe uma sala cadastrada com este código identificador.', 409, 'ROOM_CODE_EXISTS');
            }

            const mapAreaError = await RoomController.validateMapArea(map_area_id, null);
            if (mapAreaError) {
                return error(res, mapAreaError, 409, 'MAP_AREA_IN_USE');
            }

            const newRoomId = await RoomModel.create({
                room_code,
                name,
                block,
                description,
                status: status || 'ACTIVE',
                map_area_id
            });

            const createdRoom = await RoomModel.findById(newRoomId);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'CREATE_ROOM',
                targetType: 'ROOM',
                targetId: newRoomId,
                details: { room_code: createdRoom.room_code, name: createdRoom.name },
                ipAddress: req.ip
            });

            return success(res, { room: createdRoom }, 'Sala cadastrada com sucesso.', 201);
        } catch (err) {
            next(err);
        }
    }

    static async updateRoom(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const { room_code, name, block, description, status, map_area_id } = req.body;

            const existing = await RoomModel.findById(id);
            if (!existing) {
                return error(res, 'Sala não encontrada.', 404, 'NOT_FOUND');
            }

            if (room_code && room_code.toUpperCase() !== existing.room_code.toUpperCase()) {
                const codeConflict = await RoomModel.findByCode(room_code);
                if (codeConflict && codeConflict.id !== id) {
                    return error(res, 'Já existe outra sala cadastrada com este código identificador.', 409, 'ROOM_CODE_EXISTS');
                }
            }

            const mapAreaError = await RoomController.validateMapArea(map_area_id, id);
            if (mapAreaError) {
                return error(res, mapAreaError, 409, 'MAP_AREA_IN_USE');
            }

            await RoomModel.update(id, {
                room_code: room_code || existing.room_code,
                name: name || existing.name,
                block: block !== undefined ? block : existing.block,
                description: description !== undefined ? description : existing.description,
                status: status || existing.status,
                map_area_id
            });

            const updatedRoom = await RoomModel.findById(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'UPDATE_ROOM',
                targetType: 'ROOM',
                targetId: id,
                details: { room_code: updatedRoom.room_code, name: updatedRoom.name },
                ipAddress: req.ip
            });

            return success(res, { room: updatedRoom }, 'Dados da sala atualizados com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async toggleRoomStatus(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const room = await RoomModel.findById(id);
            if (!room) {
                return error(res, 'Sala não encontrada.', 404, 'NOT_FOUND');
            }

            const newStatus = room.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
            await RoomModel.updateStatus(id, newStatus);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'TOGGLE_ROOM_STATUS',
                targetType: 'ROOM',
                targetId: id,
                details: { room_code: room.room_code, previousStatus: room.status, newStatus },
                ipAddress: req.ip
            });

            return success(res, { id, status: newStatus }, `Sala ${newStatus === 'ACTIVE' ? 'ativada' : 'desativada'} com sucesso.`);
        } catch (err) {
            next(err);
        }
    }

    /**
     * Relatório de tempo de uso das salas e ocupação atual (exclusivo ADMIN)
     */
    static async getRoomUsage(req, res, next) {
        try {
            const { room_id, user_id, status, start_date, end_date } = req.query;
            const report = await RoomUsageModel.listReport({
                roomId: room_id ? parseInt(room_id, 10) : null,
                userId: user_id ? parseInt(user_id, 10) : null,
                status: status || null,
                startDate: start_date || null,
                endDate: end_date || null
            });
            return success(res, report);
        } catch (err) {
            next(err);
        }
    }

    /**
     * Encerra manualmente uma sessão ativa de uso da sala (exclusivo ADMIN)
     */
    static async endUsageSession(req, res, next) {
        try {
            const sessionId = parseInt(req.params.sessionId, 10);
            const ended = await RoomUsageModel.endSessionById(sessionId, 'ADMIN_ENDED');
            if (!ended) {
                return error(res, 'Sessão de uso não encontrada.', 404, 'NOT_FOUND');
            }

            RealtimeService.emitRoomUsageEvent({
                type: 'ROOM_USAGE_ENDED',
                session_id: ended.id,
                room_id: ended.room_id,
                user_id: ended.user_id,
                status: 'COMPLETED',
                source: 'api'
            });

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'END_ROOM_USAGE_SESSION',
                targetType: 'ROOM',
                targetId: ended.room_id,
                details: { session_id: ended.id, user_id: ended.user_id, duration_seconds: ended.duration_seconds },
                ipAddress: req.ip
            });

            return success(res, { session: ended }, 'Sessão de uso encerrada manualmente.');
        } catch (err) {
            next(err);
        }
    }

    /**
     * Acionamento remoto de energia da sala (liga ou desliga mesmo com cartão inserido)
     * POST /api/v1/rooms/:id/power  { action: "ON" | "OFF" }
     */
    static async setRoomPower(req, res, next) {
        try {
            const roomId = parseInt(req.params.id, 10);
            const rawAction = String(req.body?.action || '').trim().toUpperCase();
            const isOn = rawAction === 'ON' || rawAction === 'POWER_ON';
            const isOff = rawAction === 'OFF' || rawAction === 'POWER_OFF';

            if (!isOn && !isOff) {
                return error(res, 'Ação inválida. Informe action: "ON" ou "OFF".', 400);
            }

            const room = await RoomModel.findById(roomId);
            if (!room) {
                return error(res, 'Sala não encontrada.', 404, 'NOT_FOUND');
            }

            const devices = await RoomModel.getAttachedDevices(roomId);
            const activeDevices = devices.filter(d => d.status === 'ACTIVE');
            const commandAction = isOn ? 'POWER_ON' : 'POWER_OFF';

            const queuedCommands = activeDevices.map(dev =>
                RemoteCommandService.enqueue({
                    deviceCode: dev.device_id,
                    roomId,
                    action: commandAction,
                    requestedByUserId: req.user.id,
                    requestedByName: req.user.name
                })
            );

            if (isOn) {
                const primaryDevice = activeDevices[0] || devices[0] || null;
                const session = await RoomUsageModel.startSession({
                    room_id: roomId,
                    device_id: primaryDevice ? primaryDevice.id : null,
                    device_code: primaryDevice ? primaryDevice.device_id : 'PLATAFORMA',
                    user_id: req.user.id,
                    card_id: null,
                    rfid_uid: 'REMOTO',
                    request_id: `REMOTE-ON-${Date.now()}`
                });

                RealtimeService.emitRoomUsageEvent({
                    type: 'ROOM_USAGE_STARTED',
                    session_id: session.id,
                    room_id: roomId,
                    user_id: req.user.id,
                    status: 'ACTIVE',
                    source: 'remote_power'
                });

                await AuditService.log({
                    actorUserId: req.user.id,
                    action: 'REMOTE_POWER_ON',
                    targetType: 'ROOM',
                    targetId: roomId,
                    details: {
                        room_code: room.room_code,
                        devices_notified: queuedCommands.map(c => c.device_id)
                    },
                    ipAddress: req.ip
                });

                return success(res, {
                    room_id: roomId,
                    power: 'ON',
                    session,
                    queued_commands: queuedCommands
                }, queuedCommands.length
                    ? `Energia ligada remotamente em ${room.name}. Comando enviado para ${queuedCommands.length} dispositivo(s).`
                    : `Energia ligada no painel para ${room.name} (nenhum dispositivo ESP32 ativo vinculado).`);
            }

            // Desligar energia (funciona mesmo com cartão físico inserido)
            const closedSessions = await RoomUsageModel.endActiveByRoom(roomId, 'REMOTE_POWER_OFF');
            if (closedSessions.length > 0) {
                closedSessions.forEach(s => {
                    RealtimeService.emitRoomUsageEvent({
                        type: 'ROOM_USAGE_ENDED',
                        session_id: s.id,
                        room_id: s.room_id,
                        user_id: s.user_id,
                        status: 'COMPLETED',
                        source: 'remote_power'
                    });
                });
            } else {
                RealtimeService.emitRoomUsageEvent({
                    type: 'ROOM_USAGE_ENDED',
                    session_id: null,
                    room_id: roomId,
                    user_id: req.user.id,
                    status: 'COMPLETED',
                    source: 'remote_power'
                });
            }

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'REMOTE_POWER_OFF',
                targetType: 'ROOM',
                targetId: roomId,
                details: {
                    room_code: room.room_code,
                    closed_sessions: closedSessions.length,
                    devices_notified: queuedCommands.map(c => c.device_id)
                },
                ipAddress: req.ip
            });

            return success(res, {
                room_id: roomId,
                power: 'OFF',
                closed_sessions: closedSessions,
                queued_commands: queuedCommands
            }, queuedCommands.length
                ? `Energia desligada remotamente em ${room.name}. Comando enviado para ${queuedCommands.length} dispositivo(s).`
                : `Energia desligada no painel para ${room.name}.`);
        } catch (err) {
            next(err);
        }
    }
}

module.exports = RoomController;
