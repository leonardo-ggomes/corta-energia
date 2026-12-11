const { error } = require('../utils/responseHelper');

/**
 * Middleware para garantir que o usuário está autenticado
 */
function authMiddleware(req, res, next) {
    const user = req.session ? req.session.usuarioLogado : null;

    if (!user) {
        // Se a requisição for para API REST, responde JSON 401
        if (req.xhr || req.headers.accept?.includes('application/json') || req.originalUrl?.startsWith('/api/')) {
            return error(res, 'Sessão expirada ou não autenticada. Faça login para continuar.', 401, 'UNAUTHORIZED');
        }
        // Se for acesso direto pelo navegador em páginas, redireciona para a tela de login
        return res.redirect('/login.html');
    }

    req.user = user;
    next();
}

module.exports = authMiddleware;
