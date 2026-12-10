const express = require('express');
const router = express.Router();
const AccessLogController = require('../controllers/AccessLogController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

// Stream em tempo real (SSE) para usuário autenticado (escopo filtrado no controller)
router.get('/stream', authMiddleware, AccessLogController.streamLogs);

// Rota restrita do próprio usuário (autenticado)
router.get('/my', authMiddleware, AccessLogController.listMyLogs);

// Rotas administrativas gerais
router.get('/stats', authMiddleware, adminMiddleware, AccessLogController.getStats);
router.get('/', authMiddleware, adminMiddleware, AccessLogController.listAdminLogs);

module.exports = router;
