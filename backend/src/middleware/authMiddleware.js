const jwt = require('jsonwebtoken');

const authMiddleware = (req, res, next) => {
  console.log('=== AUTH MIDDLEWARE ===');
  console.log('Path:', req.path);
  console.log('Headers authorization:', req.header('Authorization'));
  
  const authHeader = req.header('Authorization');
  if (!authHeader) {
    console.log('ERROR: No Authorization header');
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = authHeader.replace('Bearer ', '');
  console.log('Token:', token ? 'Present' : 'Missing');
  
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    console.log('Decoded user:', decoded);
    
    req.user = decoded;
    next();
  } catch (error) {
    console.log('ERROR: Invalid token:', error.message);
    res.status(401).json({ error: 'Invalid token' });
  }
};

module.exports = authMiddleware;