const express = require('express');
const router = express.Router();
const { saveDraft, getDrafts } = require('../controllers/draftsController');

router.post('/save', saveDraft);
router.get('/:userId', getDrafts);
router.get('/', protect, getUserDrafts);

module.exports = router;