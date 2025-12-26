const { PrismaClient } = require('../../src/generated/prisma');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { authenticator } = require('otplib');
const { sendEmailOTP, sendPasswordResetEmail } = require('../utils/sendEmail');
const prisma = new PrismaClient();
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// TEST EMAIL - DELETE AFTER SUCCESS
exports.testEmail = async (req, res) => {
  const success = await sendEmailOTP('muskanvijay942@gmail.com', '123456');
  res.json({ success });
};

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

// Get current user
exports.getCurrentUser = async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { 
        id: true, 
        email: true, 
        name: true, 
        username: true,
        phone: true,
        bio: true,
        timezone: true,
        notifications: true,
        role: true 
      }
    });
    
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    
    res.json(user);
  } catch (error) {
    console.error('Get current user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

exports.uploadProfilePicture = async (req, res) => {
  try {
    console.log('🔄 Upload profile picture called');
    
    // Check if user is authenticated
    if (!req.user || !req.user.userId) {
      return res.status(401).json({ 
        success: false,
        error: 'Unauthorized. Please login again.' 
      });
    }
    
    const userId = req.user.userId;
    
    if (!req.files || Object.keys(req.files).length === 0) {
      console.log('❌ No files uploaded');
      return res.status(400).json({ 
        success: false,
        error: 'No file uploaded. Please select a file.' 
      });
    }
    
    if (!req.files.profilePicture) {
      console.log('❌ No profilePicture field');
      console.log('Available fields:', Object.keys(req.files));
      return res.status(400).json({ 
        success: false,
        error: 'Please use field name: profilePicture' 
      });
    }
    
    const profilePicture = req.files.profilePicture;

    console.log('📁 File details:', {
      name: profilePicture.name,
      size: profilePicture.size,
      mimetype: profilePicture.mimetype
    });

    // Validate file type
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    if (!allowedTypes.includes(profilePicture.mimetype)) {
      return res.status(400).json({ 
        success: false,
        error: 'Invalid file type. Only JPG, PNG, GIF, WEBP allowed.' 
      });
    }

    // Validate file size (5MB max)
    if (profilePicture.size > 5 * 1024 * 1024) {
      return res.status(400).json({ 
        success: false,
        error: 'File too large. Maximum 5MB allowed.' 
      });
    }
    const uploadDir = path.join(__dirname, '..', '..', 'uploads', 'profile-pictures');
    
    console.log('📁 Upload directory:', uploadDir);
    console.log('📁 Directory exists?', fs.existsSync(uploadDir));

    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
      console.log('✅ Created directory:', uploadDir);
    }

    // Generate unique filename
    const fileExtension = path.extname(profilePicture.name).toLowerCase();
    const fileName = `profile-${userId}-${Date.now()}${fileExtension}`;
    const filePath = path.join(uploadDir, fileName);

    console.log('💾 Saving to:', filePath);

    // Save file
    try {
      await profilePicture.mv(filePath);
      console.log('✅ File saved successfully');
      console.log('✅ File exists?', fs.existsSync(filePath));
    } catch (mvError) {
      console.error('❌ File save error:', mvError);
      return res.status(500).json({ 
        success: false,
        error: 'Failed to save file to server',
        details: mvError.message 
      });
    }

    // Generate URL - This should match your static serving path
    const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
    const imageUrl = `${baseUrl}/uploads/profile-pictures/${fileName}`;

    console.log('🌐 Image URL:', imageUrl);
    console.log('🔗 Test this URL manually:', imageUrl);

    try {
      const updatedUser = await prisma.user.update({
        where: { id: parseInt(userId) },
        data: { profilePic: imageUrl },
        select: { id: true, email: true, profilePic: true }
      });

      console.log('✅ Database updated for user:', userId);

      res.json({
        success: true,
        profilePictureUrl: imageUrl,
        message: 'Profile picture uploaded successfully',
        user: updatedUser
      });

    } catch (dbError) {
      console.error('❌ Database update error:', dbError);
      
      // Try to delete the uploaded file since DB update failed
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
          console.log('🗑️ Deleted file after DB error');
        }
      } catch (cleanupError) {
        console.error('Cleanup error:', cleanupError);
      }
      
      res.status(500).json({ 
        success: false,
        error: 'Failed to update profile in database',
        details: dbError.message 
      });
    }

  } catch (error) {
    console.error('❌ Unexpected error uploading profile picture:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to upload profile picture',
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

exports.deleteAccount = async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const tokenUserId = req.user.userId;
    
    if (tokenUserId !== userId) {
      return res.status(403).json({ 
        success: false,
        message: 'Unauthorized: You can only delete your own account' 
      });
    }
    
    // Use Prisma to delete the user
    const deletedUser = await prisma.user.delete({
      where: { id: userId }
    });
    
    console.log('✅ User account deleted successfully:', userId);
    
    res.status(200).json({
      success: true,
      message: 'Account deleted successfully'
    });
    
  } catch (error) {
    console.error('❌ Error deleting account:', error);
    
    // Handle specific Prisma errors
    if (error.code === 'P2025') {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }
    
    res.status(500).json({
      success: false,
      message: 'Failed to delete account',
      error: error.message
    });
  }
};

