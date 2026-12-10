const app = require('./src/app');
const db = require('./src/config/db');

const PORT = process.env.PORT || 3000;

const server = app.listen(PORT, () => {
    console.log('====================================================');
    console.log(`🛡️  SENTRY - SISTEMA DE CONTROLE DE ACESSO IOT`);
    console.log(`📡 Servidor ativo na porta: ${PORT}`);
    console.log(`🌐 Painel Web: http://localhost:${PORT}`);
    console.log(`🔌 Driver de Banco: ${db.type.toUpperCase()}`);
    console.log('====================================================');
});

// Tratamento de encerramento seguro
process.on('SIGTERM', () => {
    console.log('Sinal SIGTERM recebido. Encerrando servidor graciosamente...');
    server.close(() => {
        if (db.close) db.close();
        process.exit(0);
    });
});
