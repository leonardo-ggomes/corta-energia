const AccessLogModel = require('../models/AccessLogModel');
const RealtimeService = require('../services/RealtimeService');
const { success, error } = require('../utils/responseHelper');

class AccessLogController {
    /**
     * Listagem Geral de Logs para o Administrador (RF-02, RF-04, RF-09)
     */
    static async listAdminLogs(req, res, next) {
        try {
            const { room_id, user_id, device_id, decision, start_date, end_date, search, limit, offset } = req.query;

            const logs = await AccessLogModel.listAll({
                roomId: room_id ? parseInt(room_id, 10) : null,
                userId: user_id ? parseInt(user_id, 10) : null,
                deviceId: device_id || null,
                decision: decision || null,
                startDate: start_date || null,
                endDate: end_date || null,
                search: search || '',
                limit: limit ? parseInt(limit, 10) : 50,
                offset: offset ? parseInt(offset, 10) : 0
            });

            return success(res, { logs });
        } catch (err) {
            next(err);
        }
    }

    /**
     * Listagem Restrita Exclusiva do Próprio Usuário Autenticado (RF-05, RF-06)
     * Protege rigorosamente contra consulta a histórico de terceiros
     */
    static async listMyLogs(req, res, next) {
        try {
            const userId = req.user.id;
            const { limit, offset } = req.query;

            const logs = await AccessLogModel.listByUserId(userId, {
                limit: limit ? parseInt(limit, 10) : 30,
                offset: offset ? parseInt(offset, 10) : 0
            });

            return success(res, { logs, user: { id: req.user.id, name: req.user.name } });
        } catch (err) {
            next(err);
        }
    }

    /**
     * Stream em tempo real (Server-Sent Events) para atualização instantânea dos logs
     */
    static streamLogs(req, res) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') {
            res.flushHeaders();
        }

        const isAdmin = req.user && req.user.role_name === 'ADMIN';
        const userId = req.user ? Number(req.user.id) : null;
        const clientToken = { res, userId, isAdmin };

        RealtimeService.registerClient(clientToken);
        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

        const onAccessLog = (eventPayload) => {
            // Usuários comuns só recebem eventos dos seus próprios acessos (LGPD)
            if (!isAdmin && Number(eventPayload.user_id) !== userId) {
                return;
            }
            res.write(`event: access_log\ndata: ${JSON.stringify(eventPayload)}\n\n`);
        };

        const onRoomUsage = (eventPayload) => {
            // Uso de salas em tempo real é exclusivo para administradores
            if (!isAdmin) return;
            res.write(`event: room_usage\ndata: ${JSON.stringify(eventPayload)}\n\n`);
        };

        const onCardScanned = (eventPayload) => {
            // Leitura para cadastro de cartão é exclusiva para administradores
            if (!isAdmin) return;
            res.write(`event: card_scanned\ndata: ${JSON.stringify(eventPayload)}\n\n`);
        };

        RealtimeService.on('access_log', onAccessLog);
        RealtimeService.on('room_usage', onRoomUsage);
        RealtimeService.on('card_scanned', onCardScanned);

        const keepAliveTimer = setInterval(() => {
            res.write(': ping\n\n');
        }, 25000);

        req.on('close', () => {
            clearInterval(keepAliveTimer);
            RealtimeService.off('access_log', onAccessLog);
            RealtimeService.off('room_usage', onRoomUsage);
            RealtimeService.off('card_scanned', onCardScanned);
            RealtimeService.unregisterClient(clientToken);
        });
    }

    /**
     * Estatísticas resumidas de acessos para painéis
     */
    static async getStats(req, res, next) {
        try {
            const stats = await AccessLogModel.getSummaryStats();
            return success(res, { stats });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = AccessLogController;
