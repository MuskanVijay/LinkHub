const express = require('express');
const router = express.Router();
const uploadMiddleware = require('../middleware/uploadMiddleware');
const { 
  signup, 
  login, 
  verifyOtp, 
  getUserProfile, 
  updateProfile, 
  getAllUsers, 
  testEmail,
  getCurrentUser,
  deleteAccount,
  uploadProfilePicture,
  removeProfilePicture,
  forgotPassword,
  validateResetToken,       
  updatePasswordWithToken   
} = require('../controllers/usersController');
const authMiddleware = require('../middleware/authMiddleware');

// === PUBLIC ROUTES ===
router.get('/test-email', testEmail);
router.post('/signup', signup);
router.post('/login', login);
router.post('/verify-otp', verifyOtp);

// === PASSWORD RESET ROUTES ===
router.post('/forgot-password', forgotPassword);
router.get('/reset-password', validateResetToken); // GET to validate token
router.post('/update-password', updatePasswordWithToken); // POST to update password

// === PROTECTED ROUTES ===
router.get('/all', authMiddleware, getAllUsers);
router.get('/me', authMiddleware, getCurrentUser);

// Profile picture routes
router.delete('/profile-picture', authMiddleware, removeProfilePicture);
router.post('/upload-profile-picture', authMiddleware, uploadMiddleware, uploadProfilePicture);

// User profile routes (keep these last to avoid conflict)
router.get('/:id', authMiddleware, getUserProfile);
router.put('/:id', authMiddleware, updateProfile);
router.delete('/:id', authMiddleware, deleteAccount);

module.exports = router;