/**
 * Middleware para extrair a chave de API do dispositivo ESP32
 * Suporta:
 * 1. Header 'X-Device-Api-Key'
 * 2. Header 'Authorization: Bearer <key>'
 * 3. Campo no corpo 'api_key' ou 'device_token'
 */
function deviceAuthMiddleware(req, res, next) {
    let apiKey = req.headers['x-device-api-key'] || req.headers['x-api-key'];

    if (!apiKey && req.headers.authorization) {
        const parts = req.headers.authorization.split(' ');
        if (parts.length === 2 && (parts[0] === 'Bearer' || parts[0] === 'ApiKey')) {
            apiKey = parts[1];
        }
    }

    if (!apiKey && req.body) {
        apiKey = req.body.api_key || req.body.device_token || req.body.token;
    }

    req.deviceApiKey = apiKey ? String(apiKey).trim() : null;
    next();
}

module.exports = deviceAuthMiddleware;
