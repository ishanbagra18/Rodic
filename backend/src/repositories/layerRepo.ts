import { PoolClient } from 'pg';
import { pool } from '../db/pool';

export interface LayerRow {
  id: number;
  name: string;
  seq: number;
}

export async function listLayers(client?: PoolClient): Promise<LayerRow[]> {
  const db = client ?? pool;
  const res = await db.query<LayerRow>('SELECT id, name, seq FROM layers ORDER BY seq ASC');
  return res.rows;
}

export async function findLayerById(id: number, client?: PoolClient): Promise<LayerRow | null> {
  const db = client ?? pool;
  const res = await db.query<LayerRow>('SELECT id, name, seq FROM layers WHERE id = $1', [id]);
  return res.rows[0] ?? null;
}

export async function findPreviousLayer(seq: number, client?: PoolClient): Promise<LayerRow | null> {
  const db = client ?? pool;
  const res = await db.query<LayerRow>(
    'SELECT id, name, seq FROM layers WHERE seq < $1 ORDER BY seq DESC LIMIT 1',
    [seq],
  );
  return res.rows[0] ?? null;
}

export async function findNextLayer(seq: number, client?: PoolClient): Promise<LayerRow | null> {
  const db = client ?? pool;
  const res = await db.query<LayerRow>(
    'SELECT id, name, seq FROM layers WHERE seq > $1 ORDER BY seq ASC LIMIT 1',
    [seq],
  );
  return res.rows[0] ?? null;
}

export async function updateLayerOrderAndNames(
  client: PoolClient,
  updates: { id: number; name?: string; seq: number }[],
): Promise<LayerRow[]> {
  // Temporarily shift seq to negative to avoid UNIQUE(seq) collisions during swap
  for (let i = 0; i < updates.length; i++) {
    await client.query('UPDATE layers SET seq = $1 WHERE id = $2', [-(i + 1), updates[i].id]);
  }
  for (const item of updates) {
    if (item.name !== undefined) {
      await client.query('UPDATE layers SET seq = $1, name = $2 WHERE id = $3', [
        item.seq,
        item.name,
        item.id,
      ]);
    } else {
      await client.query('UPDATE layers SET seq = $1 WHERE id = $2', [item.seq, item.id]);
    }
  }
  return listLayers(client);
}

export interface CuringTimeRow {
  layerId: number;
  layerName: string;
  seq: number;
  hours: number;
}

export async function getCuringHoursForLayer(
  layerId: number,
  client?: PoolClient,
): Promise<number> {
  const db = client ?? pool;
  const res = await db.query<{ hours: number }>(
    'SELECT hours FROM curing_times WHERE layer_id = $1',
    [layerId],
  );
  return res.rows[0]?.hours ?? 0;
}

export async function listCuringTimes(client?: PoolClient): Promise<CuringTimeRow[]> {
  const db = client ?? pool;
  const res = await db.query<CuringTimeRow>(
    `SELECT l.id AS "layerId", l.name AS "layerName", l.seq, COALESCE(c.hours, 0) AS hours
     FROM layers l
     LEFT JOIN curing_times c ON c.layer_id = l.id
     ORDER BY l.seq ASC`,
  );
  return res.rows;
}

export async function upsertCuringTimes(
  client: PoolClient,
  items: { layerId: number; hours: number }[],
): Promise<CuringTimeRow[]> {
  for (const item of items) {
    await client.query(
      `INSERT INTO curing_times (layer_id, hours)
       VALUES ($1, $2)
       ON CONFLICT (layer_id) DO UPDATE SET hours = EXCLUDED.hours`,
      [item.layerId, item.hours],
    );
  }
  return listCuringTimes(client);
}
