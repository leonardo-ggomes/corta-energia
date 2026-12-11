const express = require('express');
const router = express.Router();
const CardController = require('../controllers/CardController');
const authMiddleware = require('../middleware/authMiddleware');
const adminMiddleware = require('../middleware/adminMiddleware');

router.use(authMiddleware, adminMiddleware);

router.get('/', CardController.listCards);
router.get('/enrollment/status', CardController.getEnrollmentStatus);
router.post('/enrollment/start', CardController.startEnrollment);
router.post('/enrollment/stop', CardController.stopEnrollment);
router.post('/', CardController.createCard);
router.put('/:id', CardController.updateCard);
router.patch('/:id/status', CardController.updateCardStatus);
router.delete('/:id', CardController.deleteCard);

module.exports = router;
