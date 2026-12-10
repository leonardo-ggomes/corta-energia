const db = require('../config/db');

class RoomUsageModel {
    static async ensureSqlTable() {
        if (db.isFirebase && db.isFirebase()) return;

        if (db.isMySQL && db.isMySQL()) {
            await db.exec(`
                CREATE TABLE IF NOT EXISTS room_usage_sessions (
                    id INT AUTO_INCREMENT PRIMARY KEY,
                    room_id INT NOT NULL,
                    device_id INT NULL,
                    device_code VARCHAR(64) NULL,
                    user_id INT NOT NULL,
                    card_id INT NULL,
                    rfid_uid VARCHAR(64) NULL,
                    request_id VARCHAR(128) NULL,
                    status VARCHAR(20) DEFAULT 'ACTIVE',
                    started_at DATETIME NOT NULL,
                    ended_at DATETIME NULL,
                    duration_seconds INT NULL,
                    end_reason VARCHAR(64) NULL,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
            `);
            return;
        }

        await db.exec(`
            CREATE TABLE IF NOT EXISTS room_usage_sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                room_id INTEGER NOT NULL,
                device_id INTEGER NULL,
                device_code TEXT NULL,
                user_id INTEGER NOT NULL,
                card_id INTEGER NULL,
                rfid_uid TEXT NULL,
                request_id TEXT NULL,
                status TEXT DEFAULT 'ACTIVE',
                started_at TEXT NOT NULL,
                ended_at TEXT NULL,
                duration_seconds INTEGER NULL,
                end_reason TEXT NULL,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )
        `);
    }

    static computeDurationSeconds(startedAt, endedAt = new Date().toISOString()) {
        const startMs = new Date(startedAt).getTime();
        const endMs = new Date(endedAt).getTime();
        if (isNaN(startMs) || isNaN(endMs)) return 0;
        return Math.max(0, Math.floor((endMs - startMs) / 1000));
    }

    static async startSession({
        room_id,
        device_id = null,
        device_code = null,
        user_id,
        card_id = null,
        rfid_uid = null,
        request_id = null
    }) {
        const now = new Date().toISOString();

        // Encerra eventuais sessões ativas anteriores na mesma sala antes de abrir a nova
        await this.endActiveByRoom(room_id, 'REPLACED_BY_NEW_SESSION', now);

        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('room_usage_sessions');
            const doc = {
                id: nextId,
                room_id: Number(room_id),
                device_id: device_id ? Number(device_id) : null,
                device_code: device_code ? String(device_code).trim().toUpperCase() : null,
                user_id: Number(user_id),
                card_id: card_id ? Number(card_id) : null,
                rfid_uid: rfid_uid ? String(rfid_uid).trim().toUpperCase() : null,
                request_id: request_id ? String(request_id).trim() : null,
                status: 'ACTIVE',
                started_at: now,
                ended_at: null,
                duration_seconds: null,
                end_reason: null,
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('room_usage_sessions').doc(String(nextId)).set(doc);
            return doc;
        }

        await this.ensureSqlTable();
        const sql = `
            INSERT INTO room_usage_sessions (
                room_id, device_id, device_code, user_id, card_id, rfid_uid, request_id,
                status, started_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
        `;
        const result = await db.run(sql, [
            Number(room_id),
            device_id ? Number(device_id) : null,
            device_code ? String(device_code).trim().toUpperCase() : null,
            Number(user_id),
            card_id ? Number(card_id) : null,
            rfid_uid ? String(rfid_uid).trim().toUpperCase() : null,
            request_id ? String(request_id).trim() : null,
            now,
            now,
            now
        ]);

        return {
            id: result.lastInsertRowid,
            room_id: Number(room_id),
            device_id: device_id ? Number(device_id) : null,
            device_code,
            user_id: Number(user_id),
            card_id: card_id ? Number(card_id) : null,
            rfid_uid,
            request_id,
            status: 'ACTIVE',
            started_at: now,
            ended_at: null,
            duration_seconds: null
        };
    }

    static async endSessionById(sessionId, endReason = 'ADMIN_ENDED', endedAt = new Date().toISOString()) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('room_usage_sessions').doc(String(sessionId));
            const snap = await docRef.get();
            if (!snap.exists) return null;

            const data = snap.data();
            if (data.status !== 'ACTIVE') {
                return { id: Number(snap.id), ...data };
            }

            const durationSeconds = this.computeDurationSeconds(data.started_at, endedAt);
            await docRef.update({
                status: 'COMPLETED',
                ended_at: endedAt,
                duration_seconds: durationSeconds,
                end_reason: endReason,
                updated_at: endedAt
            });

