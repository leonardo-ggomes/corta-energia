const db = require('../config/db');

class DeviceModel {
    static async findById(id) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('devices').doc(String(id)).get();
            if (!doc.exists) return null;

            const device = { id: Number(doc.id), ...doc.data() };
            if (device.room_id) {
                const roomDoc = await db.firestore.collection('rooms').doc(String(device.room_id)).get();
                if (roomDoc.exists) {
                    const rData = roomDoc.data();
                    device.room_code = rData.room_code;
                    device.room_name = rData.name;
                    device.room_block = rData.block;
                    device.room_status = rData.status;
                }
            }
            return device;
        }

        const sql = `
            SELECT d.*, r.room_code, r.name AS room_name, r.block AS room_block, r.status AS room_status
            FROM devices d
            LEFT JOIN rooms r ON d.room_id = r.id
            WHERE d.id = ?
        `;
        return db.get(sql, [id]);
    }

    static async findByDeviceId(deviceId) {
        if (db.isFirebase && db.isFirebase()) {
            const target = String(deviceId).trim().toUpperCase();
            const snap = await db.firestore.collection('devices')
                .where('device_id', '==', target)
                .limit(1)
                .get();

            if (snap.empty) return null;

            const doc = snap.docs[0];
            const device = { id: Number(doc.id), ...doc.data() };
            if (device.room_id) {
                const roomDoc = await db.firestore.collection('rooms').doc(String(device.room_id)).get();
                if (roomDoc.exists) {
                    const rData = roomDoc.data();
                    device.room_code = rData.room_code;
                    device.room_name = rData.name;
                    device.room_block = rData.block;
                    device.room_status = rData.status;
                }
            }
            return device;
        }

        const sql = `
            SELECT d.*, r.room_code, r.name AS room_name, r.block AS room_block, r.status AS room_status
            FROM devices d
            LEFT JOIN rooms r ON d.room_id = r.id
            WHERE UPPER(d.device_id) = UPPER(?)
        `;
        return db.get(sql, [deviceId.trim()]);
    }

    static async listAll({ search = '', roomId = null, status = null, connectionStatus = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [devicesSnap, roomsSnap] = await Promise.all([
                db.firestore.collection('devices').get(),
                db.firestore.collection('rooms').get()
            ]);

            const roomsMap = {};
            roomsSnap.docs.forEach(doc => {
                roomsMap[doc.id] = doc.data();
            });

            const term = search ? search.trim().toLowerCase() : '';

            let list = devicesSnap.docs.map(doc => {
                const d = { id: Number(doc.id), ...doc.data() };
                const room = roomsMap[d.room_id];
                d.room_code = room ? room.room_code : null;
                d.room_name = room ? room.name : null;
                d.room_block = room ? room.block : null;
                d.room_status = room ? room.status : null;
                return d;
            });

            if (roomId) {
                list = list.filter(d => Number(d.room_id) === Number(roomId));
            }

            if (status) {
                list = list.filter(d => d.status === status);
            }

            if (connectionStatus) {
                list = list.filter(d => d.connection_status === connectionStatus);
            }

            if (term) {
                list = list.filter(d =>
                    (d.device_id && d.device_id.toLowerCase().includes(term)) ||
                    (d.name && d.name.toLowerCase().includes(term)) ||
                    (d.room_name && d.room_name.toLowerCase().includes(term)) ||
                    (d.room_code && d.room_code.toLowerCase().includes(term))
                );
            }

            list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return list;
        }

        let sql = `
            SELECT d.id, d.device_id, d.name, d.room_id, d.status, d.connection_status,
                   d.last_heartbeat_at, d.firmware_version, d.ip_address, d.mac_address, d.created_at, d.updated_at,
                   r.room_code, r.name AS room_name, r.block AS room_block, r.status AS room_status
            FROM devices d
            LEFT JOIN rooms r ON d.room_id = r.id
            WHERE 1=1
        `;
        const params = [];

        if (search) {
            sql += ` AND (d.device_id LIKE ? OR d.name LIKE ? OR r.name LIKE ? OR r.room_code LIKE ?)`;
            const term = `%${search.trim()}%`;
            params.push(term, term, term, term);
        }

        if (roomId) {
            sql += ` AND d.room_id = ?`;
            params.push(roomId);
        }

        if (status) {
            sql += ` AND d.status = ?`;
            params.push(status);
        }

        if (connectionStatus) {
            sql += ` AND d.connection_status = ?`;
            params.push(connectionStatus);
        }

        sql += ` ORDER BY d.name ASC`;
        return db.query(sql, params);
    }

    static async create({ device_id, name, room_id, api_key_hash, status = 'ACTIVE', connection_status = 'OFFLINE', firmware_version = '1.0.0', mac_address = null }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('devices');
            const now = new Date().toISOString();

            const newDevice = {
                id: nextId,
                device_id: device_id.trim().toUpperCase(),
                name: name.trim(),
                room_id: Number(room_id),
                api_key_hash,
                status: status || 'ACTIVE',
                connection_status: connection_status || 'OFFLINE',
                firmware_version: firmware_version || '1.0.0',
                mac_address: mac_address ? mac_address.trim().toUpperCase() : null,
                ip_address: null,
                last_heartbeat_at: null,
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('devices').doc(String(nextId)).set(newDevice);
            return nextId;
        }

        const sql = `
            INSERT INTO devices (device_id, name, room_id, api_key_hash, status, connection_status, firmware_version, mac_address)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            device_id.trim().toUpperCase(),
            name.trim(),
            room_id,
            api_key_hash,
            status,
            connection_status,
            firmware_version,
            mac_address ? mac_address.trim().toUpperCase() : null
        ]);
        return result.lastInsertRowid;
    }

    static async update(id, { name, room_id, status, firmware_version, mac_address }) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('devices').doc(String(id));
            const existing = await docRef.get();
            if (!existing.exists) return false;

            const updateData = {
                name: name ? name.trim() : undefined,
                room_id: room_id ? Number(room_id) : undefined,
                status,
                firmware_version,
                mac_address: mac_address ? mac_address.trim().toUpperCase() : null,
                updated_at: new Date().toISOString()
            };

            await docRef.update(updateData);
            return true;
        }

        const sql = `
            UPDATE devices
            SET name = ?, room_id = ?, status = ?, firmware_version = ?, mac_address = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [
            name.trim(),
            room_id,
            status,
            firmware_version,
            mac_address ? mac_address.trim().toUpperCase() : null,
            id
        ]);
        return result.changes > 0;
    }

    static async updateApiKeyHash(id, api_key_hash) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('devices').doc(String(id));
            await docRef.update({
                api_key_hash,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE devices SET api_key_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [api_key_hash, id]);
        return result.changes > 0;
    }

    static async updateHeartbeat(id, { ipAddress = null, connectionStatus = 'ONLINE' } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('devices').doc(String(id));
            const updateData = {
                connection_status: connectionStatus,
                last_heartbeat_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
            };
            if (ipAddress) {
                updateData.ip_address = ipAddress;
            }
            await docRef.update(updateData);
            return true;
        }

        const sql = `
            UPDATE devices
            SET connection_status = ?, last_heartbeat_at = CURRENT_TIMESTAMP, ip_address = COALESCE(?, ip_address), updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [connectionStatus, ipAddress, id]);
        return result.changes > 0;
    }

    static async updateStatus(id, status) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('devices').doc(String(id));
            await docRef.update({
                status,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE devices SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [status, id]);
        return result.changes > 0;
    }

    static async count({ status = null, connectionStatus = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            let query = db.firestore.collection('devices');
            if (status) {
                query = query.where('status', '==', status);
            }
            if (connectionStatus) {
                query = query.where('connection_status', '==', connectionStatus);
            }
            const snap = await query.get();
            return snap.size;
        }

        let sql = 'SELECT COUNT(*) AS total FROM devices WHERE 1=1';
        const params = [];
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        if (connectionStatus) {
            sql += ' AND connection_status = ?';
            params.push(connectionStatus);
        }
        const row = await db.get(sql, params);
        return row ? row.total : 0;
    }
}

module.exports = DeviceModel;
