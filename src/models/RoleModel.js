const db = require('../config/db');

class RoleModel {
    static async findById(id) {
        if (db.isFirebase && db.isFirebase()) {
            const doc = await db.firestore.collection('roles').doc(String(id)).get();
            return doc.exists ? { id: Number(doc.id), ...doc.data() } : null;
        }
        return db.get('SELECT * FROM roles WHERE id = ?', [id]);
    }

    static async findByName(name) {
        if (db.isFirebase && db.isFirebase()) {
            const targetName = String(name).trim().toUpperCase();
            const snap = await db.firestore.collection('roles')
                .where('name', '==', targetName)
                .limit(1)
                .get();
            if (snap.empty) return null;
            const doc = snap.docs[0];
            return { id: Number(doc.id), ...doc.data() };
        }
        return db.get('SELECT * FROM roles WHERE name = ?', [name.toUpperCase()]);
    }

    static async listAll() {
        if (db.isFirebase && db.isFirebase()) {
            const snap = await db.firestore.collection('roles').orderBy('id', 'asc').get();
            return snap.docs.map(doc => ({ id: Number(doc.id), ...doc.data() }));
        }
        return db.query('SELECT * FROM roles ORDER BY id ASC');
    }
}

module.exports = RoleModel;
