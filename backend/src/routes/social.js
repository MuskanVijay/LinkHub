const express = require('express');
const router = express.Router();
const socialController = require('../controllers/socialController');
const authMiddleware = require('../middleware/authMiddleware');

// ==================== PUBLIC ROUTES ====================
// Test route
router.get('/test-route', (req, res) => {
  console.log('✅ /api/social/test-route hit');
  res.json({ 
    success: true, 
    message: 'Social routes are working!',
    timestamp: new Date().toISOString()
  });
});

router.get('/facebook/callback', socialController.facebookCallback);
router.get('/callback/facebook', socialController.facebookCallback);
router.get('/instagram/callback', socialController.instagramCallback);
router.get('/callback/instagram', socialController.instagramCallback);

// Placeholder callbacks
router.get('/twitter/callback', (req, res) => {
  res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?connected=twitter`);
});

router.get('/linkedin/callback', (req, res) => {
  res.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3000'}/settings?connected=linkedin`);
});

// ==================== AUTHENTICATED ROUTES ====================
router.use(authMiddleware);

// Account management
router.get('/accounts', socialController.getConnectedAccounts);
router.get('/oauth/:platform', socialController.getOAuthUrl);
router.delete('/accounts/:id', socialController.disconnectAccount);

// Publishing
router.post('/publish-draft/:draftId', socialController.publishToSocialMedia);
router.post('/publish/:draftId', socialController.publishDraft); // legacy

// Debug and test endpoints
router.get('/debug-accounts', socialController.debugAccounts);
router.post('/test-connection', socialController.createTestConnection);
router.post('/better-test-connections', socialController.createBetterTestConnections);
router.post('/test-connection-instagram', socialController.createTestInstagramConnection);
router.post('/create-test-accounts', socialController.createDevelopmentTestAccounts);
router.post('/save-token', authMiddleware, socialController.saveSocialToken);
module.exports = router;