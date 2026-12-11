const db = require('../config/db');

class RfidCardModel {
    static async findById(id) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('rfid_cards').doc(String(id)).get();
            if (!doc.exists) return null;

            const card = { id: Number(doc.id), ...doc.data() };
            if (card.user_id) {
                const uDoc = await db.firestore.collection('users').doc(String(card.user_id)).get();
                if (uDoc.exists) {
                    const uData = uDoc.data();
                    card.user_name = uData.name;
                    card.user_email = uData.email;
                    card.user_status = uData.status;
                    card.user_job_title = uData.job_title;
                }
            }
            return card;
        }

        const sql = `
            SELECT c.*, u.name AS user_name, u.email AS user_email, u.status AS user_status, u.job_title AS user_job_title
            FROM rfid_cards c
            INNER JOIN users u ON c.user_id = u.id
            WHERE c.id = ?
        `;
        return db.get(sql, [id]);
    }

    static async findByUid(rfidUid) {
        if (db.isFirebase && db.isFirebase()) {
            const targetUid = String(rfidUid).trim().toUpperCase();
            const snap = await db.firestore.collection('rfid_cards')
                .where('rfid_uid', '==', targetUid)
                .limit(1)
                .get();

            if (snap.empty) return null;

            const doc = snap.docs[0];
            const card = { id: Number(doc.id), ...doc.data() };
            if (card.user_id) {
                const uDoc = await db.firestore.collection('users').doc(String(card.user_id)).get();
                if (uDoc.exists) {
                    const uData = uDoc.data();
                    card.user_name = uData.name;
                    card.user_email = uData.email;
                    card.user_status = uData.status;
                    card.user_job_title = uData.job_title;
                }
            }
            return card;
        }

        const sql = `
            SELECT c.*, u.name AS user_name, u.email AS user_email, u.status AS user_status, u.job_title AS user_job_title
            FROM rfid_cards c
            INNER JOIN users u ON c.user_id = u.id
            WHERE UPPER(c.rfid_uid) = UPPER(?)
        `;
        return db.get(sql, [rfidUid.trim()]);
    }

    static async listByUserId(userId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('rfid_cards')
                .where('user_id', '==', Number(userId))
                .get();

            const cards = snap.docs.map(doc => ({ id: Number(doc.id), ...doc.data() }));
            cards.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            return cards;
        }

        const sql = `
            SELECT * FROM rfid_cards
            WHERE user_id = ?
            ORDER BY created_at DESC
        `;
        return db.query(sql, [userId]);
    }

    static async listAll({ search = '', status = null, userId = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [cardsSnap, usersSnap] = await Promise.all([
                db.firestore.collection('rfid_cards').get(),
                db.firestore.collection('users').get()
            ]);

            const usersMap = {};
            usersSnap.docs.forEach(doc => {
                usersMap[doc.id] = doc.data();
            });

            const term = search ? search.trim().toLowerCase() : '';

            let list = cardsSnap.docs.map(doc => {
                const c = { id: Number(doc.id), ...doc.data() };
                const user = usersMap[c.user_id];
                c.user_name = user ? user.name : null;
                c.user_email = user ? user.email : null;
                c.user_status = user ? user.status : null;
                c.user_job_title = user ? user.job_title : null;
                return c;
            });

            if (userId) {
                list = list.filter(c => Number(c.user_id) === Number(userId));
            }

            if (status) {
                list = list.filter(c => c.status === status);
            }

            if (term) {
                list = list.filter(c =>
                    (c.rfid_uid && c.rfid_uid.toLowerCase().includes(term)) ||
                    (c.label && c.label.toLowerCase().includes(term)) ||
                    (c.user_name && c.user_name.toLowerCase().includes(term)) ||
                    (c.user_email && c.user_email.toLowerCase().includes(term))
                );
            }

            list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            return list;
        }

        let sql = `
            SELECT c.*, u.name AS user_name, u.email AS user_email, u.status AS user_status, u.job_title AS user_job_title
            FROM rfid_cards c
            INNER JOIN users u ON c.user_id = u.id
            WHERE 1=1
        `;
        const params = [];

        if (userId) {
            sql += ` AND c.user_id = ?`;
            params.push(userId);
        }

        if (search) {
            sql += ` AND (c.rfid_uid LIKE ? OR c.label LIKE ? OR u.name LIKE ? OR u.email LIKE ?)`;
            const term = `%${search.trim()}%`;
            params.push(term, term, term, term);
        }

        if (status) {
            sql += ` AND c.status = ?`;
            params.push(status);
        }

        sql += ` ORDER BY c.created_at DESC`;
        return db.query(sql, params);
    }

    static async create({ user_id, rfid_uid, label = null, status = 'ACTIVE' }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('rfid_cards');
            const now = new Date().toISOString();

            const newCard = {
                id: nextId,
                user_id: Number(user_id),
                rfid_uid: rfid_uid.trim().toUpperCase(),
                label: label ? label.trim() : null,
                status: status || 'ACTIVE',
                issued_at: now,
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('rfid_cards').doc(String(nextId)).set(newCard);
            return nextId;
        }

        const sql = `
            INSERT INTO rfid_cards (user_id, rfid_uid, label, status)
            VALUES (?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            user_id,
            rfid_uid.trim().toUpperCase(),
            label ? label.trim() : null,
            status
        ]);
        return result.lastInsertRowid;
    }

    static async update(id, { user_id, rfid_uid, label = null, status = 'ACTIVE' }) {
        const cleanUid = rfid_uid.trim().toUpperCase();
        const cleanLabel = label && String(label).trim() ? String(label).trim() : null;

        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('rfid_cards').doc(String(id));
            await docRef.update({
                user_id: Number(user_id),
                rfid_uid: cleanUid,
                label: cleanLabel,
                status: status || 'ACTIVE',
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `
            UPDATE rfid_cards
            SET user_id = ?, rfid_uid = ?, label = ?, status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [Number(user_id), cleanUid, cleanLabel, status || 'ACTIVE', id]);
        return result.changes > 0;
    }

    static async delete(id) {
        if (db.isFirebase && db.isFirebase()) {
            await db.firestore.collection('rfid_cards').doc(String(id)).delete();
            return true;
        }

        const sql = `DELETE FROM rfid_cards WHERE id = ?`;
        const result = await db.run(sql, [id]);
        return result.changes > 0;
    }

    static async updateStatus(id, status) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('rfid_cards').doc(String(id));
            await docRef.update({
                status,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE rfid_cards SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [status, id]);
        return result.changes > 0;
    }

    static async revoke(id) {
        return this.updateStatus(id, 'REVOKED');
    }

    static async count({ status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            let query = db.firestore.collection('rfid_cards');
            if (status) {
                query = query.where('status', '==', status);
            }
            const snap = await query.get();
            return snap.size;
        }

        let sql = 'SELECT COUNT(*) AS total FROM rfid_cards WHERE 1=1';
        const params = [];
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        const row = await db.get(sql, params);
        return row ? row.total : 0;
    }
}

module.exports = RfidCardModel;
