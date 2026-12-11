const RfidCardModel = require('../models/RfidCardModel');
const RealtimeService = require('./RealtimeService');

const DEFAULT_TTL_MS = 120 * 1000; // 2 minutos

class EnrollmentService {
    constructor() {
        this.activeSession = null;
        this.lastScan = null;
    }

    _cleanupIfExpired() {
        if (this.activeSession && Date.now() >= this.activeSession.expiresAt) {
            this.activeSession = null;
        }
    }

    start({ adminUserId, deviceId = null, ttlMs = DEFAULT_TTL_MS } = {}) {
        const cleanDeviceId = deviceId && String(deviceId).trim() && String(deviceId).trim().toUpperCase() !== 'ALL'
            ? String(deviceId).trim().toUpperCase()
            : null;

        const now = Date.now();
        this.activeSession = {
            adminUserId: Number(adminUserId) || null,
            deviceId: cleanDeviceId,
            startedAt: now,
            expiresAt: now + Math.max(10000, Number(ttlMs) || DEFAULT_TTL_MS)
        };
        this.lastScan = null;

        return this.getStatus();
    }

    stop() {
        this.activeSession = null;
        return this.getStatus();
    }

    isListeningForDevice(deviceCode) {
        this._cleanupIfExpired();
        if (!this.activeSession) return false;
        if (!this.activeSession.deviceId) return true;
        return String(deviceCode || '').trim().toUpperCase() === this.activeSession.deviceId;
    }

    getStatus() {
        this._cleanupIfExpired();
        return {
            active: Boolean(this.activeSession),
            device_id: this.activeSession ? this.activeSession.deviceId : null,
            expires_at: this.activeSession ? new Date(this.activeSession.expiresAt).toISOString() : null,
            last_scan: this.lastScan
        };
    }

    async recordScan({ device, rfidUid, source = 'esp32' }) {
        const cleanUid = String(rfidUid || '').trim().toUpperCase();
        const existingCard = await RfidCardModel.findByUid(cleanUid);

        const scanEvent = {
            rfid_uid: cleanUid,
            device_id: device ? device.device_id : null,
            device_name: device ? device.name : null,
            room_name: device ? device.room_name : null,
            already_registered: Boolean(existingCard),
            existing_card: existingCard ? {
                id: existingCard.id,
                rfid_uid: existingCard.rfid_uid,
                status: existingCard.status,
                label: existingCard.label,
                user_id: existingCard.user_id,
                user_name: existingCard.user_name,
                user_email: existingCard.user_email
            } : null,
            source,
            scanned_at: new Date().toISOString()
        };

        this.lastScan = scanEvent;
        // Encerra o modo de captura após ler o cartão para o leitor voltar ao acesso normal imediatamente
        this.activeSession = null;

        RealtimeService.emitCardScannedEvent(scanEvent);
        return scanEvent;
    }

    async captureIfListening({ device, rfidUid }) {
        if (!device || !this.isListeningForDevice(device.device_id)) {
            return null;
        }
        return this.recordScan({ device, rfidUid, source: 'enrollment_mode' });
    }
}

module.exports = new EnrollmentService();
