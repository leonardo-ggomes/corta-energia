const bcrypt = require('bcryptjs');

const SALT_ROUNDS = 10;

/**
 * Gera hash seguro para a senha informada
 * @param {string} password 
 * @returns {Promise<string>}
 */
async function hashPassword(password) {
    if (!password || typeof password !== 'string') {
        throw new Error('Senha inválida para geração de hash.');
    }
    return bcrypt.hash(password, SALT_ROUNDS);
}

/**
 * Compara senha em texto plano com o hash armazenado
 * @param {string} password 
 * @param {string} hash 
 * @returns {Promise<boolean>}
 */
async function comparePassword(password, hash) {
    if (!password || !hash) return false;
    return bcrypt.compare(password, hash);
}

module.exports = {
    hashPassword,
    comparePassword
};
