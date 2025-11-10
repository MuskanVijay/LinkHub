const express = require('express');
const router = express.Router();
const { signup, login, verify2FA, getUserProfile, updateProfile ,getAllUsers } = require('../controllers/usersController');
const authMiddleware = require('../middleware/authMiddleware');

router.post('/signup', signup);
router.post('/login', login);
router.post('/verify-2fa', verify2FA);
router.get('/all', getAllUsers);
router.get('/:id', authMiddleware, getUserProfile);
router.put('/:id', authMiddleware, updateProfile);

module.exports = router;