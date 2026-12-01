import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { UserRole } from '../domain/rfiStateMachine';

export interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  company_id: number | null;
  company_name?: string | null;
  active: boolean;
  created_at: Date;
}

export type SafeUser = Omit<UserRow, 'password_hash'>;

export async function findByEmail(email: string): Promise<UserRow | null> {
  const res = await query<UserRow>(
    `SELECT u.*, c.name AS company_name
     FROM users u
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE LOWER(u.email) = LOWER($1)`,
    [email],
  );
  return res.rows[0] ?? null;
}

export async function findById(id: number): Promise<SafeUser | null> {
  const res = await query<SafeUser>(
    `SELECT u.id, u.name, u.email, u.role, u.company_id, c.name AS company_name, u.active, u.created_at
     FROM users u
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = $1`,
    [id],
  );
  return res.rows[0] ?? null;
}

export async function listUsers(): Promise<SafeUser[]> {
  const res = await query<SafeUser>(
    `SELECT u.id, u.name, u.email, u.role, u.company_id, c.name AS company_name, u.active, u.created_at
     FROM users u
     LEFT JOIN companies c ON c.id = u.company_id
     ORDER BY u.id ASC`,
  );
  return res.rows;
}

export async function listCompanies(): Promise<{ id: number; name: string }[]> {
  const res = await query<{ id: number; name: string }>(
    'SELECT id, name FROM companies ORDER BY id ASC',
  );
  return res.rows;
}

export async function createUser(
  client: PoolClient,
  data: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
    companyId: number | null;
  },
): Promise<SafeUser> {
  const res = await client.query<SafeUser>(
    `INSERT INTO users (name, email, password_hash, role, company_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, email, role, company_id, active, created_at`,
    [data.name, data.email.toLowerCase(), data.passwordHash, data.role, data.companyId],
  );
  return res.rows[0];
}

export async function updateUser(
  client: PoolClient,
  id: number,
  data: {
    name?: string;
    role?: UserRole;
    companyId?: number | null;
    active?: boolean;
  },
): Promise<SafeUser | null> {
  const fields: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (data.name !== undefined) {
    fields.push(`name = $${idx++}`);
    values.push(data.name);
  }
  if (data.role !== undefined) {
    fields.push(`role = $${idx++}`);
    values.push(data.role);
  }
  if (data.companyId !== undefined) {
    fields.push(`company_id = $${idx++}`);
    values.push(data.companyId);
  }
  if (data.active !== undefined) {
    fields.push(`active = $${idx++}`);
    values.push(data.active);
  }

  if (fields.length === 0) {
    return findById(id);
  }

  values.push(id);
  const res = await client.query<SafeUser>(
    `UPDATE users SET ${fields.join(', ')}
     WHERE id = $${idx}
     RETURNING id, name, email, role, company_id, active, created_at`,
    values,
  );
  return res.rows[0] ?? null;
}