            return {
                id: Number(snap.id),
                ...data,
                status: 'COMPLETED',
                ended_at: endedAt,
                duration_seconds: durationSeconds,
                end_reason: endReason
            };
        }

        await this.ensureSqlTable();
        const existing = await db.get('SELECT * FROM room_usage_sessions WHERE id = ?', [sessionId]);
        if (!existing) return null;
        if (existing.status !== 'ACTIVE') return existing;

        const durationSeconds = this.computeDurationSeconds(existing.started_at, endedAt);
        await db.run(
            `UPDATE room_usage_sessions
             SET status = 'COMPLETED', ended_at = ?, duration_seconds = ?, end_reason = ?, updated_at = ?
             WHERE id = ?`,
            [endedAt, durationSeconds, endReason, endedAt, sessionId]
        );

        return {
            ...existing,
            status: 'COMPLETED',
            ended_at: endedAt,
            duration_seconds: durationSeconds,
            end_reason: endReason
        };
    }

    static async endActiveByRoom(roomId, endReason = 'CARD_REMOVED', endedAt = new Date().toISOString()) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore
                .collection('room_usage_sessions')
                .where('room_id', '==', Number(roomId))
                .get();

            const closed = [];
            for (const doc of snap.docs) {
                const data = doc.data();
                if (data.status === 'ACTIVE') {
                    const durationSeconds = this.computeDurationSeconds(data.started_at, endedAt);
                    await doc.ref.update({
                        status: 'COMPLETED',
                        ended_at: endedAt,
                        duration_seconds: durationSeconds,
                        end_reason: endReason,
                        updated_at: endedAt
                    });
                    closed.push({
                        id: Number(doc.id),
                        ...data,
                        status: 'COMPLETED',
                        ended_at: endedAt,
                        duration_seconds: durationSeconds,
                        end_reason: endReason
                    });
                }
            }
            return closed;
        }

        await this.ensureSqlTable();
        const activeRows = await db.query(
            `SELECT * FROM room_usage_sessions WHERE room_id = ? AND status = 'ACTIVE'`,
            [Number(roomId)]
        );
        const closed = [];
        for (const row of activeRows) {
            const updated = await this.endSessionById(row.id, endReason, endedAt);
            if (updated) closed.push(updated);
        }
        return closed;
    }

    static async endActiveByDevice(deviceId, roomId = null, endReason = 'CARD_REMOVED', endedAt = new Date().toISOString()) {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore
                .collection('room_usage_sessions')
                .where('status', '==', 'ACTIVE')
                .get();

            const closed = [];
            for (const doc of snap.docs) {
                const data = doc.data();
                const matchesDevice = Number(data.device_id) === Number(deviceId);
                const matchesRoom = roomId !== null && Number(data.room_id) === Number(roomId);
                if (matchesDevice || matchesRoom) {
                    const durationSeconds = this.computeDurationSeconds(data.started_at, endedAt);
                    await doc.ref.update({
                        status: 'COMPLETED',
                        ended_at: endedAt,
                        duration_seconds: durationSeconds,
                        end_reason: endReason,
                        updated_at: endedAt
                    });
                    closed.push({
                        id: Number(doc.id),
                        ...data,
                        status: 'COMPLETED',
                        ended_at: endedAt,
                        duration_seconds: durationSeconds,
                        end_reason: endReason
                    });
                }
            }
            return closed;
        }

        await this.ensureSqlTable();
        const activeRows = await db.query(
            `SELECT * FROM room_usage_sessions WHERE status = 'ACTIVE' AND (device_id = ? OR room_id = ?)`,
            [Number(deviceId), roomId ? Number(roomId) : -1]
        );
        const closed = [];
        for (const row of activeRows) {
            const updated = await this.endSessionById(row.id, endReason, endedAt);
            if (updated) closed.push(updated);
        }
        return closed;
    }

    static async listReport({
        roomId = null,
        userId = null,
        status = null,
        startDate = null,
        endDate = null
    } = {}) {
        const nowIso = new Date().toISOString();
        let rawSessions = [];
        let roomsList = [];
        let usersMap = {};
        let devicesMap = {};
        let cardsMap = {};

        if (db.isFirebase && db.isFirebase()) {
            const [sessionsSnap, roomsSnap, usersSnap, devicesSnap, cardsSnap] = await Promise.all([
                db.firestore.collection('room_usage_sessions').get(),
                db.firestore.collection('rooms').get(),
                db.firestore.collection('users').get(),
                db.firestore.collection('devices').get(),
                db.firestore.collection('rfid_cards').get()
            ]);

            rawSessions = sessionsSnap.docs.map(d => ({ id: Number(d.id), ...d.data() }));
            roomsList = roomsSnap.docs.map(d => ({ id: Number(d.id), ...d.data() }));
            usersSnap.docs.forEach(d => { usersMap[d.id] = { id: Number(d.id), ...d.data() }; });
            devicesSnap.docs.forEach(d => { devicesMap[d.id] = { id: Number(d.id), ...d.data() }; });
            cardsSnap.docs.forEach(d => { cardsMap[d.id] = { id: Number(d.id), ...d.data() }; });
        } else {
            await this.ensureSqlTable();
            const [sessionsRows, roomsRows, usersRows, devicesRows, cardsRows] = await Promise.all([
                db.query('SELECT * FROM room_usage_sessions'),
                db.query('SELECT * FROM rooms'),
                db.query('SELECT id, name, email, job_title, institutional_id, status FROM users'),
                db.query('SELECT id, device_id, name FROM devices'),
                db.query('SELECT id, rfid_uid, label FROM rfid_cards')
            ]);

            rawSessions = sessionsRows;
            roomsList = roomsRows;
            usersRows.forEach(u => { usersMap[u.id] = u; });
            devicesRows.forEach(d => { devicesMap[d.id] = d; });
            cardsRows.forEach(c => { cardsMap[c.id] = c; });
        }

        const roomsMap = {};
        roomsList.forEach(r => { roomsMap[r.id] = r; });

        let sessions = rawSessions.map(s => {
            const room = roomsMap[s.room_id];
            const user = usersMap[s.user_id];
            const device = devicesMap[s.device_id];
            const card = cardsMap[s.card_id];
            const isActive = s.status === 'ACTIVE';
            const durationSeconds = isActive
                ? this.computeDurationSeconds(s.started_at, nowIso)
                : (typeof s.duration_seconds === 'number'
                    ? s.duration_seconds
                    : this.computeDurationSeconds(s.started_at, s.ended_at || nowIso));

            return {
                id: s.id,
                room_id: Number(s.room_id),
                room_code: room ? room.room_code : 'N/A',
                room_name: room ? room.name : 'Sala Desconhecida',
                room_block: room ? room.block : null,
                user_id: Number(s.user_id),
                user_name: user ? user.name : 'Usuário Desconhecido',
                user_email: user ? user.email : null,
                user_job_title: user ? user.job_title : null,
                user_institutional_id: user ? user.institutional_id : null,
                device_id: s.device_id ? Number(s.device_id) : null,
                device_code: s.device_code || (device ? device.device_id : 'N/A'),
                device_name: device ? device.name : null,
                card_id: s.card_id ? Number(s.card_id) : null,
                rfid_uid: s.rfid_uid || (card ? card.rfid_uid : 'N/A'),
                card_label: card ? card.label : null,
                status: s.status,
                started_at: s.started_at,
                ended_at: s.ended_at || null,
                duration_seconds: durationSeconds,
                end_reason: s.end_reason || null
            };
        });

        if (roomId) {
            sessions = sessions.filter(s => Number(s.room_id) === Number(roomId));
        }
        if (userId) {
            sessions = sessions.filter(s => Number(s.user_id) === Number(userId));
        }
        if (status) {
            sessions = sessions.filter(s => s.status === status.toUpperCase());
        }
        if (startDate) {
            const sTime = new Date(startDate).getTime();
            if (!isNaN(sTime)) {
                sessions = sessions.filter(s => new Date(s.started_at).getTime() >= sTime);
            }
        }
        if (endDate) {
            const eTime = new Date(endDate).getTime();
            if (!isNaN(eTime)) {
                sessions = sessions.filter(s => new Date(s.started_at).getTime() <= eTime);
            }
        }

        sessions.sort((a, b) => {
            if (a.status === 'ACTIVE' && b.status !== 'ACTIVE') return -1;
            if (a.status !== 'ACTIVE' && b.status === 'ACTIVE') return 1;
            return new Date(b.started_at || 0) - new Date(a.started_at || 0);
        });

        // Resumo agregado por sala (considerando filtros aplicados ou todas as salas)
        const targetRooms = roomId
            ? roomsList.filter(r => Number(r.id) === Number(roomId))
            : roomsList;

        const roomSummary = targetRooms.map(room => {
            const roomSessions = sessions.filter(s => Number(s.room_id) === Number(room.id));
            const activeSession = roomSessions.find(s => s.status === 'ACTIVE') || null;
            const totalDurationSeconds = roomSessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0);
            const lastSession = roomSessions[0] || null;

            return {
                room_id: room.id,
                room_code: room.room_code,
                room_name: room.name,
                room_block: room.block,
                room_status: room.status,
                map_area_id: room.map_area_id || null,
                is_in_use: Boolean(activeSession),
                active_session_id: activeSession ? activeSession.id : null,
                current_user_id: activeSession ? activeSession.user_id : null,
                current_user_name: activeSession ? activeSession.user_name : null,
                current_user_job_title: activeSession ? activeSession.user_job_title : null,
                current_rfid_uid: activeSession ? activeSession.rfid_uid : null,
                current_started_at: activeSession ? activeSession.started_at : null,
                current_elapsed_seconds: activeSession ? activeSession.duration_seconds : 0,
                total_sessions: roomSessions.length,
                total_duration_seconds: totalDurationSeconds,
                last_used_at: lastSession ? lastSession.started_at : null,
                last_user_name: lastSession ? lastSession.user_name : null
            };
        });

        roomSummary.sort((a, b) => {
            if (a.is_in_use && !b.is_in_use) return -1;
            if (!a.is_in_use && b.is_in_use) return 1;
            return (a.room_name || '').localeCompare(b.room_name || '');
        });

        const activeSessions = sessions.filter(s => s.status === 'ACTIVE');
        const totalDurationSeconds = sessions.reduce((acc, s) => acc + (s.duration_seconds || 0), 0);

        return {
            stats: {
                roomsInUseCount: activeSessions.length,
                totalSessions: sessions.length,
                totalDurationSeconds,
                serverTime: nowIso
            },
            activeSessions,
            roomSummary,
            sessions
        };
    }
}

module.exports = RoomUsageModel;
