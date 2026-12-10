const db = require('../config/db');

class AuditLogModel {
    static async create({ actor_user_id = null, action, target_type, target_id, details = null, ip_address = null }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('admin_audit_logs');
            const now = new Date().toISOString();
            const detailsString = details && typeof details === 'object' ? JSON.stringify(details) : (details || null);

            const newLog = {
                id: nextId,
                actor_user_id: actor_user_id ? Number(actor_user_id) : null,
                action,
                target_type,
                target_id: String(target_id),
                details: detailsString,
                ip_address: ip_address || null,
                created_at: now
            };

            await db.firestore.collection('admin_audit_logs').doc(String(nextId)).set(newLog);
            return nextId;
        }

        const detailsString = details && typeof details === 'object' ? JSON.stringify(details) : details;
        const sql = `
            INSERT INTO admin_audit_logs (actor_user_id, action, target_type, target_id, details, ip_address)
            VALUES (?, ?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            actor_user_id,
            action,
            target_type,
            String(target_id),
            detailsString,
            ip_address
        ]);
        return result.lastInsertRowid;
    }

    static async listAll({ limit = 50, offset = 0 } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [logsSnap, usersSnap] = await Promise.all([
                db.firestore.collection('admin_audit_logs').get(),
                db.firestore.collection('users').get()
            ]);

            const usersMap = {};
            usersSnap.docs.forEach(d => usersMap[d.id] = d.data());

            let list = logsSnap.docs.map(doc => {
                const a = { id: Number(doc.id), ...doc.data() };
                const user = usersMap[a.actor_user_id];
                a.actor_name = user ? user.name : null;
                a.actor_email = user ? user.email : null;
                return a;
            });

            list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

            const parsedOffset = parseInt(offset, 10) || 0;
            const parsedLimit = parseInt(limit, 10) || 50;

            return list.slice(parsedOffset, parsedOffset + parsedLimit);
        }

        const sql = `
            SELECT a.*, u.name AS actor_name, u.email AS actor_email
            FROM admin_audit_logs a
            LEFT JOIN users u ON a.actor_user_id = u.id
            ORDER BY a.created_at DESC
            LIMIT ? OFFSET ?
        `;
        return db.query(sql, [parseInt(limit, 10), parseInt(offset, 10)]);
    }
}

module.exports = AuditLogModel;
