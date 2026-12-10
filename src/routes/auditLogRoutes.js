const express = require('express');
const router = express.Router();
const AuditLogController = require('../controllers/AuditLogController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

router.use(authMiddleware, adminMiddleware);

router.get('/', AuditLogController.listLogs);

module.exports = router;
