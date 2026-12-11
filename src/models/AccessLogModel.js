const db = require('../config/db');
const moment = require('moment-timezone');

class AccessLogModel {
    static async create({
        request_id,
        device_id = null,
        room_id = null,
        user_id = null,
        card_id = null,
        device_code_received,
        rfid_uid_received,
        decision,
        reason_code,
        door_open_confirmed_at = null,
        ip_address = null
    }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('access_logs');
            const now = moment().tz('America/Sao_Paulo').format('YYYY-MM-DD HH:mm:ss');

            const newLog = {
                id: nextId,
                request_id: String(request_id).trim(),
                device_id: device_id ? Number(device_id) : null,
                room_id: room_id ? Number(room_id) : null,
                user_id: user_id ? Number(user_id) : null,
                card_id: card_id ? Number(card_id) : null,
                device_code_received: String(device_code_received || '').trim(),
                rfid_uid_received: String(rfid_uid_received || '').trim(),
                decision: String(decision || '').trim().toUpperCase(),
                reason_code: String(reason_code || '').trim(),
                door_open_confirmed_at: door_open_confirmed_at || null,
                ip_address: ip_address || null,
                created_at: now
            };

            await db.firestore.collection('access_logs').doc(String(nextId)).set(newLog);
            return nextId;
        }

