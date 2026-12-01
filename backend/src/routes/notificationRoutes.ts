import { Router } from 'express';
import { query } from '../db/pool';
import { requireAuth } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const listRes = await query<{
      id: number;
      rfi_id: number | null;
      kind: string;
      title: string;
      body: string;
      read_at: string | null;
      created_at: string;
    }>(
      `SELECT id, rfi_id, kind, title, body, read_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 30`,
      [req.user!.id],
    );

    const unreadCount = listRes.rows.filter((n) => !n.read_at).length;
    res.json({ notifications: listRes.rows, unreadCount });
  } catch (err) {
    next(err);
  }
});

router.post('/mark-all-read', async (req, res, next) => {
  try {
    await query(
      `UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`,
      [req.user!.id],
    );
    res.json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

export default router;

