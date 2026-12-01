import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { AuthUser } from '../types/express';

export interface PackageRow {
  id: number;
  code: string;
  name: string;
  start_m: number;
  end_m: number;
  contractor_company_id: number;
  contractor_company_name?: string;
  created_at: Date;
}

export async function listPackagesForUser(user: AuthUser): Promise<PackageRow[]> {
  if (user.role === 'CONTRACTOR') {
    const res = await query<PackageRow>(
      `SELECT p.*, c.name AS contractor_company_name
       FROM packages p
       JOIN companies c ON c.id = p.contractor_company_id
       WHERE p.contractor_company_id = $1
       ORDER BY p.id ASC`,
      [user.companyId],
    );
    return res.rows;
  }

  if (user.role === 'ENGINEER') {
    const res = await query<PackageRow>(
      `SELECT p.*, c.name AS contractor_company_name
       FROM packages p
       JOIN companies c ON c.id = p.contractor_company_id
       JOIN package_engineers pe ON pe.package_id = p.id
       WHERE pe.user_id = $1
       ORDER BY p.id ASC`,
      [user.id],
    );
    return res.rows;
  }

  const res = await query<PackageRow>(
    `SELECT p.*, c.name AS contractor_company_name
     FROM packages p
     JOIN companies c ON c.id = p.contractor_company_id
     ORDER BY p.id ASC`,
  );
  return res.rows;
}

export async function findPackageById(id: number): Promise<PackageRow | null> {
  const res = await query<PackageRow>(
    `SELECT p.*, c.name AS contractor_company_name
     FROM packages p
     JOIN companies c ON c.id = p.contractor_company_id
     WHERE p.id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function isEngineerAssigned(packageId: number, userId: number): Promise<boolean> {
  const res = await query<{ exists: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM package_engineers WHERE package_id = $1 AND user_id = $2
     ) AS exists`,
    [packageId, userId],
  );
  return res.rows[0]?.exists ?? false;
}

export async function listPackageEngineers(
  packageId: number,
): Promise<{ id: number; name: string; email: string }[]> {
  const res = await query<{ id: number; name: string; email: string }>(
    `SELECT u.id, u.name, u.email
     FROM package_engineers pe
     JOIN users u ON u.id = pe.user_id
     WHERE pe.package_id = $1
     ORDER BY u.id ASC`,
    [packageId],
  );
  return res.rows;
}

export async function createPackage(
  client: PoolClient,
  data: {
    code: string;
    name: string;
    startM: number;
    endM: number;
    contractorCompanyId: number;
  },
): Promise<PackageRow> {
  const res = await client.query<PackageRow>(
    `INSERT INTO packages (code, name, start_m, end_m, contractor_company_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [data.code.toUpperCase(), data.name, data.startM, data.endM, data.contractorCompanyId],
  );
  return res.rows[0];
}

export async function updatePackage(
  client: PoolClient,
  id: number,
  data: {
    name?: string;
    startM?: number;
    endM?: number;
    contractorCompanyId?: number;
  },
): Promise<PackageRow | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (data.name !== undefined) {
    fields.push(`name = $${idx++}`);
    values.push(data.name);
  }
  if (data.startM !== undefined) {
    fields.push(`start_m = $${idx++}`);
    values.push(data.startM);
  }
  if (data.endM !== undefined) {
    fields.push(`end_m = $${idx++}`);
    values.push(data.endM);
  }
  if (data.contractorCompanyId !== undefined) {
    fields.push(`contractor_company_id = $${idx++}`);
    values.push(data.contractorCompanyId);
  }

  if (fields.length === 0) return findPackageById(id);

  values.push(id);
  const res = await client.query<PackageRow>(
    `UPDATE packages SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
    values,
  );
  return res.rows[0] ?? null;
}

export async function setPackageEngineers(
  client: PoolClient,
  packageId: number,
  engineerIds: number[],
): Promise<void> {
  await client.query('DELETE FROM package_engineers WHERE package_id = $1', [packageId]);
  for (const uid of engineerIds) {
    await client.query(
      'INSERT INTO package_engineers (package_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [packageId, uid],
    );
  }
}
