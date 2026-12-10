const UserModel = require('../models/UserModel');
const RfidCardModel = require('../models/RfidCardModel');
const AccessPermissionModel = require('../models/AccessPermissionModel');
const RoleModel = require('../models/RoleModel');
const AuditService = require('../services/AuditService');
const { hashPassword } = require('../utils/passwordUtils');
const { success, error } = require('../utils/responseHelper');

class UserController {
    static async listUsers(req, res, next) {
        try {
            const { search, role_id, status } = req.query;
            const users = await UserModel.listAll({
                search,
                roleId: role_id ? parseInt(role_id, 10) : null,
                status
            });
            return success(res, { users });
        } catch (err) {
            next(err);
        }
    }

    static async getUser(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const user = await UserModel.findById(id);
            if (!user) {
                return error(res, 'Usuário não encontrado.', 404, 'NOT_FOUND');
            }
            const cards = await RfidCardModel.listByUserId(id);
            const permissions = await AccessPermissionModel.listAll({ userId: id });

            return success(res, { user, cards, permissions });
        } catch (err) {
            next(err);
        }
    }

    static async createUser(req, res, next) {
        try {
            const { role_id, name, email, password, job_title, institutional_id, status } = req.body;

            if (!name || !email || !password || !role_id) {
                return error(res, 'Nome, e-mail, senha e perfil são obrigatórios.', 400);
            }

            const existing = await UserModel.findByEmail(email);
            if (existing) {
                return error(res, 'Já existe um usuário cadastrado com este e-mail.', 409, 'EMAIL_EXISTS');
            }

            const password_hash = await hashPassword(password);
            const newUserId = await UserModel.create({
                role_id: parseInt(role_id, 10),
                name,
                email,
                password_hash,
                job_title: job_title || 'PROFESSOR',
                institutional_id,
                status: status || 'ACTIVE'
            });

            const createdUser = await UserModel.findById(newUserId);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'CREATE_USER',
                targetType: 'USER',
                targetId: newUserId,
                details: { name: createdUser.name, email: createdUser.email, role: createdUser.role_name },
                ipAddress: req.ip
            });

            return success(res, { user: createdUser }, 'Usuário cadastrado com sucesso.', 201);
        } catch (err) {
            next(err);
        }
    }

    static async updateUser(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const { role_id, name, email, job_title, institutional_id, status, password } = req.body;

            const existing = await UserModel.findById(id);
            if (!existing) {
                return error(res, 'Usuário não encontrado.', 404, 'NOT_FOUND');
            }

            // Se alterou e-mail, checar se não conflita com outro
            if (email && email.toLowerCase() !== existing.email.toLowerCase()) {
                const emailConflict = await UserModel.findByEmail(email);
                if (emailConflict && emailConflict.id !== id) {
                    return error(res, 'Já existe outro usuário cadastrado com este e-mail.', 409, 'EMAIL_EXISTS');
                }
            }

            await UserModel.update(id, {
                role_id: role_id ? parseInt(role_id, 10) : existing.role_id,
                name: name || existing.name,
                email: email || existing.email,
                job_title: job_title || existing.job_title,
                institutional_id: institutional_id !== undefined ? institutional_id : existing.institutional_id,
                status: status || existing.status,
                avatar_url: existing.avatar_url
            });

            if (password && password.trim().length >= 6) {
                const password_hash = await hashPassword(password.trim());
                await UserModel.updatePassword(id, password_hash);
            }

            const updatedUser = await UserModel.findById(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'UPDATE_USER',
                targetType: 'USER',
                targetId: id,
                details: { name: updatedUser.name, email: updatedUser.email },
                ipAddress: req.ip
            });

            return success(res, { user: updatedUser }, 'Dados do usuário atualizados com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async toggleUserStatus(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const user = await UserModel.findById(id);
            if (!user) {
                return error(res, 'Usuário não encontrado.', 404, 'NOT_FOUND');
            }

            // Não permitir que o admin desative a si próprio
            if (user.id === req.user.id) {
                return error(res, 'Você não pode desativar a sua própria conta de administrador.', 400);
            }

            const newStatus = user.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
            await UserModel.updateStatus(id, newStatus);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'TOGGLE_USER_STATUS',
                targetType: 'USER',
                targetId: id,
                details: { previousStatus: user.status, newStatus },
                ipAddress: req.ip
            });

            return success(res, { id, status: newStatus }, `Conta de usuário ${newStatus === 'ACTIVE' ? 'ativada' : 'desativada'} com sucesso.`);
        } catch (err) {
            next(err);
        }
    }

    static async getUserCards(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const cards = await RfidCardModel.listByUserId(id);
            return success(res, { cards });
        } catch (err) {
            next(err);
        }
    }

    static async getUserPermissions(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const permissions = await AccessPermissionModel.listAll({ userId: id });
            return success(res, { permissions });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = UserController;
