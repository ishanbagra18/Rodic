import { Router } from 'express';
import { formatIST } from '../config/clock';
import { query } from '../db/pool';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();
router.use(requireAuth, requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const conditions: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (req.query.userId) {
      conditions.push(`a.actor_id = $${idx++}`);
      params.push(Number(req.query.userId));
    }
    if (req.query.entity) {
      conditions.push(`a.entity = $${idx++}`);
      params.push(String(req.query.entity));
    }
    if (req.query.rfiNo) {
      conditions.push(
        `a.entity = 'rfi' AND EXISTS (SELECT 1 FROM rfis r WHERE r.id = a.entity_id AND r.rfi_no ILIKE $${idx++})`,
      );
      params.push(`%${String(req.query.rfiNo).trim()}%`);
    }
    if (req.query.from) {
      conditions.push(`a.at >= $${idx++}`);
      params.push(new Date(`${String(req.query.from)}T00:00:00+05:30`));
    }
    if (req.query.to) {
      conditions.push(`a.at <= $${idx++}`);
      params.push(new Date(`${String(req.query.to)}T23:59:59.999+05:30`));
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rowsRes = await query<{
      id: string;
      actor_id: number | null;
      actor_name: string | null;
      actor_role: string | null;
      entity: string;
      entity_id: number;
      action: string;
      old_value: Record<string, unknown> | null;
      new_value: Record<string, unknown> | null;
      at: string;
    }>(
      `SELECT a.id, a.actor_id, u.name AS actor_name, u.role::text AS actor_role,
              a.entity, a.entity_id, a.action, a.old_value, a.new_value, a.at
       FROM audit_log a
       LEFT JOIN users u ON u.id = a.actor_id
       ${where}
       ORDER BY a.at DESC
       LIMIT 200`,
      params,
    );

    if (req.query.format === 'csv') {
      const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['ID', 'Timestamp (IST)', 'Actor', 'Role', 'Entity', 'Entity ID', 'Action', 'Old Value', 'New Value'];
      const lines = [header.join(',')];
      for (const r of rowsRes.rows) {
        lines.push(
          [
            r.id,
            formatIST(r.at),
            r.actor_name ?? 'System',
            r.actor_role ?? '',
            r.entity,
            r.entity_id,
            r.action,
            r.old_value ? JSON.stringify(r.old_value) : '',
            r.new_value ? JSON.stringify(r.new_value) : '',
          ]
            .map(escape)
            .join(','),
        );
      }
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="audit-log.csv"');
      res.send(lines.join('\n'));
      return;
    }

    res.json({ entries: rowsRes.rows });
  } catch (err) {
    next(err);
  }
});

export default router;

