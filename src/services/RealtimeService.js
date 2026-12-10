const EventEmitter = require('events');
const db = require('../config/db');

class RealtimeService extends EventEmitter {
    constructor() {
        super();
        this.setMaxListeners(100);
        this.clients = new Set();
        this.firestoreUnsubscribe = null;
        this.usageUnsubscribe = null;
        this.initialSnapshotDone = false;
        this.initialUsageSnapshotDone = false;
    }

    registerClient(client) {
        this.clients.add(client);
        this.ensureFirestoreListener();
    }

    unregisterClient(client) {
        this.clients.delete(client);
        if (this.clients.size === 0) {
            this.stopFirestoreListener();
        }
    }

    ensureFirestoreListener() {
        if (!(db.isFirebase && db.isFirebase())) {
            return;
        }

        if (!this.firestoreUnsubscribe) {
            try {
                this.initialSnapshotDone = false;
                this.firestoreUnsubscribe = db.firestore
                    .collection('access_logs')
                    .onSnapshot(
                        (snapshot) => {
                            if (!this.initialSnapshotDone) {
                                this.initialSnapshotDone = true;
                                return;
                            }

                            snapshot.docChanges().forEach((change) => {
                                if (change.type === 'added' || change.type === 'modified') {
                                    const data = change.doc.data() || {};
                                    this.emitAccessLogEvent({
                                        type: change.type === 'added' ? 'ACCESS_LOG_CREATED' : 'ACCESS_LOG_UPDATED',
                                        log_id: data.id || Number(change.doc.id) || null,
                                        user_id: data.user_id || null,
                                        device_id: data.device_id || null,
                                        room_id: data.room_id || null,
                                        decision: data.decision || null,
                                        reason_code: data.reason_code || null,
                                        rfid_uid: data.rfid_uid_received || null,
                                        source: 'firestore'
                                    });
                                }
                            });
                        },
                        (err) => {
                            console.warn('[RealtimeService] Erro no listener Firestore access_logs:', err.message);
                        }
                    );
            } catch (err) {
                console.warn('[RealtimeService] Não foi possível iniciar listener Firestore:', err.message);
            }
        }

        if (!this.usageUnsubscribe) {
            try {
                this.initialUsageSnapshotDone = false;
                this.usageUnsubscribe = db.firestore
                    .collection('room_usage_sessions')
                    .onSnapshot(
                        (snapshot) => {
                            if (!this.initialUsageSnapshotDone) {
                                this.initialUsageSnapshotDone = true;
                                return;
                            }

                            snapshot.docChanges().forEach((change) => {
                                if (change.type === 'added' || change.type === 'modified') {
                                    const data = change.doc.data() || {};
                                    this.emitRoomUsageEvent({
                                        type: data.status === 'ACTIVE' ? 'ROOM_USAGE_STARTED' : 'ROOM_USAGE_ENDED',
                                        session_id: data.id || Number(change.doc.id) || null,
                                        room_id: data.room_id || null,
                                        user_id: data.user_id || null,
                                        status: data.status || null,
                                        source: 'firestore'
                                    });
                                }
                            });
                        },
                        (err) => {
                            console.warn('[RealtimeService] Erro no listener Firestore room_usage_sessions:', err.message);
                        }
                    );
            } catch (err) {
                console.warn('[RealtimeService] Não foi possível iniciar listener room_usage_sessions:', err.message);
            }
        }
    }

    stopFirestoreListener() {
        if (this.firestoreUnsubscribe) {
            try {
                this.firestoreUnsubscribe();
            } catch (_) {
                // ignore
            }
            this.firestoreUnsubscribe = null;
            this.initialSnapshotDone = false;
        }
        if (this.usageUnsubscribe) {
            try {
                this.usageUnsubscribe();
            } catch (_) {
                // ignore
            }
            this.usageUnsubscribe = null;
            this.initialUsageSnapshotDone = false;
        }
    }

    emitAccessLogEvent(payload) {
        this.emit('access_log', {
            timestamp: new Date().toISOString(),
            ...payload
        });
    }

    emitRoomUsageEvent(payload) {
        this.emit('room_usage', {
            timestamp: new Date().toISOString(),
            ...payload
        });
    }

    emitCardScannedEvent(payload) {
        this.emit('card_scanned', {
            timestamp: new Date().toISOString(),
            ...payload
        });
    }
}

module.exports = new RealtimeService();
