import { PoolClient } from 'pg';
import { pool, query } from '../db/pool';
import { RfiStatus } from '../domain/rfiStateMachine';
import { AuthUser } from '../types/express';

export interface RfiRow {
  id: number;
  rfi_no: string;
  revision: number;
  package_id: number;
  package_code?: string;
  layer_id: number;
  layer_name?: string;
  layer_seq?: number;
  start_m: number;
  end_m: number;
  status: RfiStatus;
  parent_rfi_id: number | null;
  contractor_id: number;
  contractor_name?: string;
  engineer_id: number | null;
  engineer_name?: string | null;
  description: string;
  rejection_reason: string | null;
  inspection_notes: string | null;
  submitted_at: Date | null;
  scheduled_for: Date | null;
  scheduled_at: Date | null;
  inspected_at: Date | null;
  decided_at: Date | null;
  decided_by: number | null;
  decided_by_name?: string | null;
  version: number;
  created_at: Date;
  updated_at: Date;
}

export interface ApprovedStretchRow {
  id: number;
  rfi_id: number;
  package_id: number;
  layer_id: number;
  start_m: number;
  end_m: number;
  approved_at: Date;
  approved_by: number;
}

const RFI_SELECT = `
  SELECT r.*,
         p.code AS package_code,
         l.name AS layer_name,
         l.seq AS layer_seq,
         cu.name AS contractor_name,
         eu.name AS engineer_name,
         du.name AS decided_by_name
  FROM rfis r
  JOIN packages p ON p.id = r.package_id
  JOIN layers l ON l.id = r.layer_id
  JOIN users cu ON cu.id = r.contractor_id
  LEFT JOIN users eu ON eu.id = r.engineer_id
  LEFT JOIN users du ON du.id = r.decided_by
`;

export async function findRfiById(id: number, client?: PoolClient): Promise<RfiRow | null> {
  const db = client ?? pool;
  const res = await db.query<RfiRow>(`${RFI_SELECT} WHERE r.id = $1`, [id]);
  return res.rows[0] ?? null;
}

