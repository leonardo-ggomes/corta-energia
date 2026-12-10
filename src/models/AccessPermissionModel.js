const db = require('../config/db');

class AccessPermissionModel {
    /**
     * Verifica se o usuário possui permissão ativa para acessar a sala especificada
     * REGRA: Status deve ser 'ACTIVE' (sem datas de início ou término)
     * @param {number} userId 
     * @param {number} roomId 
     * @returns {Promise<boolean>}
     */
    static async checkPermission(userId, roomId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_permissions')
                .where('user_id', '==', Number(userId))
                .where('room_id', '==', Number(roomId))
                .where('status', '==', 'ACTIVE')
                .limit(1)
                .get();

            return !snap.empty;
        }

        const sql = `
            SELECT id FROM access_permissions
            WHERE user_id = ? AND room_id = ? AND status = 'ACTIVE'
        `;
        const row = await db.get(sql, [userId, roomId]);
        return !!row;
    }

    static async findById(id) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('access_permissions').doc(String(id)).get();
            if (!doc.exists) return null;

            const p = { id: Number(doc.id), ...doc.data() };
            const [uDoc, rDoc, gDoc] = await Promise.all([
                p.user_id ? db.firestore.collection('users').doc(String(p.user_id)).get() : null,
                p.room_id ? db.firestore.collection('rooms').doc(String(p.room_id)).get() : null,
                p.granted_by_user_id ? db.firestore.collection('users').doc(String(p.granted_by_user_id)).get() : null
            ]);

            if (uDoc && uDoc.exists) {
                p.user_name = uDoc.data().name;
                p.user_email = uDoc.data().email;
            }
            if (rDoc && rDoc.exists) {
                p.room_name = rDoc.data().name;
                p.room_code = rDoc.data().room_code;
                p.room_block = rDoc.data().block;
            }
            if (gDoc && gDoc.exists) {
                p.granted_by_name = gDoc.data().name;
            }

            return p;
        }

        const sql = `
            SELECT p.*, u.name AS user_name, u.email AS user_email,
                   r.name AS room_name, r.room_code, r.block AS room_block,
                   g.name AS granted_by_name
            FROM access_permissions p
            INNER JOIN users u ON p.user_id = u.id
            INNER JOIN rooms r ON p.room_id = r.id
            LEFT JOIN users g ON p.granted_by_user_id = g.id
            WHERE p.id = ?
        `;
        return db.get(sql, [id]);
    }

    static async findByUserAndRoom(userId, roomId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_permissions')
                .where('user_id', '==', Number(userId))
                .where('room_id', '==', Number(roomId))
                .limit(1)
                .get();

            if (snap.empty) return null;
            const doc = snap.docs[0];
            return { id: Number(doc.id), ...doc.data() };
        }

        return db.get(
            'SELECT * FROM access_permissions WHERE user_id = ? AND room_id = ?',
            [userId, roomId]
        );
    }

    static async listAll({ userId = null, roomId = null, status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [permsSnap, usersSnap, roomsSnap] = await Promise.all([
                db.firestore.collection('access_permissions').get(),
                db.firestore.collection('users').get(),
                db.firestore.collection('rooms').get()
            ]);

            const usersMap = {};
            usersSnap.docs.forEach(doc => {
                usersMap[doc.id] = doc.data();
            });

            const roomsMap = {};
            roomsSnap.docs.forEach(doc => {
                roomsMap[doc.id] = doc.data();
            });

            let list = permsSnap.docs.map(doc => {
                const p = { id: Number(doc.id), ...doc.data() };
                const user = usersMap[p.user_id];
                const room = roomsMap[p.room_id];
                const grantor = usersMap[p.granted_by_user_id];

                p.user_name = user ? user.name : null;
                p.user_email = user ? user.email : null;
                p.user_job_title = user ? user.job_title : null;
                p.user_status = user ? user.status : null;

                p.room_name = room ? room.name : null;
                p.room_code = room ? room.room_code : null;
                p.room_block = room ? room.block : null;
                p.room_status = room ? room.status : null;

                p.granted_by_name = grantor ? grantor.name : null;
                return p;
            });

            if (userId) {
                list = list.filter(p => Number(p.user_id) === Number(userId));
            }

            if (roomId) {
                list = list.filter(p => Number(p.room_id) === Number(roomId));
            }

            if (status) {
                list = list.filter(p => p.status === status);
            }

            list.sort((a, b) => {
                const cmpUser = (a.user_name || '').localeCompare(b.user_name || '');
                if (cmpUser !== 0) return cmpUser;
                return (a.room_name || '').localeCompare(b.room_name || '');
            });

            return list;
        }

        let sql = `
            SELECT p.id, p.user_id, p.room_id, p.status, p.created_at, p.updated_at,
                   u.name AS user_name, u.email AS user_email, u.job_title AS user_job_title, u.status AS user_status,
                   r.name AS room_name, r.room_code, r.block AS room_block, r.status AS room_status,
                   g.name AS granted_by_name
            FROM access_permissions p
            INNER JOIN users u ON p.user_id = u.id
            INNER JOIN rooms r ON p.room_id = r.id
            LEFT JOIN users g ON p.granted_by_user_id = g.id
            WHERE 1=1
        `;
        const params = [];

        if (userId) {
            sql += ' AND p.user_id = ?';
            params.push(userId);
        }

        if (roomId) {
            sql += ' AND p.room_id = ?';
            params.push(roomId);
        }

        if (status) {
            sql += ' AND p.status = ?';
            params.push(status);
        }

        sql += ' ORDER BY u.name ASC, r.name ASC';
        return db.query(sql, params);
    }

    static async grant({ userId, roomId, grantedByUserId = null }) {
        if (db.isFirebase && db.isFirebase()) {
            const existing = await this.findByUserAndRoom(userId, roomId);
            const now = new Date().toISOString();

            if (existing) {
                const docRef = db.firestore.collection('access_permissions').doc(String(existing.id));
                await docRef.update({
                    status: 'ACTIVE',
                    granted_by_user_id: grantedByUserId ? Number(grantedByUserId) : null,
                    updated_at: now
                });
                return existing.id;
            }

            const nextId = await db.getNextSequence('access_permissions');
            const newPerm = {
                id: nextId,
                user_id: Number(userId),
                room_id: Number(roomId),
                status: 'ACTIVE',
                granted_by_user_id: grantedByUserId ? Number(grantedByUserId) : null,
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('access_permissions').doc(String(nextId)).set(newPerm);
            return nextId;
        }

        const existing = await this.findByUserAndRoom(userId, roomId);
        if (existing) {
            const sql = `
                UPDATE access_permissions
                SET status = 'ACTIVE', granted_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `;
            await db.run(sql, [grantedByUserId, existing.id]);
            return existing.id;
        }

        const sql = `
            INSERT INTO access_permissions (user_id, room_id, status, granted_by_user_id)
            VALUES (?, ?, 'ACTIVE', ?)
        `;
        const result = await db.run(sql, [userId, roomId, grantedByUserId]);
        return result.lastInsertRowid;
    }

    static async revoke(id) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('access_permissions').doc(String(id));
            await docRef.update({
                status: 'REVOKED',
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `
            UPDATE access_permissions
            SET status = 'REVOKED', updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [id]);
        return result.changes > 0;
    }

    static async revokeByUserAndRoom(userId, roomId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('access_permissions')
                .where('user_id', '==', Number(userId))
                .where('room_id', '==', Number(roomId))
                .get();

            if (snap.empty) return false;
            const now = new Date().toISOString();
            const batch = db.firestore.batch();
            snap.docs.forEach(doc => {
                batch.update(doc.ref, {
                    status: 'REVOKED',
                    updated_at: now
                });
            });
            await batch.commit();
            return true;
        }

        const sql = `
            UPDATE access_permissions
            SET status = 'REVOKED', updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ? AND room_id = ?
        `;
        const result = await db.run(sql, [userId, roomId]);
        return result.changes > 0;
    }
}

module.exports = AccessPermissionModel;
