import { PoolClient } from 'pg';
import { now } from '../config/clock';

export interface AuditEntry {
  actorId: number | null;
  entity: string;
  entityId: string | number;
  action: string;
  oldValue?: unknown;
  newValue?: unknown;
  at?: Date;
}

export async function writeAudit(client: PoolClient, entry: AuditEntry): Promise<void> {
  const timestamp = entry.at ?? now();
  await client.query(
    `INSERT INTO audit_log (actor_id, entity, entity_id, action, old_value, new_value, at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.actorId,
      entry.entity,
      String(entry.entityId),
      entry.action,
      entry.oldValue !== undefined ? JSON.stringify(entry.oldValue) : null,
      entry.newValue !== undefined ? JSON.stringify(entry.newValue) : null,
      timestamp,
    ],
  );
}
