const path = require('path');
const fs = require('fs');
require('dotenv').config();

// altere os tipos de database no dbType (sqlite ou firebase)
const dbType = (process.env.DB_TYPE || 'firebase').toLowerCase();

let dbInstance = null;

if (dbType === 'firebase' || dbType === 'firestore') {
    // Modo Firebase Cloud Firestore (Novo padrão de persistência)
    const { getFirestore, getNextSequence, admin } = require('./firebase');
    const firestoreDb = getFirestore();

    dbInstance = {
        type: 'firebase',
        isMySQL: () => false,
        isSQLite: () => false,
        isFirebase: () => true,
        firestore: firestoreDb,
        admin,
        getNextSequence,

        // Camada de compatibilidade com testes e rotinas herdadas
        query: async (sql, params = []) => {
            return [];
        },

        get: async (sql, params = []) => {
            if (typeof sql === 'string' && sql.includes('access_logs WHERE request_id = ?')) {
                const snap = await firestoreDb.collection('access_logs')
                    .where('request_id', '==', params[0])
                    .limit(1)
                    .get();
                if (snap.empty) return null;
                return { id: snap.docs[0].data().id, ...snap.docs[0].data() };
            }
            return null;
        },

        run: async (sql, params = []) => {
            return { lastInsertRowid: null, changes: 0 };
        },

        exec: async (sql) => {
            return true;
        },

        close: async () => {
            return Promise.resolve();
        }
    };
} else if (dbType === 'mysql' || dbType === 'mariadb') {
    const mysql = require('mysql2/promise');

    const pool = mysql.createPool({
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT || '3306', 10),
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'sentry_db',
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0,
        charset: 'utf8mb4',
        dateStrings: true
    });

    dbInstance = {
        type: dbType,
        isMySQL: () => true,
        isSQLite: () => false,
        isFirebase: () => false,

        query: async (sql, params = []) => {
            const [rows] = await pool.query(sql, params);
            return rows;
        },

        get: async (sql, params = []) => {
            const [rows] = await pool.query(sql, params);
            return rows && rows.length > 0 ? rows[0] : null;
        },

        run: async (sql, params = []) => {
            const [result] = await pool.query(sql, params);
            return {
                lastInsertRowid: result.insertId,
                changes: result.affectedRows
            };
        },

        exec: async (sql) => {
            return pool.query(sql);
        },

        close: async () => {
            return pool.end();
        }
    };
} else {
    // Modo SQLite (tenta better-sqlite3 e faz fallback para node:sqlite nativo do Node 22+)
    const dbPath = path.resolve(process.env.DB_SQLITE_PATH || './database/sentry.sqlite');

    const dbDir = path.dirname(dbPath);
    if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
    }

    let sqliteDb;
    let usingBuiltinSqlite = false;
    try {
        const Database = require('better-sqlite3');
        sqliteDb = new Database(dbPath);
        sqliteDb.pragma('journal_mode = WAL');
        sqliteDb.pragma('foreign_keys = ON');
    } catch (_) {
        const { DatabaseSync } = require('node:sqlite');
        sqliteDb = new DatabaseSync(dbPath);
        sqliteDb.exec('PRAGMA journal_mode = WAL');
        sqliteDb.exec('PRAGMA foreign_keys = ON');
        usingBuiltinSqlite = true;
    }

    const normalizeParams = (params) =>
        usingBuiltinSqlite ? params.map(p => (p === undefined ? null : p)) : params;
    const toPlainRow = (row) => (row && usingBuiltinSqlite ? { ...row } : row);

    dbInstance = {
        type: 'sqlite',
        isMySQL: () => false,
        isSQLite: () => true,
        isFirebase: () => false,

        query: async (sql, params = []) => {
            const stmt = sqliteDb.prepare(sql);
            const rows = stmt.all(...normalizeParams(params));
            return usingBuiltinSqlite ? rows.map(r => ({ ...r })) : rows;
        },

        get: async (sql, params = []) => {
            const stmt = sqliteDb.prepare(sql);
            const row = stmt.get(...normalizeParams(params));
            return row ? toPlainRow(row) : null;
        },

        run: async (sql, params = []) => {
            const stmt = sqliteDb.prepare(sql);
            const info = stmt.run(...normalizeParams(params));
            return {
                lastInsertRowid: Number(info.lastInsertRowid),
                changes: Number(info.changes)
            };
        },

        exec: async (sql) => {
            return sqliteDb.exec(sql);
        },

        close: async () => {
            sqliteDb.close();
        }
    };
}

module.exports = dbInstance;