        const sql = `
            INSERT INTO access_logs (
                request_id, device_id, room_id, user_id, card_id,
                device_code_received, rfid_uid_received,
                decision, reason_code, door_open_confirmed_at, ip_address
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            request_id,
            device_id,
            room_id,
            user_id,
            card_id,
            device_code_received,
            rfid_uid_received,
            decision,
            reason_code,
            door_open_confirmed_at,
            ip_address
        ]);
        return result.lastInsertRowid;
    }

    static async findByRequestId(requestId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_logs')
                .where('request_id', '==', String(requestId).trim())
                .limit(1)
                .get();

            if (snap.empty) return null;
            const doc = snap.docs[0];
            return { id: Number(doc.id), ...doc.data() };
        }

        return db.get('SELECT * FROM access_logs WHERE request_id = ?', [requestId]);
    }

    static async confirmDoorOpen(requestId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_logs')
                .where('request_id', '==', String(requestId).trim())
                .limit(1)
                .get();

            if (snap.empty) return false;
            const docRef = snap.docs[0].ref;
            await docRef.update({
                door_open_confirmed_at: moment()
                .tz('America/Sao_Paulo')
                .format('YYYY-MM-DD HH:mm:ss')
            });
            return true;
        }

        const sql = `
            UPDATE access_logs
            SET door_open_confirmed_at = ?
            WHERE request_id = ?
        `;

        const result = await db.run(sql, [now, requestId]);
        return result.changes > 0;
    }

    static async listAll({
        roomId = null,
        userId = null,
        deviceId = null,
        decision = null,
        startDate = null,
        endDate = null,
        search = '',
        limit = 50,
        offset = 0
    } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [logsSnap, roomsSnap, devicesSnap, usersSnap, cardsSnap] = await Promise.all([
                db.firestore.collection('access_logs').get(),
                db.firestore.collection('rooms').get(),
                db.firestore.collection('devices').get(),
                db.firestore.collection('users').get(),
                db.firestore.collection('rfid_cards').get()
            ]);

            const roomsMap = {};
            roomsSnap.docs.forEach(d => roomsMap[d.id] = d.data());

            const devicesMap = {};
            devicesSnap.docs.forEach(d => devicesMap[d.id] = d.data());

            const usersMap = {};
            usersSnap.docs.forEach(d => usersMap[d.id] = d.data());

            const cardsMap = {};
            cardsSnap.docs.forEach(d => cardsMap[d.id] = d.data());

            const term = search ? search.trim().toLowerCase() : '';

            let list = logsSnap.docs.map(doc => {
                const log = { id: Number(doc.id), ...doc.data() };
                const room = roomsMap[log.room_id];
                const device = devicesMap[log.device_id];
                const user = usersMap[log.user_id];
                const card = cardsMap[log.card_id];

                return {
                    log_id: log.id,
                    request_id: log.request_id,
                    event_time: log.created_at,
                    decision: log.decision,
                    reason_code: log.reason_code,
                    rfid_uid_received: log.rfid_uid_received,
                    device_code_received: log.device_code_received,
                    door_open_confirmed_at: log.door_open_confirmed_at,
                    ip_address: log.ip_address,

                    room_id: room ? Number(log.room_id) : null,
                    room_code: room ? (room.room_code || 'N/A') : 'N/A',
                    room_name: room ? (room.name || 'Sala Desconhecida') : 'Sala Desconhecida',
                    room_block: room ? room.block : null,

                    device_internal_id: device ? Number(log.device_id) : null,
                    registered_device_code: device ? device.device_id : null,
                    device_name: device ? (device.name || 'Dispositivo Não Identificado') : 'Dispositivo Não Identificado',
                    device_connection_status: device ? device.connection_status : null,

                    user_id: user ? Number(log.user_id) : null,
                    user_name: user ? (user.name || 'Usuário Não Identificado') : 'Usuário Não Identificado',
                    user_email: user ? user.email : null,
                    user_job_title: user ? user.job_title : null,
                    user_status: user ? user.status : null,

                    card_id: card ? Number(log.card_id) : null,
                    card_label: card ? card.label : null,
                    card_status: card ? card.status : null
                };
            });

            if (roomId) {
                list = list.filter(l => Number(l.room_id) === Number(roomId));
            }

            if (userId) {
                list = list.filter(l => Number(l.user_id) === Number(userId));
            }

            if (deviceId) {
                list = list.filter(l =>
                    Number(l.device_internal_id) === Number(deviceId) ||
                    l.device_code_received === String(deviceId)
                );
            }

            if (decision) {
                const decTarget = decision.toUpperCase();
                list = list.filter(l => l.decision === decTarget);
            }

            if (startDate) {
                const sDate = new Date(startDate).getTime();
                list = list.filter(l => new Date(l.event_time).getTime() >= sDate);
            }

            if (endDate) {
                const eDate = new Date(endDate).getTime();
                list = list.filter(l => new Date(l.event_time).getTime() <= eDate);
            }

            if (term) {
                list = list.filter(l =>
                    (l.user_name && l.user_name.toLowerCase().includes(term)) ||
                    (l.room_name && l.room_name.toLowerCase().includes(term)) ||
                    (l.registered_device_code && l.registered_device_code.toLowerCase().includes(term)) ||
                    (l.rfid_uid_received && l.rfid_uid_received.toLowerCase().includes(term)) ||
                    (l.request_id && l.request_id.toLowerCase().includes(term))
                );
            }

            list.sort((a, b) => new Date(b.event_time || 0) - new Date(a.event_time || 0));

            const parsedOffset = parseInt(offset, 10) || 0;
            const parsedLimit = parseInt(limit, 10) || 50;

            return list.slice(parsedOffset, parsedOffset + parsedLimit);
        }

        let sql = `
            SELECT * FROM vw_access_log_details
            WHERE 1=1
        `;
        const params = [];

        if (roomId) {
            sql += ' AND room_id = ?';
            params.push(roomId);
        }

        if (userId) {
            sql += ' AND user_id = ?';
            params.push(userId);
        }

        if (deviceId) {
            sql += ' AND (device_internal_id = ? OR device_code_received = ?)';
            params.push(deviceId, String(deviceId));
        }

        if (decision) {
            sql += ' AND decision = ?';
            params.push(decision.toUpperCase());
        }

        if (startDate) {
            sql += ' AND event_time >= ?';
            params.push(startDate);
        }

        if (endDate) {
            sql += ' AND event_time <= ?';
            params.push(endDate);
        }

        if (search) {
            sql += ` AND (user_name LIKE ? OR room_name LIKE ? OR registered_device_code LIKE ? OR rfid_uid_received LIKE ? OR request_id LIKE ?)`;
            const term = `%${search.trim()}%`;
            params.push(term, term, term, term, term);
        }

        sql += ' ORDER BY event_time DESC LIMIT ? OFFSET ?';
        params.push(parseInt(limit, 10), parseInt(offset, 10));

        return db.query(sql, params);
    }

    static async listByUserId(userId, { limit = 30, offset = 0 } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            return this.listAll({ userId: Number(userId), limit, offset });
        }

        const sql = `
            SELECT * FROM vw_access_log_details
            WHERE user_id = ?
            ORDER BY event_time DESC
            LIMIT ? OFFSET ?
        `;
        return db.query(sql, [userId, parseInt(limit, 10), parseInt(offset, 10)]);
    }

    static getBrazilDateTime() {
        return moment()
            .tz('America/Sao_Paulo')
            .format('YYYY-MM-DD HH:mm:ss');
    }

    static async getSummaryStats() {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_logs').get();
            let totalAttempts = 0;
            let totalApproved = 0;
            let totalDenied = 0;
            let totalError = 0;

            snap.docs.forEach(doc => {
                totalAttempts++;
                const dec = doc.data().decision;
                if (dec === 'APPROVED') totalApproved++;
                else if (dec === 'DENIED') totalDenied++;
                else if (dec === 'ERROR') totalError++;
            });

            return {
                totalAttempts,
                totalApproved,
                totalDenied,
                totalError
            };
        }

        const totalRows = await db.get(`
            SELECT 
                COUNT(*) AS total_attempts,
                SUM(CASE WHEN decision = 'APPROVED' THEN 1 ELSE 0 END) AS total_approved,
                SUM(CASE WHEN decision = 'DENIED' THEN 1 ELSE 0 END) AS total_denied,
                SUM(CASE WHEN decision = 'ERROR' THEN 1 ELSE 0 END) AS total_error
            FROM access_logs
        `);

        return {
            totalAttempts: totalRows ? Number(totalRows.total_attempts) || 0 : 0,
            totalApproved: totalRows ? Number(totalRows.total_approved) || 0 : 0,
            totalDenied: totalRows ? Number(totalRows.total_denied) || 0 : 0,
            totalError: totalRows ? Number(totalRows.total_error) || 0 : 0
        };
    }
}

module.exports = AccessLogModel;
