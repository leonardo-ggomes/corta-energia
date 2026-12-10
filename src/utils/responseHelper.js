/**
 * Utilitário para padronização de respostas REST JSON
 */

/**
 * Resposta de sucesso padronizada
 * @param {import('express').Response} res 
 * @param {any} data 
 * @param {string} message 
 * @param {number} statusCode 
 */
function success(res, data = null, message = 'Operação realizada com sucesso.', statusCode = 200) {
    return res.status(statusCode).json({
        success: true,
        message,
        data,
        timestamp: new Date().toISOString()
    });
}

/**
 * Resposta de erro padronizada
 * @param {import('express').Response} res 
 * @param {string} message 
 * @param {number} statusCode 
 * @param {string} errorCode 
 * @param {any} errors 
 */
function error(res, message = 'Ocorreu um erro no processamento.', statusCode = 400, errorCode = 'BAD_REQUEST', errors = null) {
    const payload = {
        success: false,
        errorCode,
        message,
        timestamp: new Date().toISOString()
    };
    if (errors) {
        payload.errors = errors;
    }
    return res.status(statusCode).json(payload);
}

module.exports = {
    success,
    error
};
