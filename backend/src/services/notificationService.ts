import { PoolClient } from 'pg';
import { query } from '../db/pool';

export async function createNotification(
  opts: {
    userId: number;
    rfiId: number | null;
    kind: string;
    title: string;
    body: string;
  },
  client?: PoolClient,
): Promise<void> {
  const sql = `INSERT INTO notifications (user_id, rfi_id, kind, title, body)
     VALUES ($1, $2, $3, $4, $5)`;
  const params = [opts.userId, opts.rfiId, opts.kind, opts.title, opts.body];
  if (client) {
    await client.query(sql, params);
  } else {
    await query(sql, params);
  }
}

export async function notifyPackageEngineers(
  packageId: number,
  opts: { rfiId: number; kind: string; title: string; body: string },
  client?: PoolClient,
): Promise<void> {
  const sql = `SELECT user_id FROM package_engineers WHERE package_id = $1`;
  const engRes = client
    ? await client.query<{ user_id: number }>(sql, [packageId])
    : await query<{ user_id: number }>(sql, [packageId]);
  for (const row of engRes.rows) {
    await createNotification({ userId: row.user_id, ...opts }, client);
  }
}
