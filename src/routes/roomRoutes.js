const express = require('express');
const router = express.Router();
const RoomController = require('../controllers/RoomController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

router.use(authMiddleware, adminMiddleware);

router.get('/', RoomController.listRooms);
router.post('/', RoomController.createRoom);
router.get('/usage', RoomController.getRoomUsage);
router.post('/usage/:sessionId/end', RoomController.endUsageSession);
router.get('/:id', RoomController.getRoom);
router.put('/:id', RoomController.updateRoom);
router.patch('/:id/status', RoomController.toggleRoomStatus);
router.post('/:id/power', RoomController.setRoomPower);

module.exports = router;
