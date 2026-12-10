const db = require('../config/db');

class RoomModel {
    static async findById(id) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('rooms').doc(String(id)).get();
            return doc.exists ? { id: Number(doc.id), ...doc.data() } : null;
        }
        return db.get('SELECT * FROM rooms WHERE id = ?', [id]);
    }

    static async findByCode(roomCode) {
        if (db.isFirebase && db.isFirebase()) {
            const targetCode = String(roomCode).trim().toUpperCase();
            const snap = await db.firestore.collection('rooms')
                .where('room_code', '==', targetCode)
                .limit(1)
                .get();
            if (snap.empty) return null;
            const doc = snap.docs[0];
            return { id: Number(doc.id), ...doc.data() };
        }
        return db.get('SELECT * FROM rooms WHERE LOWER(room_code) = LOWER(?)', [roomCode.trim()]);
    }

    static async listAll({ search = '', status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [roomsSnap, devicesSnap, permsSnap, usersSnap] = await Promise.all([
                db.firestore.collection('rooms').get(),
                db.firestore.collection('devices').get(),
                db.firestore.collection('access_permissions').where('status', '==', 'ACTIVE').get(),
                db.firestore.collection('users').get()
            ]);

            const activeUsersSet = new Set();
            usersSnap.docs.forEach(u => {
                if (u.data().status === 'ACTIVE') {
                    activeUsersSet.add(Number(u.id));
                }
            });

            const devicesCountMap = {};
            const onlineDevicesCountMap = {};
            devicesSnap.docs.forEach(d => {
                const data = d.data();
                const rid = data.room_id;
                devicesCountMap[rid] = (devicesCountMap[rid] || 0) + 1;
                if (data.connection_status === 'ONLINE') {
                    onlineDevicesCountMap[rid] = (onlineDevicesCountMap[rid] || 0) + 1;
                }
            });

            const authorizedUsersCountMap = {};
            permsSnap.docs.forEach(p => {
                const data = p.data();
                if (activeUsersSet.has(Number(data.user_id))) {
                    const rid = data.room_id;
                    authorizedUsersCountMap[rid] = (authorizedUsersCountMap[rid] || 0) + 1;
                }
            });

            const term = search ? search.trim().toLowerCase() : '';

            let list = roomsSnap.docs.map(doc => {
                const data = doc.data();
                const id = Number(doc.id);
                return {
                    id,
                    ...data,
                    devices_count: devicesCountMap[id] || 0,
                    online_devices_count: onlineDevicesCountMap[id] || 0,
                    authorized_users_count: authorizedUsersCountMap[id] || 0
                };
            });

            if (status) {
                list = list.filter(r => r.status === status);
            }

            if (term) {
                list = list.filter(r =>
                    (r.room_code && r.room_code.toLowerCase().includes(term)) ||
                    (r.name && r.name.toLowerCase().includes(term)) ||
                    (r.block && r.block.toLowerCase().includes(term))
                );
            }

            list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return list;
        }

        let sql = `
            SELECT r.*,
                   (SELECT COUNT(*) FROM devices d WHERE d.room_id = r.id) AS devices_count,
                   (SELECT COUNT(*) FROM devices d WHERE d.room_id = r.id AND d.connection_status = 'ONLINE') AS online_devices_count,
                   (SELECT COUNT(*) FROM access_permissions p INNER JOIN users u ON p.user_id = u.id WHERE p.room_id = r.id AND p.status = 'ACTIVE' AND u.status = 'ACTIVE') AS authorized_users_count
            FROM rooms r
            WHERE 1=1
        `;
        const params = [];

        if (search) {
            sql += ` AND (r.room_code LIKE ? OR r.name LIKE ? OR r.block LIKE ?)`;
            const term = `%${search.trim()}%`;
            params.push(term, term, term);
        }

        if (status) {
            sql += ` AND r.status = ?`;
            params.push(status);
        }

        sql += ` ORDER BY r.name ASC`;
        return db.query(sql, params);
    }

    static async create({ room_code, name, block = null, description = null, status = 'ACTIVE' }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('rooms');
            const now = new Date().toISOString();

            const newRoom = {
                id: nextId,
                room_code: room_code.trim().toUpperCase(),
                name: name.trim(),
                block: block ? block.trim() : null,
                description: description ? description.trim() : null,
                status: status || 'ACTIVE',
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('rooms').doc(String(nextId)).set(newRoom);
            return nextId;
        }

        const sql = `
            INSERT INTO rooms (room_code, name, block, description, status)
            VALUES (?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            room_code.trim().toUpperCase(),
            name.trim(),
            block ? block.trim() : null,
            description ? description.trim() : null,
            status
        ]);
        return result.lastInsertRowid;
    }

    static async update(id, { room_code, name, block, description, status }) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('rooms').doc(String(id));
            const existing = await docRef.get();
            if (!existing.exists) return false;

            const updateData = {
                room_code: room_code ? room_code.trim().toUpperCase() : undefined,
                name: name ? name.trim() : undefined,
                block: block ? block.trim() : null,
                description: description ? description.trim() : null,
                status,
                updated_at: new Date().toISOString()
            };

            await docRef.update(updateData);
            return true;
        }

        const sql = `
            UPDATE rooms
            SET room_code = ?, name = ?, block = ?, description = ?, status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [
            room_code.trim().toUpperCase(),
            name.trim(),
            block ? block.trim() : null,
            description ? description.trim() : null,
            status,
            id
        ]);
        return result.changes > 0;
    }

    static async updateStatus(id, status) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('rooms').doc(String(id));
            await docRef.update({
                status,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE rooms SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [status, id]);
        return result.changes > 0;
    }

    static async getAuthorizedUsers(roomId) {
        if (db.isFirebase && db.isFirebase()) {
            const permsSnap = await db.firestore.collection('access_permissions')
                .where('room_id', '==', Number(roomId))
                .where('status', '==', 'ACTIVE')
                .get();

            const userPromises = permsSnap.docs.map(async pDoc => {
                const perm = pDoc.data();
                const uDoc = await db.firestore.collection('users').doc(String(perm.user_id)).get();
                if (uDoc.exists && uDoc.data().status === 'ACTIVE') {
                    const uData = uDoc.data();
                    return {
                        id: Number(uDoc.id),
                        name: uData.name,
                        email: uData.email,
                        job_title: uData.job_title,
                        institutional_id: uData.institutional_id,
                        permission_id: Number(pDoc.id),
                        granted_at: perm.created_at
                    };
                }
                return null;
            });

            const users = (await Promise.all(userPromises)).filter(Boolean);
            users.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return users;
        }

        const sql = `
            SELECT u.id, u.name, u.email, u.job_title, u.institutional_id, p.id AS permission_id, p.created_at AS granted_at
            FROM access_permissions p
            INNER JOIN users u ON p.user_id = u.id
            WHERE p.room_id = ? AND p.status = 'ACTIVE' AND u.status = 'ACTIVE'
            ORDER BY u.name ASC
        `;
        return db.query(sql, [roomId]);
    }

    static async getAttachedDevices(roomId) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('devices')
                .where('room_id', '==', Number(roomId))
                .get();

            const devices = snap.docs.map(doc => {
                const d = doc.data();
                return {
                    id: Number(doc.id),
                    device_id: d.device_id,
                    name: d.name,
                    status: d.status,
                    connection_status: d.connection_status,
                    last_heartbeat_at: d.last_heartbeat_at || null,
                    firmware_version: d.firmware_version || '1.0.0',
                    ip_address: d.ip_address || null
                };
            });

            devices.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return devices;
        }

        const sql = `
            SELECT d.id, d.device_id, d.name, d.status, d.connection_status, d.last_heartbeat_at, d.firmware_version, d.ip_address
            FROM devices d
            WHERE d.room_id = ?
            ORDER BY d.name ASC
        `;
        return db.query(sql, [roomId]);
    }

    static async count({ status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            let query = db.firestore.collection('rooms');
            if (status) {
                query = query.where('status', '==', status);
            }
            const snap = await query.get();
            return snap.size;
        }

        let sql = 'SELECT COUNT(*) AS total FROM rooms WHERE 1=1';
        const params = [];
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        const row = await db.get(sql, params);
        return row ? row.total : 0;
    }
}

module.exports = RoomModel;
