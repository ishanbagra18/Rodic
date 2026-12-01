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
