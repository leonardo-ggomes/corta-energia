const express = require('express');
const session = require('express-session');
const path = require('path');
require('dotenv').config();

// Rotas da API
const authRoutes = require('./routes/authRoutes');
const deviceApiRoutes = require('./routes/deviceApiRoutes');
const userRoutes = require('./routes/userRoutes');
const roomRoutes = require('./routes/roomRoutes');
const deviceRoutes = require('./routes/deviceRoutes');
const cardRoutes = require('./routes/cardRoutes');
const permissionRoutes = require('./routes/permissionRoutes');
const accessLogRoutes = require('./routes/accessLogRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const auditLogRoutes = require('./routes/auditLogRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');

const errorHandler = require('./middleware/errorHandler');

const app = express();

// Parsers para JSON e formulários
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Servidor de arquivos estáticos (HTML5, CSS3, JavaScript puro)
app.use(express.static(path.join(__dirname, '../public')));

// Gerenciamento de Sessão Web Segura
app.use(session({
    name: 'sentry.sid',
    secret: process.env.SESSION_SECRET || 'sentry_fallback_secret_key_senai_2026',
    resave: false,
    saveUninitialized: false,
    cookie: {
        httpOnly: true, // Proteção contra roubo via XSS
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        maxAge: 1000 * 60 * 60 * 8 // 8 horas
    }
}));

// Montagem das Rotas REST da API (v1)
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/device', deviceApiRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/rooms', roomRoutes);
app.use('/api/v1/devices', deviceRoutes);
app.use('/api/v1/cards', cardRoutes);
app.use('/api/v1/permissions', permissionRoutes);
app.use('/api/v1/access-logs', accessLogRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/audit-logs', auditLogRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);

// Endpoint de verificação de integridade da API
app.get('/api/health', (req, res) => {
    res.json({
        status: 'UP',
        service: 'SENTRY API',
        version: '1.0.0',
        timestamp: new Date().toISOString()
    });
});

// Middleware Central de Erros
app.use(errorHandler);

module.exports = app;
