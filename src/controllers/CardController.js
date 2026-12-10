const RfidCardModel = require('../models/RfidCardModel');
const UserModel = require('../models/UserModel');
const AuditService = require('../services/AuditService');
const EnrollmentService = require('../services/EnrollmentService');
const { success, error } = require('../utils/responseHelper');

const VALID_CARD_STATUSES = ['ACTIVE', 'INACTIVE', 'LOST', 'REVOKED'];

function normalizeAndValidateUid(rfidUid) {
    const cleanUid = String(rfidUid || '').trim().toUpperCase();
    if (!/^[0-9A-F]{4,32}$/i.test(cleanUid)) {
        return null;
    }
    return cleanUid;
}

class CardController {
    static async listCards(req, res, next) {
        try {
            const { search, status, user_id } = req.query;
            const cards = await RfidCardModel.listAll({
                search,
                status,
                userId: user_id ? parseInt(user_id, 10) : null
            });
            return success(res, { cards });
        } catch (err) {
            next(err);
        }
    }

    static async createCard(req, res, next) {
        try {
            const { user_id, rfid_uid, label, status } = req.body;

            if (!user_id || !rfid_uid) {
                return error(res, 'Usuário proprietário e UID do cartão RFID são obrigatórios.', 400);
            }

            const cleanUid = normalizeAndValidateUid(rfid_uid);
            if (!cleanUid) {
                return error(res, 'O UID do cartão RFID deve conter apenas caracteres hexadecimais (0-9, A-F) entre 4 e 32 dígitos.', 400, 'INVALID_UID_FORMAT');
            }

            const targetStatus = status || 'ACTIVE';
            if (!VALID_CARD_STATUSES.includes(targetStatus)) {
                return error(res, 'Status de cartão inválido. Use ACTIVE, INACTIVE, LOST ou REVOKED.', 400);
            }

            const existing = await RfidCardModel.findByUid(cleanUid);
            if (existing) {
                return error(res, `O cartão com UID ${cleanUid} já está cadastrado para o usuário ${existing.user_name}.`, 409, 'CARD_ALREADY_REGISTERED');
            }

            const user = await UserModel.findById(parseInt(user_id, 10));
            if (!user) {
                return error(res, 'Usuário proprietário não encontrado.', 404, 'USER_NOT_FOUND');
            }

            const newCardId = await RfidCardModel.create({
                user_id: user.id,
                rfid_uid: cleanUid,
                label: label || `Cartão de ${user.name.split(' ')[0]}`,
                status: targetStatus
            });

            const createdCard = await RfidCardModel.findById(newCardId);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'ASSOCIATE_RFID_CARD',
                targetType: 'CARD',
                targetId: newCardId,
                details: { rfid_uid: cleanUid, user_id: user.id, user_name: user.name },
                ipAddress: req.ip
            });

