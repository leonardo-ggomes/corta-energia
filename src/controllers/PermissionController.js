const AccessPermissionModel = require('../models/AccessPermissionModel');
const UserModel = require('../models/UserModel');
const RoomModel = require('../models/RoomModel');
const AuditService = require('../services/AuditService');
const { success, error } = require('../utils/responseHelper');

class PermissionController {
    static async listPermissions(req, res, next) {
        try {
            const { user_id, room_id, status } = req.query;
            const permissions = await AccessPermissionModel.listAll({
                userId: user_id ? parseInt(user_id, 10) : null,
                roomId: room_id ? parseInt(room_id, 10) : null,
                status
            });
            return success(res, { permissions });
        } catch (err) {
            next(err);
        }
    }

    static async grantPermission(req, res, next) {
        try {
            const { user_id, room_id } = req.body;

            if (!user_id || !room_id) {
                return error(res, 'ID do usuário e ID da sala são obrigatórios.', 400);
            }

            const user = await UserModel.findById(parseInt(user_id, 10));
            if (!user) {
                return error(res, 'Usuário não encontrado.', 404, 'USER_NOT_FOUND');
            }

            const room = await RoomModel.findById(parseInt(room_id, 10));
            if (!room) {
                return error(res, 'Sala não encontrada.', 404, 'ROOM_NOT_FOUND');
            }

            const permissionId = await AccessPermissionModel.grant({
                userId: user.id,
                roomId: room.id,
                grantedByUserId: req.user.id
            });

            const permission = await AccessPermissionModel.findById(permissionId);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'GRANT_PERMISSION',
                targetType: 'PERMISSION',
                targetId: permissionId,
                details: { user_id: user.id, user_name: user.name, room_id: room.id, room_name: room.name },
                ipAddress: req.ip
            });

            return success(res, { permission }, `Permissão de acesso concedida para ${user.name} na sala ${room.name}.`, 201);
        } catch (err) {
            next(err);
        }
    }

    static async revokePermission(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const permission = await AccessPermissionModel.findById(id);
            if (!permission) {
                return error(res, 'Permissão de acesso não encontrada.', 404, 'NOT_FOUND');
            }

            await AccessPermissionModel.revoke(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'REVOKE_PERMISSION',
                targetType: 'PERMISSION',
                targetId: id,
                details: { user_id: permission.user_id, user_name: permission.user_name, room_id: permission.room_id, room_name: permission.room_name },
                ipAddress: req.ip
            });

            return success(res, { id, status: 'REVOKED' }, 'Permissão de acesso revogada com sucesso.');
        } catch (err) {
            next(err);
        }
    }
}

module.exports = PermissionController;
