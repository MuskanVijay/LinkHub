require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ type: '*/*' })); 
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Debug middleware
app.use((req, res, next) => {
  console.log(`📥 ${req.method} ${req.url}`);
  next();
});

// === ROUTES ===
const userRoutes = require('./routes/users');
app.use('/api/users', userRoutes);

// ✅ ADD ADMIN ROUTES HERE
const adminRoutes = require('./routes/admin');
app.use('/api/admin', adminRoutes);

// === 404 ===
app.use((req, res) => {
  console.log(`❌ 404: ${req.method} ${req.url}`);
  res.status(404).json({ error: 'Not found', path: req.url });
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
  console.log(`🔗 Admin routes available at: http://localhost:${PORT}/api/admin/`);
});