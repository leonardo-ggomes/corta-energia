const AuditLogModel = require('../models/AuditLogModel');
const { success } = require('../utils/responseHelper');

class AuditLogController {
    static async listLogs(req, res, next) {
        try {
            const { limit, offset } = req.query;
            const logs = await AuditLogModel.listAll({
                limit: limit ? parseInt(limit, 10) : 50,
                offset: offset ? parseInt(offset, 10) : 0
            });
            return success(res, { logs });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = AuditLogController;
