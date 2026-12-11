const express = require('express');
const router = express.Router();
const UserController = require('../controllers/UserController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

// Todas as rotas de usuários exigem ADMIN
router.use(authMiddleware, adminMiddleware);

router.get('/', UserController.listUsers);
router.post('/', UserController.createUser);
router.get('/:id', UserController.getUser);
router.put('/:id', UserController.updateUser);
router.patch('/:id/status', UserController.toggleUserStatus);
router.get('/:id/cards', UserController.getUserCards);
router.get('/:id/permissions', UserController.getUserPermissions);

module.exports = router;
