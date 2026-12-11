const express = require('express');
const router = express.Router();
const DeviceController = require('../controllers/DeviceController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

router.use(authMiddleware, adminMiddleware);

router.get('/', DeviceController.listDevices);
router.post('/', DeviceController.createDevice);
router.get('/:id', DeviceController.getDevice);
router.put('/:id', DeviceController.updateDevice);
router.patch('/:id/status', DeviceController.toggleDeviceStatus);
router.post('/:id/regenerate-key', DeviceController.regenerateApiKey);

module.exports = router;
