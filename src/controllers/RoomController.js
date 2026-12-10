const RoomModel = require('../models/RoomModel');
const RoomUsageModel = require('../models/RoomUsageModel');
const RealtimeService = require('../services/RealtimeService');
const AuditService = require('../services/AuditService');
const { success, error } = require('../utils/responseHelper');

class RoomController {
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
            const { room_code, name, block, description, status } = req.body;

            if (!room_code || !name) {
                return error(res, 'Código da sala e nome são obrigatórios.', 400);
            }

            const existing = await RoomModel.findByCode(room_code);
            if (existing) {
                return error(res, 'Já existe uma sala cadastrada com este código identificador.', 409, 'ROOM_CODE_EXISTS');
            }

            const newRoomId = await RoomModel.create({
                room_code,
                name,
                block,
                description,
                status: status || 'ACTIVE'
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
            const { room_code, name, block, description, status } = req.body;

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

            await RoomModel.update(id, {
                room_code: room_code || existing.room_code,
                name: name || existing.name,
                block: block !== undefined ? block : existing.block,
                description: description !== undefined ? description : existing.description,
                status: status || existing.status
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
}

module.exports = RoomController;
