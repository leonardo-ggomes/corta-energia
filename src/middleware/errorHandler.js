const { error } = require('../utils/responseHelper');

/**
 * Middleware centralizado de tratamento de erros
 */
function errorHandler(err, req, res, next) {
    console.error(`[ERROR] [${req.method} ${req.url}]:`, err);

    const statusCode = err.statusCode || 500;
    const errorCode = err.code || 'INTERNAL_ERROR';
    const message = statusCode === 500
        ? 'Ocorreu um erro interno nos servidores do SENTRY. Tente novamente mais tarde.'
        : err.message;

    return error(res, message, statusCode, errorCode, err.errors || null);
}

module.exports = errorHandler;
