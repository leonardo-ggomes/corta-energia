const admin = require('firebase-admin');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

let firestoreDb = null;
let initialized = false;

function resolveCredentials() {
    // 1. Variável de ambiente com caminho explícito
    const customPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (customPath) {
        const resolved = path.isAbsolute(customPath)
            ? customPath
            : path.resolve(__dirname, '../../', customPath);
        if (fs.existsSync(resolved)) {
            return JSON.parse(fs.readFileSync(resolved, 'utf8'));
        }
    }

    // 2. Busca automática por arquivo de chave na raiz do projeto (fora do controle de versão)
    const rootDir = path.resolve(__dirname, '../../');
    const files = fs.readdirSync(rootDir);
    const serviceAccountFile = files.find(f => f.includes('firebase-adminsdk') && f.endsWith('.json'));
    if (serviceAccountFile) {
        const fullPath = path.join(rootDir, serviceAccountFile);
        return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    }

    // 3. Variáveis de ambiente diretas (comum em servidores de nuvem / Docker / CI/CD)
    if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
        return {
            project_id: process.env.FIREBASE_PROJECT_ID,
            client_email: process.env.FIREBASE_CLIENT_EMAIL,
            private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n')
        };
    }

    return null;
}

function initFirebase() {
    if (initialized) {
        return firestoreDb;
    }

    const credentials = resolveCredentials();
    if (!credentials) {
        console.error('================================================================');
        console.error('❌ [FIREBASE ERROR] Nenhuma credencial do Firebase encontrada!');
        console.error('Por favor, informe a chave da conta de serviço através da variável');
        console.error('FIREBASE_SERVICE_ACCOUNT_PATH no arquivo .env ou coloque o arquivo');
        console.error('*-firebase-adminsdk-*.json na raiz do projeto.');
        console.error('================================================================');
        throw new Error('Credenciais do Firebase ausentes. Verifique o arquivo .env.');
    }

    if (!admin.apps.length) {
        admin.initializeApp({
            credential: admin.credential.cert(credentials)
        });
    }

    firestoreDb = admin.firestore();
    // Permite ignorar propriedades undefined para prevenir falhas em updates parciais
    firestoreDb.settings({ ignoreUndefinedProperties: true });
    initialized = true;

    return firestoreDb;
}

/**
 * Gera o próximo ID numérico sequencial para uma coleção simulando o AUTO_INCREMENT
 * @param {string} collectionName 
 * @returns {Promise<number>}
 */
async function getNextSequence(collectionName) {
    const db = initFirebase();
    const counterRef = db.collection('_counters').doc(collectionName);

    return db.runTransaction(async (transaction) => {
        const doc = await transaction.get(counterRef);
        let nextVal = 1;

        if (doc.exists) {
            nextVal = (doc.data().current || 0) + 1;
        } else {
            // Se o contador ainda não foi criado, verifica se já há documentos na coleção para continuar a numeração
            const snapshot = await db.collection(collectionName).orderBy('id', 'desc').limit(1).get();
            if (!snapshot.empty) {
                const maxId = snapshot.docs[0].data().id;
                if (typeof maxId === 'number') {
                    nextVal = maxId + 1;
                }
            }
        }

        transaction.set(counterRef, { current: nextVal }, { merge: true });
        return nextVal;
    });
}

module.exports = {
    admin,
    getFirestore: initFirebase,
    getNextSequence,
    isInitialized: () => initialized
};

