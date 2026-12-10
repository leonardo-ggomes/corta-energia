const express = require('express');
const router = express.Router();
const DashboardController = require('../controllers/DashboardController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

// Métricas administrativas (exclusivo ADMIN)
router.get('/admin', authMiddleware, adminMiddleware, DashboardController.getAdminMetrics);

// Métricas e resumo individual (USER ou ADMIN)
router.get('/user', authMiddleware, DashboardController.getUserMetrics);

module.exports = router;