export async function listRfis(
  user: AuthUser,
  filters: {
    packageId?: number;
    layerId?: number;
    status?: RfiStatus;
    mine?: boolean;
    latestOnly?: boolean;
  },
): Promise<RfiRow[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (user.role === 'CONTRACTOR') {
    conditions.push(`p.contractor_company_id = $${idx++}`);
    params.push(user.companyId);
  } else if (user.role === 'ENGINEER') {
    conditions.push(
      `EXISTS (SELECT 1 FROM package_engineers pe WHERE pe.package_id = r.package_id AND pe.user_id = $${idx++})`,
    );
    params.push(user.id);
  }

  if (filters.packageId !== undefined) {
    conditions.push(`r.package_id = $${idx++}`);
    params.push(filters.packageId);
  }
  if (filters.layerId !== undefined) {
    conditions.push(`r.layer_id = $${idx++}`);
    params.push(filters.layerId);
  }
  if (filters.status !== undefined) {
    conditions.push(`r.status = $${idx++}::rfi_status`);
    params.push(filters.status);
  }
  if (filters.mine) {
    conditions.push(`(r.contractor_id = $${idx} OR r.engineer_id = $${idx})`);
    params.push(user.id);
    idx++;
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const latestOnly = filters.latestOnly !== false;

  if (latestOnly) {
    const sql = `
      SELECT * FROM (
        SELECT DISTINCT ON (r.rfi_no)
               r.*,
               p.code AS package_code,
               l.name AS layer_name,
               l.seq AS layer_seq,
               cu.name AS contractor_name,
               eu.name AS engineer_name,
               du.name AS decided_by_name
        FROM rfis r
        JOIN packages p ON p.id = r.package_id
        JOIN layers l ON l.id = r.layer_id
        JOIN users cu ON cu.id = r.contractor_id
        LEFT JOIN users eu ON eu.id = r.engineer_id
        LEFT JOIN users du ON du.id = r.decided_by
        ORDER BY r.rfi_no, r.revision DESC
      ) latest
      ${whereClause.replace(/\br\./g, 'latest.').replace(/\bp\./g, 'pkg_sub.')}
    `;
    // Simpler and cleaner: filter before or use CTE so aliases stay consistent
    void sql;
    const cteSql = `
      WITH latest_rfis AS (
        SELECT DISTINCT ON (r.rfi_no)
               r.*,
               p.code AS package_code,
               p.contractor_company_id AS pkg_company_id,
               l.name AS layer_name,
               l.seq AS layer_seq,
               cu.name AS contractor_name,
               eu.name AS engineer_name,
               du.name AS decided_by_name
        FROM rfis r
        JOIN packages p ON p.id = r.package_id
        JOIN layers l ON l.id = r.layer_id
        JOIN users cu ON cu.id = r.contractor_id
        LEFT JOIN users eu ON eu.id = r.engineer_id
        LEFT JOIN users du ON du.id = r.decided_by
        ORDER BY r.rfi_no, r.revision DESC
      )
      SELECT * FROM latest_rfis r
      ${whereClause.replace('p.contractor_company_id', 'r.pkg_company_id')}
      ORDER BY COALESCE(r.submitted_at, r.created_at) ASC, r.id DESC
    `;
    const res = await query<RfiRow>(cteSql, params);
    return res.rows;
  }

  const res = await query<RfiRow>(
    `${RFI_SELECT} ${whereClause} ORDER BY COALESCE(r.submitted_at, r.created_at) ASC, r.id DESC`,
    params,
  );
  return res.rows;
}

export async function listRevisions(rfiNo: string): Promise<RfiRow[]> {
  const res = await query<RfiRow>(
    `${RFI_SELECT} WHERE r.rfi_no = $1 ORDER BY r.revision ASC`,
    [rfiNo],
  );
  return res.rows;
}

export async function listRfiAudit(rfiIds: number[]) {
  if (rfiIds.length === 0) return [];
  const res = await query<{
    id: string;
    actor_id: number | null;
    actor_name: string | null;
    actor_role: string | null;
    entity: string;
    entity_id: string;
    action: string;
    old_value: unknown;
    new_value: unknown;
    at: Date;
  }>(
    `SELECT a.*, u.name AS actor_name, u.role AS actor_role
     FROM audit_log a
     LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.entity = 'rfi' AND a.entity_id = ANY($1::text[])
     ORDER BY a.at ASC, a.id ASC`,
    [rfiIds.map(String)],
  );
  return res.rows;
}

export async function nextRfiSequence(
  client: PoolClient,
  packageId: number,
  layerId: number,
): Promise<number> {
  const res = await client.query<{ last_no: number }>(
    `INSERT INTO rfi_sequences (package_id, layer_id, last_no)
     VALUES ($1, $2, 1)
     ON CONFLICT (package_id, layer_id)
     DO UPDATE SET last_no = rfi_sequences.last_no + 1
     RETURNING last_no`,
    [packageId, layerId],
  );
  return res.rows[0].last_no;
}

export async function getApprovedStretches(
  packageId: number,
  layerId: number,
  client?: PoolClient,
): Promise<ApprovedStretchRow[]> {
  const db = client ?? pool;
  const res = await db.query<ApprovedStretchRow>(
    `SELECT * FROM approved_stretches
     WHERE package_id = $1 AND layer_id = $2
     ORDER BY start_m ASC`,
    [packageId, layerId],
  );
  return res.rows;
}

export async function findConflictingOpenRfis(
  client: PoolClient,
  packageId: number,
  layerId: number,
  startM: number,
  endM: number,
  excludeId?: number,
): Promise<RfiRow[]> {
  const res = await client.query<RfiRow>(
    `SELECT * FROM rfis
     WHERE package_id = $1
       AND layer_id = $2
       AND status IN ('SUBMITTED', 'SCHEDULED', 'INSPECTED')
       AND int4range(start_m, end_m) && int4range($3, $4)
       AND ($5::int IS NULL OR id <> $5)`,
    [packageId, layerId, startM, endM, excludeId ?? null],
  );
  return res.rows;
}

export async function findConflictingApprovals(
  client: PoolClient,
  packageId: number,
  layerId: number,
  startM: number,
  endM: number,
): Promise<(ApprovedStretchRow & { rfi_no: string })[]> {
  const res = await client.query<ApprovedStretchRow & { rfi_no: string }>(
    `SELECT a.*, r.rfi_no
     FROM approved_stretches a
     JOIN rfis r ON r.id = a.rfi_id
     WHERE a.package_id = $1
       AND a.layer_id = $2
       AND int4range(a.start_m, a.end_m) && int4range($3, $4)`,
    [packageId, layerId, startM, endM],
  );
  return res.rows;
}

export async function getMaxRevision(client: PoolClient, rfiNo: string): Promise<number> {
  const res = await client.query<{ max_rev: number }>(
    'SELECT COALESCE(MAX(revision), 0) AS max_rev FROM rfis WHERE rfi_no = $1',
    [rfiNo],
  );
  return res.rows[0].max_rev;
}
