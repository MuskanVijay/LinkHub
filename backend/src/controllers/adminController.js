// controllers/adminController.js
const { PrismaClient } = require('../../src/generated/prisma');
const prisma = new PrismaClient();

// Admin dashboard stats - FIXED: using drafts instead of posts
exports.getDashboardStats = async (req, res) => {
  try {
    const totalUsers = await prisma.user.count();
    const totalDrafts = await prisma.draft.count(); // ✅ FIXED: drafts instead of posts
    const pendingApprovals = await prisma.draft.count({ // ✅ FIXED
      where: { status: 'PENDING' }
    });

    res.json({
      totalUsers,
      totalDrafts, // ✅ FIXED
      pendingApprovals,
      recentActivity: []
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get all users for admin - THIS IS CORRECT
exports.getAllUsers = async (req, res) => {
  try {
    const users = await prisma.user.findMany({
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        createdAt: true,
        profilePic: true
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(users);
  } catch ( error) {
    console.error('Get all users error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Get all drafts for admin - FIXED: using drafts
exports.getAllPosts = async (req, res) => {
  try {
    const drafts = await prisma.draft.findMany({ // ✅ FIXED: drafts instead of posts
      include: { user: true },
      orderBy: { createdAt: 'desc' }
    });
    res.json(drafts);
  } catch (error) {
    console.error('Get all drafts error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Approve draft - FIXED
exports.approvePost = async (req, res) => {
  try {
    const { id } = req.params;
    const draft = await prisma.draft.update({ // ✅ FIXED
      where: { id: parseInt(id) },
      data: { status: 'APPROVED' }
    });
    res.json({ message: 'Draft approved', draft });
  } catch (error) {
    console.error('Approve draft error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

// Reject draft - FIXED
exports.rejectPost = async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    const draft = await prisma.draft.update({ // ✅ FIXED
      where: { id: parseInt(id) },
      data: { 
        status: 'REJECTED',
        rejectionReason: reason 
      }
    });
    res.json({ message: 'Draft rejected', draft });
  } catch (error) {
    console.error('Reject draft error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};

exports.blockUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { action } = req.body;
    
    res.json({ 
      message: `User ${action} feature coming soon`,
      success: true
    });
  } catch (error) {
    console.error('Block user error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};
// Update user
exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, role } = req.body;

    const updatedUser = await prisma.user.update({
      where: { id: parseInt(id) },
      data: { 
        name: name || null, // Allow empty name
        role: role || 'USER'
      }
    });

    res.json({ 
      success: true,
      message: 'User updated successfully', 
      user: updatedUser 
    });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to update user' 
    });
  }
};

// Delete user
exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    // Check if user exists
    const user = await prisma.user.findUnique({
      where: { id: parseInt(id) }
    });

    if (!user) {
      return res.status(404).json({ 
        success: false,
        error: 'User not found' 
      });
    }

    // Prevent deleting admins
    if (user.role === 'ADMIN') {
      return res.status(400).json({ 
        success: false,
        error: 'Cannot delete admin users' 
      });
    }

    await prisma.user.delete({
      where: { id: parseInt(id) }
    });

    res.json({ 
      success: true,
      message: 'User deleted successfully' 
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ 
      success: false,
      error: 'Failed to delete user' 
    });
  }
};
exports.updateUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    // You need to add a 'status' field to your User model first
    const user = await prisma.user.update({
      where: { id: parseInt(id) },
      data: { status }
    });

    res.json({ message: 'User status updated', user });
  } catch (error) {
    console.error('Update status error:', error);
    res.status(500).json({ error: 'Server error' });
  }
};