const crypto = require('crypto');

/**
 * Gera um token seguro para autenticação do ESP32
 * @param {string} prefix 
 * @returns {string} Token aleatório de 48 caracteres hexadecimais
 */
function generateApiKey(prefix = 'sentry_esp32_') {
    const randomHex = crypto.randomBytes(24).toString('hex');
    return `${prefix}${randomHex}`;
}

/**
 * Gera hash SHA-256 da chave de API do dispositivo
 * @param {string} apiKey 
 * @returns {string}
 */
function hashApiKey(apiKey) {
    if (!apiKey || typeof apiKey !== 'string') {
        throw new Error('Chave de API inválida para geração de hash.');
    }
    return crypto.createHash('sha256').update(apiKey.trim()).digest('hex');
}

/**
 * Compara a chave fornecida com o hash armazenado em tempo constante
 * @param {string} apiKey 
 * @param {string} storedHash 
 * @returns {boolean}
 */
function verifyApiKey(apiKey, storedHash) {
    if (!apiKey || !storedHash) return false;
    const computedHash = hashApiKey(apiKey);
    
    // Comparação segura contra timing attacks
    const bufA = Buffer.from(computedHash, 'utf8');
    const bufB = Buffer.from(storedHash, 'utf8');
    
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = {
    generateApiKey,
    hashApiKey,
    verifyApiKey
};
