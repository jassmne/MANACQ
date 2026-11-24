const express = require('express');
const { db } = require('../db');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/', authenticate, (req, res) => {
  const rows = db
    .prepare(
      `SELECT * FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 60`
    )
    .all(req.user.id);

  const unreadCount = rows.filter((n) => !n.is_read).length;
  return res.json({ notifications: rows, unread_count: unreadCount });
});

router.patch('/:id/read', authenticate, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(
    Number(req.params.id),
    req.user.id
  );
  return res.json({ ok: true });
});

router.post('/read-all', authenticate, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0`).run(req.user.id);
  return res.json({ ok: true });
});

module.exports = router;
