const { error } = require('../utils/responseHelper');

/**
 * Middleware para restringir acesso exclusivamente ao perfil ADMIN
 */
function adminMiddleware(req, res, next) {
    const user = req.user || (req.session ? req.session.usuarioLogado : null);

    if (!user || user.role_name !== 'ADMIN') {
        if (req.xhr || req.headers.accept?.includes('application/json') || req.originalUrl?.startsWith('/api/')) {
            return error(res, 'Acesso negado. Esta operação exige privilégios de Administrador.', 403, 'FORBIDDEN');
        }
        return res.status(403).send('Acesso Negado: Privilégios insuficientes.');
    }

    next();
}

module.exports = adminMiddleware;
