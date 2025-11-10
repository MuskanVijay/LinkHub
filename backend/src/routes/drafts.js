const express = require('express');
const router = express.Router();
const { saveDraft, getDrafts } = require('../controllers/draftsController');

router.post('/save', saveDraft);
router.get('/:userId', getDrafts);

module.exports = router;