exports.removeProfilePicture = async (req, res) => {
  try {
    const userId = req.user.userId;

    console.log('🔄 Removing profile picture for user:', userId);

    // Get current user
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { profilePic: true }
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    console.log('📁 Current profilePic:', user.profilePic);

    // If user has a profile picture, delete the file
    if (user.profilePic) {
      // Extract filename from URL
      const fileName = user.profilePic.split('/').pop().split('?')[0]; // Remove query params
      
      // ✅ Use the same corrected path
      const filePath = path.join(__dirname, '..', 'uploads', 'profile-pictures', fileName);
      
      console.log('📁 File to delete:', filePath);
      console.log('📁 File exists?', fs.existsSync(filePath));
      
      // Delete the file from server
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        console.log('✅ File deleted from server');
      } else {
        console.log('⚠️ File not found on server, but continuing...');
      }
    }

    // Update user to remove profile picture URL
    await prisma.user.update({
      where: { id: userId },
      data: { profilePic: null }
    });

    console.log('✅ Profile picture removed from database');
    
    res.json({
      success: true,
      message: 'Profile picture removed successfully'
    });

  } catch (error) {
    console.error('❌ Error removing profile picture:', error);
    res.status(500).json({ 
      error: 'Failed to remove profile picture',
      details: error.message 
    });
  }
};
exports.updateProfile = async (req, res) => {
  try {
    const { name, username, phone, bio, timezone, notifications, instagram, facebook, twitter, linkedin } = req.body;
    
    const user = await prisma.user.update({
      where: { id: parseInt(req.params.id) },
      data: {
        name,
        username, 
        phone,
        bio,
        timezone,
        notifications,
        instagram,
        facebook, 
        twitter,
        linkedin
      }
    });
    
    res.json({ message: 'Profile updated successfully', user });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile: ' + error.message });
  }
};

// exports.signup = async (req, res) => {
//   const { email, password, role } = req.body;

//   // Strong Password: 8+ chars, A-Z, 0-9, !@#$%^&*
//   const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*])/;
//   if (!password || password.length < 8 || !passwordRegex.test(password)) {
//     return res.status(400).json({ 
//       error: 'Password must be 8+ chars with uppercase, number, and special char (!@#$%^&*)' 
//     });
//   }

//   try {
//     const existingUser = await prisma.user.findUnique({ where: { email } });
//     if (existingUser) return res.status(400).json({ error: 'Email already exists' });

//     const hashedPassword = await bcrypt.hash(password, 10);

//     // ONLY THESE EMAILS CAN BE ADMIN
//     const adminEmails = ['bcsbs2212215@szabist.pk', 'muskanvijay942@gmail.com'];
//     const userRole = adminEmails.includes(email) ? 'ADMIN' : 'USER';

//     const user = await prisma.user.create({
//       data: { 
//         email, 
//         password: hashedPassword, 
//         role: userRole 
//       }
//     });

//     // Generate OTP
//     const otp = Math.floor(100000 + Math.random() * 900000).toString();
//     const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

//     await prisma.otp.create({
//       data: { userId: user.id, otp, expiresAt }
//     });

//     await sendEmailOTP(email, otp);
//     console.log(`SIGNUP OTP → ${email}: ${otp} | Role: ${userRole}`);