            return success(res, { card: createdCard }, 'Cartão RFID associado com sucesso.', 201);
        } catch (err) {
            next(err);
        }
    }

    static async updateCard(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const { user_id, rfid_uid, label, status } = req.body;

            const existing = await RfidCardModel.findById(id);
            if (!existing) {
                return error(res, 'Cartão RFID não encontrado.', 404, 'NOT_FOUND');
            }

            const targetUid = rfid_uid !== undefined ? normalizeAndValidateUid(rfid_uid) : existing.rfid_uid;
            if (!targetUid) {
                return error(res, 'O UID do cartão RFID deve conter apenas caracteres hexadecimais (0-9, A-F) entre 4 e 32 dígitos.', 400, 'INVALID_UID_FORMAT');
            }

            if (targetUid !== existing.rfid_uid) {
                const conflict = await RfidCardModel.findByUid(targetUid);
                if (conflict && Number(conflict.id) !== Number(id)) {
                    return error(res, `O cartão com UID ${targetUid} já está cadastrado para o usuário ${conflict.user_name}.`, 409, 'CARD_ALREADY_REGISTERED');
                }
            }

            const targetUserId = user_id !== undefined ? parseInt(user_id, 10) : existing.user_id;
            const user = await UserModel.findById(targetUserId);
            if (!user) {
                return error(res, 'Usuário proprietário não encontrado.', 404, 'USER_NOT_FOUND');
            }

            const targetStatus = status !== undefined ? status : existing.status;
            if (!VALID_CARD_STATUSES.includes(targetStatus)) {
                return error(res, 'Status de cartão inválido. Use ACTIVE, INACTIVE, LOST ou REVOKED.', 400);
            }

            const targetLabel = label !== undefined ? label : existing.label;

            await RfidCardModel.update(id, {
                user_id: user.id,
                rfid_uid: targetUid,
                label: targetLabel,
                status: targetStatus
            });

            const updatedCard = await RfidCardModel.findById(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'UPDATE_CARD',
                targetType: 'CARD',
                targetId: id,
                details: {
                    previous: { rfid_uid: existing.rfid_uid, user_id: existing.user_id, label: existing.label, status: existing.status },
                    updated: { rfid_uid: updatedCard.rfid_uid, user_id: updatedCard.user_id, label: updatedCard.label, status: updatedCard.status }
                },
                ipAddress: req.ip
            });

            return success(res, { card: updatedCard }, 'Cartão RFID atualizado com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async updateCardStatus(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const { status } = req.body;

            if (!VALID_CARD_STATUSES.includes(status)) {
                return error(res, 'Status de cartão inválido. Use ACTIVE, INACTIVE, LOST ou REVOKED.', 400);
            }

            const card = await RfidCardModel.findById(id);
            if (!card) {
                return error(res, 'Cartão RFID não encontrado.', 404, 'NOT_FOUND');
            }

            await RfidCardModel.updateStatus(id, status);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'UPDATE_CARD_STATUS',
                targetType: 'CARD',
                targetId: id,
                details: { rfid_uid: card.rfid_uid, previousStatus: card.status, newStatus: status },
                ipAddress: req.ip
            });

            return success(res, { id, status }, `Status do cartão atualizado para ${status}.`);
        } catch (err) {
            next(err);
        }
    }

    static async deleteCard(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const card = await RfidCardModel.findById(id);
            if (!card) {
                return error(res, 'Cartão RFID não encontrado.', 404, 'NOT_FOUND');
            }

            await RfidCardModel.delete(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'DELETE_CARD',
                targetType: 'CARD',
                targetId: id,
                details: { rfid_uid: card.rfid_uid, user_id: card.user_id, label: card.label },
                ipAddress: req.ip
            });

            return success(res, { id }, 'Cartão RFID excluído com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async revokeCard(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const card = await RfidCardModel.findById(id);
            if (!card) {
                return error(res, 'Cartão RFID não encontrado.', 404, 'NOT_FOUND');
            }

            await RfidCardModel.revoke(id);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'REVOKE_CARD',
                targetType: 'CARD',
                targetId: id,
                details: { rfid_uid: card.rfid_uid, user_id: card.user_id },
                ipAddress: req.ip
            });

            return success(res, { id, status: 'REVOKED' }, 'Cartão RFID revogado com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async startEnrollment(req, res, next) {
        try {
            const { device_id, ttl_ms } = req.body || {};
            const status = EnrollmentService.start({
                adminUserId: req.user.id,
                deviceId: device_id || null,
                ttlMs: ttl_ms
            });
            return success(res, status, 'Modo de leitura de cartão ativado. Encoste o cartão no leitor ESP32.');
        } catch (err) {
            next(err);
        }
    }

    static async stopEnrollment(req, res, next) {
        try {
            const status = EnrollmentService.stop();
            return success(res, status, 'Modo de leitura de cartão encerrado.');
        } catch (err) {
            next(err);
        }
    }

    static async getEnrollmentStatus(req, res, next) {
        try {
            const status = EnrollmentService.getStatus();
            return success(res, status);
        } catch (err) {
            next(err);
        }
    }
}

module.exports = CardController;
