const express = require('express');
const { db, asyncHandler } = require('../db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, asyncHandler(async (req, res) => {
  const rows = await db.all(
    `SELECT * FROM notifications
     WHERE user_id = ?
     ORDER BY created_at DESC LIMIT 60`,
    req.user.id
  );

  const unreadCount = rows.filter((n) => !n.is_read).length;
  return res.json({ notifications: rows, unread_count: unreadCount });
}));

router.patch('/:id/read', authenticate, asyncHandler(async (req, res) => {
  await db.run(
    `UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`,
    Number(req.params.id),
    req.user.id
  );
  return res.json({ ok: true });
}));

router.post('/read-all', authenticate, asyncHandler(async (req, res) => {
  await db.run(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0`, req.user.id);
  return res.json({ ok: true });
}));

module.exports = router;