//     res.json({ message: 'Check your email for OTP', userId: user.id });
//   } catch (error) {
//     console.error('Signup error:', error);
//     res.status(500).json({ error: 'Server error' });
//   }
// };


exports.signup = async (req, res) => {
  const { email, password, name } = req.body;

  // Basic validation
  if (!email || !password) {
    return res.status(400).json({ 
      error: 'Email and password are required' 
    });
  }

  // Password validation (simpler for now)
  if (!password || password.length < 6) {
    return res.status(400).json({ 
      error: 'Password must be at least 6 characters long' 
    });
  }

  try {
    // Check if user exists
    const existingUser = await prisma.user.findUnique({ 
      where: { email } 
    });
    
    if (existingUser) {
      return res.status(400).json({ 
        error: 'Email already exists' 
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Only specific emails can be ADMIN
    const adminEmails = ['bcsbs2212215@szabist.pk', 'muskanvijay942@gmail.com'];
    const userRole = adminEmails.includes(email) ? 'ADMIN' : 'USER';

    // Create user WITHOUT OTP
    const user = await prisma.user.create({
      data: { 
        email, 
        password: hashedPassword, 
        role: userRole,
        name: name || email.split('@')[0] // Use name or default to email username
      }
    });

    // Generate JWT token directly (no OTP verification)
    const token = jwt.sign(
      { 
        userId: user.id, 
        role: user.role,
        email: user.email 
      },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    console.log(`✅ SIGNUP SUCCESS → ${email} | Role: ${userRole}`);

    res.json({ 
      success: true,
      message: 'Registration successful!',
      token, 
      userId: user.id, 
      role: user.role,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });
    
  } catch (error) {
    console.error('❌ Signup error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Registration failed. Please try again.',
      details: error.message 
    });
  }
};

// exports.login = async (req, res) => {
//   const { email, password } = req.body;
//   try {
//     const user = await prisma.user.findUnique({ where: { email } });
//     if (!user || !(await bcrypt.compare(password, user.password))) {
//       return res.status(401).json({ error: 'Invalid email or password' });
//     }

//     const token = jwt.sign(
//       { userId: user.id, role: user.role },
//       process.env.JWT_SECRET,
//       { expiresIn: '24h' }
//     );

//     res.json({ 
//       token, 
//       userId: user.id, 
//       role: user.role,
//       message: 'Login successful'
//     });
//   } catch (error) {
//     console.error('Login error:', error);a
//     res.status(500).json({ error: 'Server error' });
//   }
// };

exports.login = async (req, res) => {
  const { email, password } = req.body;
  
  try {
    const user = await prisma.user.findUnique({ 
      where: { email } 
    });
    
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ 
        success: false,
        error: 'Invalid email or password' 
      });
    }

    const token = jwt.sign(
      { 
        userId: user.id, 
        role: user.role,
        email: user.email 
      },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({ 
      success: true,
      message: 'Login successful',
      token, 
      userId: user.id, 
      role: user.role,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profilePic: user.profilePic
      }
    });
    
  } catch (error) {
    console.error('❌ Login error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Login failed. Please try again.' 
    });
  }
};

exports.verifyOtp = async (req, res) => {
  const { userId, otp } = req.body;
  try {
    const record = await prisma.otp.findFirst({
      where: { userId: parseInt(userId), otp, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' }
    });

    if (!record) return res.status(400).json({ error: 'Invalid or expired OTP' });

    await prisma.otp.deleteMany({ where: { userId: parseInt(userId) } });

    const user = await prisma.user.findUnique({ where: { id: parseInt(userId) } });
    const token = jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });

    res.json({ token, userId: user.id, role: user.role });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

exports.getUserProfile = async (req, res) => {
  try {
    console.log('🔍 BACKEND: getUserProfile called with ID:', req.params.id);
    
    const userId = parseInt(req.params.id);
    
    if (isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { 
        id: true, 
        email: true, 
        name: true,
        username: true,
        phone: true,
        bio: true,
        timezone: true,
        notifications: true,
        instagram: true,
        facebook: true,
        twitter: true,
        linkedin: true,
        profilePic: true,
        role: true
      }
    });

    console.log('🔍 BACKEND: Found user:', user);

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('🔍 BACKEND: getUserProfile error:', error);
    res.status(500).json({ error: 'Server error: ' + error.message });
  }
};

