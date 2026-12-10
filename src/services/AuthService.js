const UserModel = require('../models/UserModel');
const { comparePassword } = require('../utils/passwordUtils');

class AuthService {
    /**
     * Autentica usuário pelo e-mail e senha
     * @param {string} email 
     * @param {string} password 
     * @returns {Promise<Object>} Dados do usuário autenticado
     */
    static async authenticate(email, password) {
        if (!email || !password) {
            const err = new Error('E-mail e senha são obrigatórios.');
            err.statusCode = 400;
            err.code = 'MISSING_CREDENTIALS';
            throw err;
        }

        const user = await UserModel.findByEmail(email, true);
        if (!user) {
            const err = new Error('Credenciais inválidas. Verifique seu e-mail e senha.');
            err.statusCode = 401;
            err.code = 'INVALID_CREDENTIALS';
            throw err;
        }

        if (user.status !== 'ACTIVE') {
            const err = new Error('Esta conta de usuário está desativada. Entre em contato com a coordenação.');
            err.statusCode = 403;
            err.code = 'ACCOUNT_INACTIVE';
            throw err;
        }

        const isPasswordValid = await comparePassword(password, user.password_hash);
        if (!isPasswordValid) {
            const err = new Error('Credenciais inválidas. Verifique seu e-mail e senha.');
            err.statusCode = 401;
            err.code = 'INVALID_CREDENTIALS';
            throw err;
        }

        // Retorna usuário seguro sem o hash da senha
        const { password_hash, ...safeUser } = user;
        return safeUser;
    }
}

module.exports = AuthService;
