/**
 * SENTRY - Script de Migração e Inicialização do Banco de Dados
 * Executa o schema e opcionalmente os seeds no Firebase Firestore, MariaDB/MySQL ou SQLite
 */
const fs = require('fs');
const path = require('path');
const db = require('../src/config/db');

// para copiar o banco de dados, execute o comando runFirebaseMigration no terminal
// e quando perguntar 'Deseja inserir os dados iniciais?' digite 's' (sim)
// para executar sem os dados iniciais, digite 'n' (não)
async function runFirebaseMigration(shouldSeed) {
    console.log('[MIGRATE] Configurando coleções e dados no Firebase Cloud Firestore...');
    const firestore = db.firestore;

    // Seeds padrão da aplicação
    const roles = [
        { id: 1, name: 'ADMIN', description: 'Administrador da Coordenação e Gestores de Segurança', created_at: new Date().toISOString() },
        { id: 2, name: 'USER', description: 'Usuário Comum (Professores e Funcionários Institucionais)', created_at: new Date().toISOString() }
    ];

    const users = [
        {
            id: 1,
            role_id: 1,
            name: 'Administrador do Sistema',
            email: 'admin@sentry.senai.br',
            email_lower: 'admin@sentry.senai.br',
            password_hash: '$2b$10$3cXnjuR6YNewMz.hcEydWezGnVp.JQOG7Mu6NfcDn5.LGsvWTCURa',
            job_title: 'COORDENADOR',
            institutional_id: 'INST-ADM-001',
            status: 'ACTIVE',
            avatar_url: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        },
        {
            id: 2,
            role_id: 2,
            name: 'Prof. José Pereira de Oliveira',
            email: 'jose.oliveira@sentry.senai.br',
            email_lower: 'jose.oliveira@sentry.senai.br',
            password_hash: '$2b$10$yLOzENJEMCjDJwyjAPqlVOpLhbzPQuaWHaLLT2qbruD4RyJpbYc4O',
            job_title: 'PROFESSOR',
            institutional_id: 'INST-PROF-002',
            status: 'ACTIVE',
            avatar_url: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }
    ];

    const rooms = [
        {
            id: 1,
            room_code: 'LAB-ELETRO-A',
            name: 'Laboratório de Eletroeletrônica A',
            block: 'Bloco Tecnológico',
            description: 'Bancadas de osciloscópios e kits didáticos',
            status: 'ACTIVE',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }
    ];

    const devices = [
        {
            id: 1,
            device_id: 'ESP32-ELETRO-A',
            name: 'Controlador Lab Eletro A',
            room_id: 1,
            api_key_hash: '96ef7f993abb1e091b0adb0406e0bc5b2d824ba783170bd55d0870bec16a569a',
            status: 'ACTIVE',
            connection_status: 'ONLINE',
            firmware_version: '1.0.0',
            mac_address: null,
            ip_address: null,
            last_heartbeat_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }
    ];

    const rfidCards = [
        {
            id: 1,
            user_id: 2,
            rfid_uid: '00A1B2C3D4',
            label: 'Crachá Titular José',
            status: 'ACTIVE',
            issued_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        },
        {
            id: 2,
            user_id: 2,
            rfid_uid: '99DEADBEEF',
            label: 'Cartão Provisório Perdido',
            status: 'REVOKED',
            issued_at: new Date().toISOString(),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
        }
    ];

    const accessPermissions = [
        { id: 1, user_id: 2, room_id: 1, status: 'ACTIVE', granted_by_user_id: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }
    ];

    const notifications = [
        {
            id: 1,
            title: 'Sistema SENTRY Inicializado',
            message: 'Serviço de controle de acesso ativo e aguardando solicitações dos ESP32.',
            severity: 'INFO',
            read_status: 'READ',
            device_id: null,
            room_id: null,
            access_log_id: null,
            created_at: new Date().toISOString()
        }
    ];

    const accessLogs = [
        {
            id: 1,
            request_id: 'REQ-DEMO-001',
            device_id: 1,
            room_id: 1,
            user_id: 2,
            card_id: 1,
            device_code_received: 'ESP32-ELETRO-A',
            rfid_uid_received: '00A1B2C3D4',
            decision: 'APPROVED',
            reason_code: 'ACCESS_GRANTED',
            door_open_confirmed_at: null,
            ip_address: '127.0.0.1',
            created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
        }
    ];

    const batch = firestore.batch();

    // Inserção atômica de papéis
    for (const r of roles) {
        batch.set(firestore.collection('roles').doc(String(r.id)), r, { merge: true });
    }

    if (shouldSeed) {
        for (const u of users) {
            batch.set(firestore.collection('users').doc(String(u.id)), u, { merge: true });
        }
        for (const rm of rooms) {
            batch.set(firestore.collection('rooms').doc(String(rm.id)), rm, { merge: true });
        }
        for (const d of devices) {
            batch.set(firestore.collection('devices').doc(String(d.id)), d, { merge: true });
        }
        for (const c of rfidCards) {
            batch.set(firestore.collection('rfid_cards').doc(String(c.id)), c, { merge: true });
        }
        for (const p of accessPermissions) {
            batch.set(firestore.collection('access_permissions').doc(String(p.id)), p, { merge: true });
        }
        for (const n of notifications) {
            batch.set(firestore.collection('notifications').doc(String(n.id)), n, { merge: true });
        }
        for (const al of accessLogs) {
            batch.set(firestore.collection('access_logs').doc(String(al.id)), al, { merge: true });
        }

        // Configuração dos contadores atômicos sequenciais
        batch.set(firestore.collection('_counters').doc('roles'), { current: roles.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('users'), { current: users.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('rooms'), { current: rooms.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('devices'), { current: devices.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('rfid_cards'), { current: rfidCards.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('access_permissions'), { current: accessPermissions.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('notifications'), { current: notifications.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('access_logs'), { current: accessLogs.length }, { merge: true });
        batch.set(firestore.collection('_counters').doc('admin_audit_logs'), { current: 0 }, { merge: true });
    }

    await batch.commit();
    console.log('[MIGRATE] Dados inseridos com sucesso no Firebase Cloud Firestore!');
}

async function runMigration() {
    console.log(`[MIGRATE] Iniciando migração para banco de dados: ${db.type.toUpperCase()}...`);

    const shouldSeed = process.argv.includes('--seed') || db.isFirebase();

    try {
        if (db.isFirebase && db.isFirebase()) {
            await runFirebaseMigration(shouldSeed);
        } else if (db.isSQLite()) {
            console.log('[MIGRATE] Configurando tabelas SQLite...');

            // Schema compatível com SQLite
            const sqliteSchema = `
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS roles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                role_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                job_title TEXT DEFAULT 'PROFESSOR',
                institutional_id TEXT UNIQUE,
                status TEXT DEFAULT 'ACTIVE',
                avatar_url TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT
            );

            CREATE TABLE IF NOT EXISTS rooms (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                room_code TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                block TEXT,
                description TEXT,
                status TEXT DEFAULT 'ACTIVE',
                map_area_id TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS devices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_id TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                room_id INTEGER NOT NULL,
                api_key_hash TEXT NOT NULL,
                status TEXT DEFAULT 'ACTIVE',
                connection_status TEXT DEFAULT 'OFFLINE',
                last_heartbeat_at DATETIME,
                firmware_version TEXT DEFAULT '1.0.0',
                ip_address TEXT,
                mac_address TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE RESTRICT
            );

            CREATE TABLE IF NOT EXISTS rfid_cards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                rfid_uid TEXT NOT NULL UNIQUE,
                label TEXT,
                status TEXT DEFAULT 'ACTIVE',
                issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
            );

            CREATE TABLE IF NOT EXISTS access_permissions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                room_id INTEGER NOT NULL,
                status TEXT DEFAULT 'ACTIVE',
                granted_by_user_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(user_id, room_id),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE,
                FOREIGN KEY (granted_by_user_id) REFERENCES users(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS access_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                request_id TEXT NOT NULL UNIQUE,
                device_id INTEGER,
                room_id INTEGER,
                user_id INTEGER,
                card_id INTEGER,
                device_code_received TEXT NOT NULL,
                rfid_uid_received TEXT NOT NULL,
                decision TEXT NOT NULL,
                reason_code TEXT NOT NULL,
                door_open_confirmed_at DATETIME,
                ip_address TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
                FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
                FOREIGN KEY (card_id) REFERENCES rfid_cards(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                message TEXT NOT NULL,
                severity TEXT DEFAULT 'INFO',
                read_status TEXT DEFAULT 'UNREAD',
                device_id INTEGER,
                room_id INTEGER,
                access_log_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE SET NULL,
                FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE SET NULL,
                FOREIGN KEY (access_log_id) REFERENCES access_logs(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS admin_audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_user_id INTEGER,
                action TEXT NOT NULL,
                target_type TEXT NOT NULL,
                target_id TEXT NOT NULL,
                details TEXT,
                ip_address TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL
            );

            -- Índices
            CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
            CREATE INDEX IF NOT EXISTS idx_devices_code ON devices(device_id);
            CREATE INDEX IF NOT EXISTS idx_rfid_cards_uid ON rfid_cards(rfid_uid);
            CREATE INDEX IF NOT EXISTS idx_permissions_user_room ON access_permissions(user_id, room_id);
            CREATE INDEX IF NOT EXISTS idx_access_logs_created ON access_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_access_logs_user ON access_logs(user_id);
            CREATE INDEX IF NOT EXISTS idx_access_logs_room ON access_logs(room_id);
            CREATE INDEX IF NOT EXISTS idx_access_logs_device ON access_logs(device_id);
            CREATE INDEX IF NOT EXISTS idx_access_logs_decision ON access_logs(decision);

            -- View
            DROP VIEW IF EXISTS vw_access_log_details;
            CREATE VIEW vw_access_log_details AS
            SELECT 
                al.id AS log_id,
                al.request_id,
                al.created_at AS event_time,
                al.decision,
                al.reason_code,
                al.rfid_uid_received,
                al.device_code_received,
                al.door_open_confirmed_at,
                al.ip_address,
                r.id AS room_id,
                COALESCE(r.room_code, 'N/A') AS room_code,
                COALESCE(r.name, 'Sala Desconhecida') AS room_name,
                r.block AS room_block,
                d.id AS device_internal_id,
                d.device_id AS registered_device_code,
                COALESCE(d.name, 'Dispositivo Não Identificado') AS device_name,
                d.connection_status AS device_connection_status,
                u.id AS user_id,
                COALESCE(u.name, 'Usuário Não Identificado') AS user_name,
                u.email AS user_email,
                u.job_title AS user_job_title,
                u.status AS user_status,
                c.id AS card_id,
                c.label AS card_label,
                c.status AS card_status
            FROM access_logs al
            LEFT JOIN devices d ON al.device_id = d.id
            LEFT JOIN rooms r ON al.room_id = r.id
            LEFT JOIN users u ON al.user_id = u.id
            LEFT JOIN rfid_cards c ON al.card_id = c.id;
            `;

            await db.exec(sqliteSchema);
            console.log('[MIGRATE] Schema SQLite aplicado com sucesso!');

            if (shouldSeed) {
                console.log('[MIGRATE] Inserindo seeds de demonstração no SQLite...');
                const sqliteSeeds = `
                INSERT OR IGNORE INTO roles (id, name, description) VALUES
                (1, 'ADMIN', 'Administrador da Coordenação e Gestores de Segurança'),
                (2, 'USER', 'Usuário Comum (Professores e Funcionários Institucionais)');

                INSERT OR IGNORE INTO users (id, role_id, name, email, password_hash, job_title, institutional_id, status) VALUES
                (1, 1, 'Administrador do Sistema', 'admin@sentry.senai.br', '$2b$10$3cXnjuR6YNewMz.hcEydWezGnVp.JQOG7Mu6NfcDn5.LGsvWTCURa', 'COORDENADOR', 'INST-ADM-001', 'ACTIVE'),
                (2, 2, 'Prof. Leonardo', 'leonardogg@sentry.senai.br', '$2b$10$yLOzENJEMCjDJwyjAPqlVOpLhbzPQuaWHaLLT2qbruD4RyJpbYc4O', 'PROFESSOR', 'INST-PROF-002', 'ACTIVE');

                INSERT OR IGNORE INTO rooms (id, room_code, name, block, description, status) VALUES
                (1, 'LAB-ELETRO-A', 'Laboratório de Eletroeletrônica A', 'Bloco Tecnológico', 'Bancadas de osciloscópios e kits didáticos', 'ACTIVE');

                INSERT OR IGNORE INTO devices (id, device_id, name, room_id, api_key_hash, status, connection_status, firmware_version) VALUES
                (1, 'ESP32-ELETRO-A', 'Controlador Lab Eletro A', 1, '96ef7f993abb1e091b0adb0406e0bc5b2d824ba783170bd55d0870bec16a569a', 'ACTIVE', 'ONLINE', '1.0.0');

                INSERT OR IGNORE INTO rfid_cards (id, user_id, rfid_uid, label, status) VALUES
                (1, 2, '00A1B2C3D4', 'Crachá Titular Leonardo', 'ACTIVE');

                INSERT OR IGNORE INTO access_permissions (id, user_id, room_id, status, granted_by_user_id) VALUES
                (1, 2, 1, 'ACTIVE', 1);

                INSERT OR IGNORE INTO notifications (id, title, message, severity, read_status, device_id, room_id) VALUES
                (2, 'Sistema SENTRY Inicializado', 'Serviço de controle de acesso ativo e aguardando solicitações dos ESP32.', 'INFO', 'READ', NULL, NULL);
                `;
                await db.exec(sqliteSeeds);
                console.log('[MIGRATE] Seeds SQLite inseridos com sucesso!');
            }
        } else {
            // Modo MySQL / MariaDB
            console.log('[MIGRATE] Executando schema.sql no MariaDB/MySQL...');
            const schemaFile = path.resolve(__dirname, 'schema.sql');
            const schemaSql = fs.readFileSync(schemaFile, 'utf8');
            await db.exec(schemaSql);
            console.log('[MIGRATE] Schema MariaDB/MySQL aplicado com sucesso!');

            if (shouldSeed) {
                console.log('[MIGRATE] Executando seeds.sql no MariaDB/MySQL...');
                const seedFile = path.resolve(__dirname, 'seeds.sql');
                const seedsSql = fs.readFileSync(seedFile, 'utf8');
                await db.exec(seedsSql);
                console.log('[MIGRATE] Seeds MariaDB/MySQL inseridos com sucesso!');
            }
        }

        console.log('[MIGRATE] Processo de migração concluído com êxito!');
    } catch (err) {
        console.error('[MIGRATE] Erro ao executar migração:', err);
        process.exit(1);
    }
}

if (require.main === module) {
    runMigration().then(() => {
        if (db.close) db.close();
    });
}

module.exports = { runMigration };
