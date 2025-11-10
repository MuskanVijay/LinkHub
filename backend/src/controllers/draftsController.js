const { PrismaClient } = require('../../src/generated/prisma');
const prisma = new PrismaClient();

exports.saveDraft = async (req, res) => {
  const { userId, content, platforms } = req.body;
  try {
    const draft = await prisma.draft.create({
      data: { userId, content: JSON.stringify(content), platforms },
    });
    res.json(draft);
  } catch (error) {
    res.status(500).json({ error: 'Failed to save draft' });
  }
};

exports.getDrafts = async (req, res) => {
  const { userId } = req.params;
  const drafts = await prisma.draft.findMany({ where: { userId: parseInt(userId) } });
  res.json(drafts.map(d => ({ ...d, content: JSON.parse(d.content) })));
};