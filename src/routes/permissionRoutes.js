const express = require('express');
const router = express.Router();
const PermissionController = require('../controllers/PermissionController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

router.use(authMiddleware, adminMiddleware);

router.get('/', PermissionController.listPermissions);
router.post('/', PermissionController.grantPermission);
router.delete('/:id', PermissionController.revokePermission);

module.exports = router;
