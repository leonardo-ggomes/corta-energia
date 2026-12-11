const RoomModel = require('../models/RoomModel');
const DeviceModel = require('../models/DeviceModel');
const UserModel = require('../models/UserModel');
const RfidCardModel = require('../models/RfidCardModel');
const AccessLogModel = require('../models/AccessLogModel');
const NotificationModel = require('../models/NotificationModel');
const AccessPermissionModel = require('../models/AccessPermissionModel');
const { success } = require('../utils/responseHelper');

class DashboardController {
    static async getAdminMetrics(req, res, next) {
        try {
            const [
                totalRooms,
                activeRooms,
                totalDevices,
                onlineDevices,
                offlineDevices,
                totalUsers,
                activeCards,
                accessStats,
                recentLogs,
                recentNotifications
            ] = await Promise.all([
                RoomModel.count(),
                RoomModel.count({ status: 'ACTIVE' }),
                DeviceModel.count(),
                DeviceModel.count({ connectionStatus: 'ONLINE' }),
                DeviceModel.count({ connectionStatus: 'OFFLINE' }),
                UserModel.count(),
                RfidCardModel.count({ status: 'ACTIVE' }),
                AccessLogModel.getSummaryStats(),
                AccessLogModel.listAll({ limit: 10 }),
                NotificationModel.listAll({ limit: 5 })
            ]);

            return success(res, {
                summary: {
                    totalRooms,
                    activeRooms,
                    totalDevices,
                    onlineDevices,
                    offlineDevices,
                    totalUsers,
                    activeCards,
                    totalAttempts: accessStats.totalAttempts,
                    totalApproved: accessStats.totalApproved,
                    totalDenied: accessStats.totalDenied,
                    totalError: accessStats.totalError
                },
                recentLogs,
                recentNotifications
            });
        } catch (err) {
            next(err);
        }
    }

    static async getUserMetrics(req, res, next) {
        try {
            const userId = req.user.id;

            const [myLogs, myCards, myPermissions] = await Promise.all([
                AccessLogModel.listByUserId(userId, { limit: 10 }),
                RfidCardModel.listByUserId(userId),
                AccessPermissionModel.listAll({ userId, status: 'ACTIVE' })
            ]);

            const approvedCount = myLogs.filter(l => l.decision === 'APPROVED').length;
            const deniedCount = myLogs.filter(l => l.decision === 'DENIED').length;

            return success(res, {
                user: {
                    id: req.user.id,
                    name: req.user.name,
                    email: req.user.email,
                    job_title: req.user.job_title,
                    role_name: req.user.role_name
                },
                stats: {
                    totalMyLogs: myLogs.length,
                    approvedCount,
                    deniedCount,
                    allowedRoomsCount: myPermissions.length,
                    activeCardsCount: myCards.filter(c => c.status === 'ACTIVE').length
                },
                recentLogs: myLogs,
                myCards,
                myPermissions
            });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = DashboardController;
