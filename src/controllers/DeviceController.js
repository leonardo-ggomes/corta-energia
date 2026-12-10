const DeviceModel = require('../models/DeviceModel');
const RoomModel = require('../models/RoomModel');
const AuditService = require('../services/AuditService');
const { generateApiKey, hashApiKey } = require('../utils/apiKeyUtils');
const { success, error } = require('../utils/responseHelper');

class DeviceController {
    static async listDevices(req, res, next) {
        try {
            const { search, room_id, status, connection_status } = req.query;
            const devices = await DeviceModel.listAll({
                search,
                roomId: room_id ? parseInt(room_id, 10) : null,
                status,
                connectionStatus: connection_status
            });
            return success(res, { devices });
        } catch (err) {
            next(err);
        }
    }

    static async getDevice(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const device = await DeviceModel.findById(id);
            if (!device) {
                return error(res, 'Dispositivo não encontrado.', 404, 'NOT_FOUND');
            }
            // Remove hash da chave da resposta
            delete device.api_key_hash;
            return success(res, { device });
        } catch (err) {
            next(err);
        }
    }

    static async createDevice(req, res, next) {
        try {
            const { device_id, name, room_id, status, firmware_version, mac_address } = req.body;

            if (!device_id || !name || !room_id) {
                return error(res, 'Identificador (device_id), nome e sala vinculada são obrigatórios.', 400);
            }

            const existing = await DeviceModel.findByDeviceId(device_id);
            if (existing) {
                return error(res, 'Já existe um dispositivo cadastrado com este device_id.', 409, 'DEVICE_ID_EXISTS');
            }

            const room = await RoomModel.findById(parseInt(room_id, 10));
            if (!room) {
                return error(res, 'A sala informada para associação do dispositivo não existe.', 404, 'ROOM_NOT_FOUND');
            }

            // Gera chave de API segura para o firmware do ESP32
            const rawApiKey = generateApiKey(`sentry_${device_id.toLowerCase().replace(/[^a-z0-9]/g, '_')}_`);
            const api_key_hash = hashApiKey(rawApiKey);

            const newDeviceId = await DeviceModel.create({
                device_id,
                name,
                room_id: parseInt(room_id, 10),
                api_key_hash,
                status: status || 'ACTIVE',
                firmware_version: firmware_version || '1.0.0',
                mac_address
            });

            const createdDevice = await DeviceModel.findById(newDeviceId);
            delete createdDevice.api_key_hash;

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'CREATE_DEVICE',
                targetType: 'DEVICE',
                targetId: newDeviceId,
                details: { device_id: createdDevice.device_id, name: createdDevice.name, room_id: createdDevice.room_id },
                ipAddress: req.ip
            });

            // ATENÇÃO: A rawApiKey só é exibida uma única vez no momento do cadastro!
            return success(res, {
                device: createdDevice,
                raw_api_key: rawApiKey,
                instructions: 'Copie esta chave de API imediatamente. Por motivos de segurança, ela não será exibida novamente.'
            }, 'Dispositivo ESP32 cadastrado com sucesso.', 201);
        } catch (err) {
            next(err);
        }
    }

    static async updateDevice(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const { name, room_id, status, firmware_version, mac_address } = req.body;

            const existing = await DeviceModel.findById(id);
            if (!existing) {
                return error(res, 'Dispositivo não encontrado.', 404, 'NOT_FOUND');
            }

            if (room_id && room_id !== existing.room_id) {
                const room = await RoomModel.findById(parseInt(room_id, 10));
                if (!room) {
                    return error(res, 'A sala informada para transferência do dispositivo não existe.', 404, 'ROOM_NOT_FOUND');
                }
            }

            await DeviceModel.update(id, {
                name: name || existing.name,
                room_id: room_id ? parseInt(room_id, 10) : existing.room_id,
                status: status || existing.status,
                firmware_version: firmware_version || existing.firmware_version,
                mac_address: mac_address !== undefined ? mac_address : existing.mac_address
            });

            const updatedDevice = await DeviceModel.findById(id);
            delete updatedDevice.api_key_hash;

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'UPDATE_DEVICE',
                targetType: 'DEVICE',
                targetId: id,
                details: { device_id: updatedDevice.device_id, name: updatedDevice.name },
                ipAddress: req.ip
            });

            return success(res, { device: updatedDevice }, 'Dados do dispositivo atualizados com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async toggleDeviceStatus(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const device = await DeviceModel.findById(id);
            if (!device) {
                return error(res, 'Dispositivo não encontrado.', 404, 'NOT_FOUND');
            }

            const newStatus = device.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
            await DeviceModel.updateStatus(id, newStatus);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'TOGGLE_DEVICE_STATUS',
                targetType: 'DEVICE',
                targetId: id,
                details: { device_id: device.device_id, previousStatus: device.status, newStatus },
                ipAddress: req.ip
            });

            return success(res, { id, status: newStatus }, `Dispositivo ${newStatus === 'ACTIVE' ? 'ativado' : 'desativado'} com sucesso.`);
        } catch (err) {
            next(err);
        }
    }

    static async regenerateApiKey(req, res, next) {
        try {
            const id = parseInt(req.params.id, 10);
            const device = await DeviceModel.findById(id);
            if (!device) {
                return error(res, 'Dispositivo não encontrado.', 404, 'NOT_FOUND');
            }

            const rawApiKey = generateApiKey(`sentry_${device.device_id.toLowerCase().replace(/[^a-z0-9]/g, '_')}_`);
            const api_key_hash = hashApiKey(rawApiKey);

            await DeviceModel.updateApiKeyHash(id, api_key_hash);

            await AuditService.log({
                actorUserId: req.user.id,
                action: 'REGENERATE_DEVICE_API_KEY',
                targetType: 'DEVICE',
                targetId: id,
                details: { device_id: device.device_id },
                ipAddress: req.ip
            });

            return success(res, {
                device_id: device.device_id,
                raw_api_key: rawApiKey,
                instructions: 'Nova chave gerada. O firmware do ESP32 precisará ser atualizado com este novo token.'
            }, 'Chave de API do dispositivo redefinida com sucesso.');
        } catch (err) {
            next(err);
        }
    }
}

module.exports = DeviceController;
