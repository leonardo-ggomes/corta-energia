const db = require('../config/db');

class UserModel {
    static async findById(id, includePassword = false) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('users').doc(String(id)).get();
            if (!doc.exists) return null;

            const user = { id: Number(doc.id), ...doc.data() };

            // Join com a role
            if (user.role_id) {
                const roleDoc = await db.firestore.collection('roles').doc(String(user.role_id)).get();
                user.role_name = roleDoc.exists ? roleDoc.data().name : 'USER';
            } else {
                user.role_name = 'USER';
            }

            if (!includePassword) {
                delete user.password_hash;
            }
            return user;
        }

        const columns = includePassword
            ? 'u.*, r.name AS role_name'
            : 'u.id, u.role_id, u.name, u.email, u.job_title, u.institutional_id, u.status, u.avatar_url, u.created_at, u.updated_at, r.name AS role_name';
        
        return db.get(
            `SELECT ${columns} 
             FROM users u 
             INNER JOIN roles r ON u.role_id = r.id 
             WHERE u.id = ?`,
            [id]
        );
    }

    static async findByEmail(email, includePassword = false) {
        if (db.isFirebase && db.isFirebase()) {
            const normalizedEmail = (email || '').trim().toLowerCase();
            let snap = await db.firestore.collection('users')
                .where('email_lower', '==', normalizedEmail)
                .limit(1)
                .get();

            if (snap.empty) {
                snap = await db.firestore.collection('users')
                    .where('email', '==', email.trim())
                    .limit(1)
                    .get();
            }

            if (snap.empty) return null;

            const doc = snap.docs[0];
            const user = { id: Number(doc.id), ...doc.data() };

            if (user.role_id) {
                const roleDoc = await db.firestore.collection('roles').doc(String(user.role_id)).get();
                user.role_name = roleDoc.exists ? roleDoc.data().name : 'USER';
            } else {
                user.role_name = 'USER';
            }

            if (!includePassword) {
                delete user.password_hash;
            }
            return user;
        }

        const columns = includePassword
            ? 'u.*, r.name AS role_name'
            : 'u.id, u.role_id, u.name, u.email, u.job_title, u.institutional_id, u.status, u.avatar_url, u.created_at, u.updated_at, r.name AS role_name';

        return db.get(
            `SELECT ${columns} 
             FROM users u 
             INNER JOIN roles r ON u.role_id = r.id 
             WHERE LOWER(u.email) = LOWER(?)`,
            [email.trim()]
        );
    }

    static async listAll({ search = '', roleId = null, status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            const [usersSnap, rolesSnap, cardsSnap, permsSnap] = await Promise.all([
                db.firestore.collection('users').get(),
                db.firestore.collection('roles').get(),
                db.firestore.collection('rfid_cards').where('status', '==', 'ACTIVE').get(),
                db.firestore.collection('access_permissions').where('status', '==', 'ACTIVE').get()
            ]);

            const rolesMap = {};
            rolesSnap.docs.forEach(d => {
                rolesMap[d.id] = d.data().name;
            });

            const activeCardsCountMap = {};
            cardsSnap.docs.forEach(d => {
                const uid = d.data().user_id;
                activeCardsCountMap[uid] = (activeCardsCountMap[uid] || 0) + 1;
            });

            const activePermsCountMap = {};
            permsSnap.docs.forEach(d => {
                const uid = d.data().user_id;
                activePermsCountMap[uid] = (activePermsCountMap[uid] || 0) + 1;
            });

            const term = search ? search.trim().toLowerCase() : '';

            let list = usersSnap.docs.map(doc => {
                const data = doc.data();
                const u = { id: Number(doc.id), ...data };
                delete u.password_hash;
                u.role_name = rolesMap[u.role_id] || 'USER';
                u.active_cards_count = activeCardsCountMap[u.id] || 0;
                u.active_permissions_count = activePermsCountMap[u.id] || 0;
                return u;
            });

            if (roleId) {
                list = list.filter(u => Number(u.role_id) === Number(roleId));
            }

            if (status) {
                list = list.filter(u => u.status === status);
            }

            if (term) {
                list = list.filter(u => 
                    (u.name && u.name.toLowerCase().includes(term)) ||
                    (u.email && u.email.toLowerCase().includes(term)) ||
                    (u.institutional_id && u.institutional_id.toLowerCase().includes(term))
                );
            }

            list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            return list;
        }

        let sql = `
            SELECT u.id, u.role_id, u.name, u.email, u.job_title, u.institutional_id, u.status, u.avatar_url, u.created_at, u.updated_at,
                   r.name AS role_name,
                   (SELECT COUNT(*) FROM rfid_cards c WHERE c.user_id = u.id AND c.status = 'ACTIVE') AS active_cards_count,
                   (SELECT COUNT(*) FROM access_permissions p WHERE p.user_id = u.id AND p.status = 'ACTIVE') AS active_permissions_count
            FROM users u
            INNER JOIN roles r ON u.role_id = r.id
            WHERE 1=1
        `;
        const params = [];

        if (search) {
            sql += ` AND (u.name LIKE ? OR u.email LIKE ? OR u.institutional_id LIKE ?)`;
            const term = `%${search.trim()}%`;
            params.push(term, term, term);
        }

        if (roleId) {
            sql += ` AND u.role_id = ?`;
            params.push(roleId);
        }

        if (status) {
            sql += ` AND u.status = ?`;
            params.push(status);
        }

        sql += ` ORDER BY u.name ASC`;
        return db.query(sql, params);
    }

    static async create({ role_id, name, email, password_hash, job_title = 'PROFESSOR', institutional_id = null, status = 'ACTIVE', avatar_url = null }) {
        if (db.isFirebase && db.isFirebase()) {
            const nextId = await db.getNextSequence('users');
            const now = new Date().toISOString();
            const normalizedEmail = email.trim().toLowerCase();

            const newUser = {
                id: nextId,
                role_id: Number(role_id),
                name: name.trim(),
                email: normalizedEmail,
                email_lower: normalizedEmail,
                password_hash,
                job_title: job_title || 'PROFESSOR',
                institutional_id: institutional_id ? institutional_id.trim() : null,
                status: status || 'ACTIVE',
                avatar_url: avatar_url || null,
                created_at: now,
                updated_at: now
            };

            await db.firestore.collection('users').doc(String(nextId)).set(newUser);
            return nextId;
        }

        const sql = `
            INSERT INTO users (role_id, name, email, password_hash, job_title, institutional_id, status, avatar_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `;
        const result = await db.run(sql, [
            role_id,
            name.trim(),
            email.trim().toLowerCase(),
            password_hash,
            job_title,
            institutional_id ? institutional_id.trim() : null,
            status,
            avatar_url
        ]);
        return result.lastInsertRowid;
    }

    static async update(id, { role_id, name, email, job_title, institutional_id, status, avatar_url }) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('users').doc(String(id));
            const existing = await docRef.get();
            if (!existing.exists) return false;

            const normalizedEmail = email ? email.trim().toLowerCase() : undefined;
            const updateData = {
                role_id: Number(role_id),
                name: name ? name.trim() : undefined,
                email: normalizedEmail,
                email_lower: normalizedEmail,
                job_title,
                institutional_id: institutional_id ? institutional_id.trim() : null,
                status,
                avatar_url: avatar_url !== undefined ? avatar_url : null,
                updated_at: new Date().toISOString()
            };

            await docRef.update(updateData);
            return true;
        }

        const sql = `
            UPDATE users
            SET role_id = ?, name = ?, email = ?, job_title = ?, institutional_id = ?, status = ?, avatar_url = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `;
        const result = await db.run(sql, [
            role_id,
            name.trim(),
            email.trim().toLowerCase(),
            job_title,
            institutional_id ? institutional_id.trim() : null,
            status,
            avatar_url,
            id
        ]);
        return result.changes > 0;
    }

    static async updatePassword(id, password_hash) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('users').doc(String(id));
            await docRef.update({
                password_hash,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [password_hash, id]);
        return result.changes > 0;
    }

    static async updateStatus(id, status) {
        if (db.isFirebase && db.isFirebase()) {
            const docRef = db.firestore.collection('users').doc(String(id));
            await docRef.update({
                status,
                updated_at: new Date().toISOString()
            });
            return true;
        }

        const sql = `UPDATE users SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
        const result = await db.run(sql, [status, id]);
        return result.changes > 0;
    }

    static async count({ status = null } = {}) {
        if (db.isFirebase && db.isFirebase()) {
            let query = db.firestore.collection('users');
            if (status) {
                query = query.where('status', '==', status);
            }
            const snap = await query.get();
            return snap.size;
        }

        let sql = 'SELECT COUNT(*) AS total FROM users WHERE 1=1';
        const params = [];
        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }
        const row = await db.get(sql, params);
        return row ? row.total : 0;
    }
}

module.exports = UserModel;
