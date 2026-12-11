/**
 * SENTRY - Fila de Comandos Remotos para Dispositivos ESP32 (via HTTP Polling)
 * ─────────────────────────────────────────────────────────────────────────────
 * Permite ligar/desligar a energia de uma sala remotamente pelo painel web sem
 * depender de um broker MQTT externo. Cada ESP32 consulta GET /api/v1/device/commands
 * periodicamente (a cada ~2,5s) e confirma a execução em POST /api/v1/device/commands/ack.
 */

const COMMAND_TTL_MS = 5 * 60 * 1000; // Comandos expiram após 5 min se o ESP32 estiver offline

class RemoteCommandService {
    constructor() {
        // deviceCode (UPPERCASE) -> { id, device_id, room_id, action, requested_by, created_at, expires_at, status }
        this.pendingByDevice = new Map();
        this.lastAckByDevice = new Map();
        this.seq = 1;
    }

    normalizeDeviceCode(deviceCode) {
        return String(deviceCode || '').trim().toUpperCase();
    }

    /**
     * Enfileira um comando POWER_ON ou POWER_OFF para um dispositivo específico.
     * Substitui qualquer comando pendente anterior do mesmo dispositivo (última intenção vence).
     */
    enqueue({ deviceCode, roomId, action, requestedByUserId = null, requestedByName = null }) {
        const key = this.normalizeDeviceCode(deviceCode);
        if (!key) return null;

        const normalizedAction = String(action || '').trim().toUpperCase();
        if (normalizedAction !== 'POWER_ON' && normalizedAction !== 'POWER_OFF') {
            throw new Error('Ação remota inválida. Use POWER_ON ou POWER_OFF.');
        }

        const now = Date.now();
        const command = {
            id: `CMD-${now}-${this.seq++}`,
            device_id: key,
            room_id: roomId ? Number(roomId) : null,
            action: normalizedAction,
            requested_by_user_id: requestedByUserId ? Number(requestedByUserId) : null,
            requested_by_name: requestedByName || null,
            status: 'PENDING',
            created_at: new Date(now).toISOString(),
            expires_at: new Date(now + COMMAND_TTL_MS).toISOString()
        };

        this.pendingByDevice.set(key, command);
        return command;
    }

    /**
     * Consulta o comando pendente atual do dispositivo (descartando se expirado).
     */
    getPending(deviceCode) {
        const key = this.normalizeDeviceCode(deviceCode);
        const cmd = this.pendingByDevice.get(key);
        if (!cmd) return null;

        if (Date.now() > new Date(cmd.expires_at).getTime()) {
            this.pendingByDevice.delete(key);
            return null;
        }
        return cmd;
    }

    /**
     * Confirma a execução de um comando pelo ESP32.
     */
    acknowledge(deviceCode, commandId, { powerState = null, note = null } = {}) {
        const key = this.normalizeDeviceCode(deviceCode);
        const pending = this.pendingByDevice.get(key);

        if (pending && (!commandId || pending.id === commandId)) {
            this.pendingByDevice.delete(key);
        }

        const ack = {
            command_id: commandId || (pending ? pending.id : null),
            device_id: key,
            action: pending ? pending.action : null,
            power_state: powerState,
            note,
            acknowledged_at: new Date().toISOString()
        };

        this.lastAckByDevice.set(key, ack);
        return ack;
    }

    getLastAck(deviceCode) {
        return this.lastAckByDevice.get(this.normalizeDeviceCode(deviceCode)) || null;
    }
}

module.exports = new RemoteCommandService();
