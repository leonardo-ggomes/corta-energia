const NotificationModel = require('../models/NotificationModel');

class NotificationService {
    static async notify({ title, message, severity = 'INFO', deviceId = null, roomId = null, accessLogId = null }) {
        try {
            return await NotificationModel.create({
                title,
                message,
                severity,
                device_id: deviceId,
                room_id: roomId,
                access_log_id: accessLogId
            });
        } catch (err) {
            console.error('[NotificationService] Erro ao gravar notificação:', err.message);
        }
    }
}

module.exports = NotificationService;