// ========== PASSWORD RESET FUNCTIONS ==========

// Forgot Password - Generate reset token
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    // Find user by email
    const user = await prisma.user.findUnique({
      where: { email }
    });
    
    // For security, don't reveal if email exists or not
    if (!user) {
      return res.json({ 
        message: 'If an account with that email exists, password reset instructions have been sent.' 
      });
    }

    // Generate secure reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetTokenExpiry = new Date(Date.now() + 3600000); // 1 hour from now

    // Save reset token to user in database
    await prisma.user.update({
      where: { id: user.id },
      data: { 
        resetPasswordToken: resetToken,
        resetPasswordExpires: resetTokenExpiry
      }
    });

    // CREATE RESET LINK
    const resetLink = `http://localhost:3000/reset-password?token=${resetToken}`;

    // Send password reset email
    const emailSent = await sendPasswordResetEmail(email, resetLink, user.name || 'there');

    if (emailSent) {
      console.log(`✅ Password reset email sent to: ${email}`);
      console.log(`🔐 Reset token: ${resetToken}`); // Keep for testing
      
      res.json({
        message: 'If an account with that email exists, password reset instructions have been sent.'
      });
    } else {
      throw new Error('Failed to send password reset email');
    }

  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Server error processing password reset' });
  }
};

// Validate reset token (GET request)
exports.validateResetToken = async (req, res) => {
  const { token } = req.query;
  
  if (!token) {
    return res.status(400).json({ error: 'Token is required' });
  }
  
  try {
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: {
          gt: new Date()
        }
      },
      select: {
        id: true,
        email: true,
        name: true
      }
    });
    
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired token' });
    }
    
    res.json({ 
      success: true, 
      message: 'Token is valid',
      email: user.email,
      name: user.name
    });
    
  } catch (error) {
    console.error('Reset token validation error:', error);
    res.status(500).json({ error: 'Server error during token validation' });
  }
};

// Update password with token (POST request)
exports.updatePasswordWithToken = async (req, res) => {
  const { token, newPassword } = req.body;
  
  if (!token || !newPassword) {
    return res.status(400).json({ error: 'Token and new password are required' });
  }
  
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters long' });
  }
  
  try {
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: {
          gt: new Date()
        }
      }
    });
    
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired token' });
    }
    
    const hashedPassword = await bcrypt.hash(newPassword, 12);
    
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpires: null
      }
    });
    
    res.json({ success: true, message: 'Password updated successfully' });
    
  } catch (error) {
    console.error('Password update error:', error);
    res.status(500).json({ error: 'Server error during password update' });
  }
};

// Original reset password function (keep for compatibility)
exports.resetPassword = async (req, res) => {
  try {
    const { token, newPassword, confirmPassword } = req.body;

    if (!token || !newPassword || !confirmPassword) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Find user by valid reset token
    const user = await prisma.user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: {
          gt: new Date()
        }
      }
    });

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update user's password and clear reset token
    await prisma.user.update({
      where: { id: user.id },
      data: { 
        password: hashedPassword,
        resetPasswordToken: null,
        resetPasswordExpires: null
      }
    });

    console.log(`✅ Password reset successfully for user: ${user.email}`);

    res.json({ 
      success: true,
      message: 'Password has been reset successfully. You can now login with your new password.' 
    });

  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Server error resetting password' });
  }
};

// Test password reset email
exports.testPasswordResetEmail = async (req, res) => {
  try {
    console.log('🧪 Testing password reset email configuration...');
    
    const testEmail = 'muskanvijay942@gmail.com';
    const testLink = 'http://localhost:3000/reset-password?token=test123';
    
    console.log('📧 Sending test password reset email to:', testEmail);
    
    const emailSent = await sendPasswordResetEmail(testEmail, testLink, 'Test User');
    
    if (emailSent) {
      console.log('✅ Test password reset email sent successfully!');
      res.json({ success: true, message: 'Test password reset email sent successfully' });
    } else {
      console.log('❌ Test password reset email failed to send');
      res.json({ success: false, message: 'Test password reset email failed to send' });
    }
  } catch (error) {
    console.error('❌ Test password reset email error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};  