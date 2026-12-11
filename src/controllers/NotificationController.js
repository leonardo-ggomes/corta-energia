const NotificationModel = require('../models/NotificationModel');
const { success, error } = require('../utils/responseHelper');

class NotificationController {
    static async listNotifications(req, res, next) {
        try {
            const { limit, unread_only } = req.query;
            const notifications = await NotificationModel.listAll({
                limit: limit ? parseInt(limit, 10) : 20,
                unreadOnly: unread_only === 'true' || unread_only === '1'
            });
            const unreadCount = await NotificationModel.countUnread();

            return success(res, { notifications, unreadCount });
        } catch (err) {
            next(err);
        }
    }

    static async markAsRead(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            await NotificationModel.markAsRead(id);
            return success(res, { id }, 'Notificação marcada como lida.');
        } catch (err) {
            next(err);
        }
    }

    static async markAllAsRead(req, res, next) {
        try {
            const affected = await NotificationModel.markAllAsRead();
            return success(res, { affected }, 'Todas as notificações foram marcadas como lidas.');
        } catch (err) {
            next(err);
        }
    }
}

module.exports = NotificationController;
