require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('./generated/prisma');

const app = express();

// === MIDDLEWARE MUST BE FIRST ===
app.use(cors());
app.use(express.json({ type: '*/*' })); // FORCE JSON PARSING

// === ROUTES ===
const userRoutes = require('./routes/users');
app.use('/api/users', userRoutes);

// === 404 ===
app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// === ERROR HANDLER ===
app.use((err, req, res, next) => {
  console.error('ERROR:', err);
  res.status(500).json({ error: 'Server error' });
});

// === START ===
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});