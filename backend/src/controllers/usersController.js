const { PrismaClient } = require('../../src/generated/prisma');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authenticator } = require('otplib');
const prisma = new PrismaClient();

exports.getAllUsers = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        role: true,
        createdAt: true
      }
    });
    res.json(users);
  } catch (error) {
    console.error('Get all users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

exports.signup = async (req, res) => {
  const { email, password, role } = req.body;
  try {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return res.status(400).json({ error: 'Email already exists' });

    const hashedPassword = await bcrypt.hash(password, 10);
    const secret = authenticator.generateSecret();
    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        role: role || 'USER',
        twoFASecret: secret
      }
    });

    const otp = authenticator.generate(secret);
    console.log('SIGNUP OTP GENERATED:', otp); // ← THIS WILL SHOW IN CONSOLE

    res.json({ message: 'User created, verify 2FA', userId: user.id, otp });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

exports.login = async (req, res) => {
  const { email, password, otp } = req.body;
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (user.twoFASecret && !otp) {
      console.log('2FA REQUIRED FOR USER:', user.id);
      return res.json({ message: '2FA required', userId: user.id });
    }

    if (user.twoFASecret && !authenticator.check(otp, user.twoFASecret)) {
      return res.status(401).json({ error: 'Invalid 2FA code' });
    }

    const token = jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
    res.json({ token, role: user.role, userId: user.id });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
exports.verify2FA = async (req, res) => {
  const { userId, otp } = req.body;
  const user = await prisma.user.findUnique({ where: { id: parseInt(userId) } });
  if (!user || !authenticator.check(otp, user.twoFASecret)) {
    return res.status(401).json({ error: 'Invalid 2FA code' });
  }
  const token = jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
  res.json({ token, role: user.role, userId: user.id });
};

exports.getAllUsers = async (req, res) => {
  const users = await prisma.user.findMany({ select: { id: true, email: true, role: true } });
  res.json(users);
};
exports.getUserProfile = async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: parseInt(req.params.id) },
    select: { id: true, email: true, name: true, role: true }
  });
  res.json(user);
};

exports.updateProfile = async (req, res) => {
  const { name, email, password } = req.body;
  const data = { name, email };
  if (password) data.password = await bcrypt.hash(password, 10);

  const user = await prisma.user.update({
    where: { id: parseInt(req.params.id) },
    data
  });
  res.json({ message: 'Profile updated' });
};