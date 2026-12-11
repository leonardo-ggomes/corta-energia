const AuditLogModel = require('../models/AuditLogModel');

class AuditService {
    static async log({ actorUserId, action, targetType, targetId, details = null, ipAddress = null }) {
        try {
            await AuditLogModel.create({
                actor_user_id: actorUserId,
                action,
                target_type: targetType,
                target_id: targetId,
                details,
                ip_address: ipAddress
            });
        } catch (err) {
            console.error('[AuditService] Erro ao gravar auditoria:', err.message);
        }
    }
}

module.exports = AuditService;
