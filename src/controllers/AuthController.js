const AuthService = require('../services/AuthService');
const AuditService = require('../services/AuditService');
const { success, error } = require('../utils/responseHelper');

class AuthController {
    static async login(req, res, next) {
        try {
            const { email, password } = req.body;
            const user = await AuthService.authenticate(email, password);

            // Armazena sessão do usuário
            req.session.usuarioLogado = user;

            await AuditService.log({
                actorUserId: user.id,
                action: 'USER_LOGIN',
                targetType: 'USER',
                targetId: user.id,
                details: { email: user.email, role: user.role_name },
                ipAddress: req.ip
            });

            return success(res, { user }, 'Login realizado com sucesso.');
        } catch (err) {
            next(err);
        }
    }

    static async logout(req, res, next) {
        try {
            const user = req.session ? req.session.usuarioLogado : null;

            if (user) {
                await AuditService.log({
                    actorUserId: user.id,
                    action: 'USER_LOGOUT',
                    targetType: 'USER',
                    targetId: user.id,
                    details: { email: user.email },
                    ipAddress: req.ip
                });
            }

            req.session.destroy((err) => {
                if (err) {
                    return error(res, 'Erro ao encerrar a sessão.', 500);
                }
                res.clearCookie('connect.sid');
                return success(res, null, 'Sessão encerrada com sucesso.');
            });
        } catch (err) {
            next(err);
        }
    }

    static async me(req, res, next) {
        try {
            const user = req.session ? req.session.usuarioLogado : null;
            if (!user) {
                return error(res, 'Não autenticado.', 401, 'UNAUTHORIZED');
            }
            return success(res, { user });
        } catch (err) {
            next(err);
        }
    }
}

module.exports = AuthController;
