const db = require('../config/db');

class NotificationModel {
    static async create({ title, message, severity = 'INFO', device_id = null, room_id = null, access_log_id = null }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('notifications');
            const now = new Date().toISOString();

            const newNotif = {
                id: nextId,
                title,
                message,
                severity: severity || 'INFO',
                read_status: 'UNREAD',
                device_id: device_id ? Number(device_id) : null,
                room_id: room_id ? Number(room_id) : null,
                access_log_id: access_log_id ? Number(access_log_id) : null,
                created_at: now
            };

            await db.firestore.collection('notifications').doc(String(nextId)).set(newNotif);
            return nextId;
        }

        const sql = `
            INSERT INTO notifications (title, message, severity, device_id, room_id, access_log_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [title, message, severity, device_id, room_id, access_log_id]);
        return result.lastInsertRowid;
    }

    static async listAll({ limit = 20, unreadOnly = false } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [notifsSnap, devicesSnap, roomsSnap] = await Promise.all([
                db.firestore.collection('notifications').get(),
                db.firestore.collection('devices').get(),
                db.firestore.collection('rooms').get()
            ]);

            const devicesMap = {};
            devicesSnap.docs.forEach(d => devicesMap[d.id] = d.data());

            const roomsMap = {};
            roomsSnap.docs.forEach(d => roomsMap[d.id] = d.data());

            let list = notifsSnap.docs.map(doc => {
                const n = { id: Number(doc.id), ...doc.data() };
                const device = devicesMap[n.device_id];
                const room = roomsMap[n.room_id];

                n.device_name = device ? device.name : null;
                n.device_code = device ? device.device_id : null;
                n.room_name = room ? room.name : null;
                n.room_code = room ? room.room_code : null;
                return n;
            });

            if (unreadOnly) {
                list = list.filter(n => n.read_status === 'UNREAD');
            }

            list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            const parsedLimit = parseInt(limit, 10) || 20;
            return list.slice(0, parsedLimit);
        }

        let sql = `
            SELECT n.*, d.name AS device_name, d.device_id AS device_code, r.name AS room_name, r.room_code
            FROM notifications n
            LEFT JOIN devices d ON n.device_id = d.id
            LEFT JOIN rooms r ON n.room_id = r.id
            WHERE 1=1
        `;
        const params = [];

        if (unreadOnly) {
            sql += " AND n.read_status = 'UNREAD'";
        }

        sql += ' ORDER BY n.created_at DESC LIMIT ?';
        params.push(parseInt(limit, 10));

        return db.query(sql, params);
    }

    static async markAsRead(id) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('notifications').doc(String(id));
            await docRef.update({
                read_status: 'READ'
            });
            return true;
        }

        const sql = "UPDATE notifications SET read_status = 'READ' WHERE id = ?";
        const result = await db.run(sql, [id]);
        return result.changes > 0;
    }

    static async markAllAsRead() {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('notifications')
                .where('read_status', '==', 'UNREAD')
                .get();

            if (snap.empty) return 0;
            const batch = db.firestore.batch();
            snap.docs.forEach(doc => {
                batch.update(doc.ref, { read_status: 'READ' });
            });
            await batch.commit();
            return snap.size;
        }

        const sql = "UPDATE notifications SET read_status = 'READ' WHERE read_status = 'UNREAD'";
        const result = await db.run(sql);
        return result.changes;
    }

    static async countUnread() {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('notifications')
                .where('read_status', '==', 'UNREAD')
                .get();
            return snap.size;
        }

        const row = await db.get("SELECT COUNT(*) AS unread FROM notifications WHERE read_status = 'UNREAD'");
        return row ? row.unread : 0;
    }
}

module.exports = NotificationModel;
