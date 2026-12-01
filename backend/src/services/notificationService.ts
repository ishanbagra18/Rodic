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
  const db = client ?? { query };
  await db.query(
    `INSERT INTO notifications (user_id, rfi_id, kind, title, body)
     VALUES ($1, $2, $3, $4, $5)`,
    [opts.userId, opts.rfiId, opts.kind, opts.title, opts.body],
  );
}

export async function notifyPackageEngineers(
  packageId: number,
  opts: { rfiId: number; kind: string; title: string; body: string },
  client?: PoolClient,
): Promise<void> {
  const db = client ?? { query };
  const engRes = await db.query<{ user_id: number }>(
    `SELECT user_id FROM package_engineers WHERE package_id = $1`,
    [packageId],
  );
  for (const row of engRes.rows) {
    await createNotification({ userId: row.user_id, ...opts }, client);
  }
}

