import { now } from '../config/clock';
import { query, withTransaction } from '../db/pool';
import {
  Interval,
  parseChainage,
  subtractIntervals,
  totalLength,
} from '../domain/chainage';
import { buildPlanVsActualSeries } from '../domain/planMath';
import { buildStripSegments } from '../domain/strip';
import { writeAudit } from '../repositories/auditRepo';
import * as layerRepo from '../repositories/layerRepo';
import { assertPackageAccess } from './accessService';
import { AuthUser } from '../types/express';
import { AppError } from '../utils/errors';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

function parseAsOnCutoff(asOn?: string): Date | null {
  if (!asOn) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOn)) {
    throw new AppError(400, 'VALIDATION_ERROR', `Invalid asOn date "${asOn}". Expected YYYY-MM-DD`);
  }
  const d = new Date(`${asOn}T23:59:59.999+05:30`);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(400, 'VALIDATION_ERROR', `Invalid asOn date "${asOn}"`);
  }
  return d;
}

export async function getPackageProgress(user: AuthUser, packageId: number, asOn?: string) {
  const pkg = await assertPackageAccess(user, packageId);
  const layers = await layerRepo.listLayers();
  const totalMetres = pkg.end_m - pkg.start_m;
  const cutoff = parseAsOnCutoff(asOn);

  const approvedRes = cutoff
    ? await query<{ layer_id: number; start_m: number; end_m: number }>(
        'SELECT layer_id, start_m, end_m FROM approved_stretches WHERE package_id = $1 AND approved_at <= $2',
        [packageId, cutoff],
      )
    : await query<{ layer_id: number; start_m: number; end_m: number }>(
        'SELECT layer_id, start_m, end_m FROM approved_stretches WHERE package_id = $1',
        [packageId],
      );

  const byLayer = new Map<number, Interval[]>();
  for (const row of approvedRes.rows) {
    const list = byLayer.get(row.layer_id) ?? [];
    list.push({ startM: row.start_m, endM: row.end_m });
    byLayer.set(row.layer_id, list);
  }

  const progress = layers.map((layer) => {
    const metresDone = totalLength(byLayer.get(layer.id) ?? []);
    const kmDone = Number((metresDone / 1000).toFixed(3));
    const percent = totalMetres > 0 ? Number(((metresDone / totalMetres) * 100).toFixed(1)) : 0;
    return {
      layerId: layer.id,
      layerName: layer.name,
      seq: layer.seq,
      metresDone,
      kmDone,
      kmDoneFormatted: kmDone.toFixed(3),
      totalKm: Number((totalMetres / 1000).toFixed(3)),
      percent,
    };
  });

  return { package: pkg, progress };
}

export async function getPackageStrip(user: AuthUser, packageId: number, asOn?: string) {
  const pkg = await assertPackageAccess(user, packageId);
  const layers = await layerRepo.listLayers();
  const cutoff = parseAsOnCutoff(asOn);

  const approvedRes = cutoff
    ? await query<{ layer_id: number; start_m: number; end_m: number }>(
        'SELECT layer_id, start_m, end_m FROM approved_stretches WHERE package_id = $1 AND approved_at <= $2',
        [packageId, cutoff],
      )
    : await query<{ layer_id: number; start_m: number; end_m: number }>(
        'SELECT layer_id, start_m, end_m FROM approved_stretches WHERE package_id = $1',
        [packageId],
      );

  const rfisRes = cutoff
    ? await query<{
        layer_id: number;
        start_m: number;
        end_m: number;
        status: string;
        revision: number;
        parent_rfi_id: number | null;
      }>(
        `SELECT layer_id, start_m, end_m,
                CASE
                  WHEN decided_at IS NOT NULL AND decided_at <= $2 THEN status::text
                  WHEN inspected_at IS NOT NULL AND inspected_at <= $2 THEN 'INSPECTED'
                  WHEN scheduled_at IS NOT NULL AND scheduled_at <= $2 THEN 'SCHEDULED'
                  WHEN submitted_at IS NOT NULL AND submitted_at <= $2 THEN 'SUBMITTED'
                  ELSE 'DRAFT'
                END AS status,
                revision, parent_rfi_id
         FROM rfis
         WHERE package_id = $1 AND created_at <= $2`,
        [packageId, cutoff],
      )
    : await query<{
        layer_id: number;
        start_m: number;
        end_m: number;
        status: string;
        revision: number;
        parent_rfi_id: number | null;
      }>(
        `SELECT layer_id, start_m, end_m, status, revision, parent_rfi_id
         FROM rfis
         WHERE package_id = $1`,
        [packageId],
      );

  const strip = layers.map((layer) => {
    const approved = approvedRes.rows
      .filter((r) => r.layer_id === layer.id)
      .map((r) => ({ startM: r.start_m, endM: r.end_m }));

    const layerRfis = rfisRes.rows.filter((r) => r.layer_id === layer.id);
    const underInspection = layerRfis
      .filter((r) => r.status === 'SUBMITTED' || r.status === 'SCHEDULED' || r.status === 'INSPECTED')
      .map((r) => ({ startM: r.start_m, endM: r.end_m }));

    const rejected = layerRfis
      .filter(
        (r) =>
          r.status === 'REJECTED' ||
          (r.status === 'DRAFT' && (r.revision > 0 || r.parent_rfi_id !== null)),
      )
      .map((r) => ({ startM: r.start_m, endM: r.end_m }));

    const segments = buildStripSegments(
      pkg.start_m,
      pkg.end_m,
      approved,
      underInspection,
      rejected,
    );

    return {
      layerId: layer.id,
      layerName: layer.name,
      seq: layer.seq,
      segments,
    };
  });

  return { package: pkg, strip };
}

export async function getPackageRfisInRange(
  user: AuthUser,
  packageId: number,
  filters: { layerId?: number; from?: string; to?: string },
) {
  await assertPackageAccess(user, packageId);

  const conditions: string[] = ['r.package_id = $1'];
  const params: unknown[] = [packageId];
  let idx = 2;

  if (filters.layerId !== undefined) {
    conditions.push(`r.layer_id = $${idx++}`);
    params.push(filters.layerId);
  }

  if (filters.from !== undefined && filters.to !== undefined) {
    const fromM = /^\d+$/.test(filters.from) ? Number(filters.from) : parseChainage(filters.from);
    const toM = /^\d+$/.test(filters.to) ? Number(filters.to) : parseChainage(filters.to);
    conditions.push(`int4range(r.start_m, r.end_m) && int4range($${idx++}, $${idx++})`);
    params.push(fromM, toM);
  }

  const res = await query(
    `SELECT r.*, l.name AS layer_name, cu.name AS contractor_name, eu.name AS engineer_name
     FROM rfis r
     JOIN layers l ON l.id = r.layer_id
     JOIN users cu ON cu.id = r.contractor_id
     LEFT JOIN users eu ON eu.id = r.engineer_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY r.start_m ASC, r.revision DESC`,
    params,
  );
  return res.rows;
}

export async function getPackageStuck(user: AuthUser, packageId: number) {
  await assertPackageAccess(user, packageId);
  const currentNow = now();
  const layers = await layerRepo.listLayers();

  const stuckCutoff = new Date(currentNow.getTime() - 30 * MS_PER_DAY);
  const layerStuck: {
    layerId: number;
    layerName: string;
    nextLayerName: string;
    startM: number;
    endM: number;
    approvedAt: Date;
    daysWaiting: number;
  }[] = [];

  for (let i = 0; i < layers.length - 1; i++) {
    const layer = layers[i];
    const nextLayer = layers[i + 1];

    const oldApprovals = await query<{
      start_m: number;
      end_m: number;
      approved_at: Date;
    }>(
      `SELECT start_m, end_m, approved_at
       FROM approved_stretches
       WHERE package_id = $1 AND layer_id = $2 AND approved_at < $3
       ORDER BY start_m ASC`,
      [packageId, layer.id, stuckCutoff],
    );

    if (oldApprovals.rows.length === 0) continue;

    const nextRfis = await query<{ start_m: number; end_m: number }>(
      `SELECT start_m, end_m
       FROM rfis
       WHERE package_id = $1 AND layer_id = $2 AND status <> 'DRAFT'`,
      [packageId, nextLayer.id],
    );

    const coveredByNext = nextRfis.rows.map((r) => ({ startM: r.start_m, endM: r.end_m }));
    for (const app of oldApprovals.rows) {
      const remaining = subtractIntervals(
        { startM: app.start_m, endM: app.end_m },
        coveredByNext,
      );
      const daysWaiting = Math.floor(
        (currentNow.getTime() - new Date(app.approved_at).getTime()) / MS_PER_DAY,
      );
      for (const piece of remaining) {
        layerStuck.push({
          layerId: layer.id,
          layerName: layer.name,
          nextLayerName: nextLayer.name,
          startM: piece.startM,
          endM: piece.endM,
          approvedAt: app.approved_at,
          daysWaiting,
        });
      }
    }
  }

  const overdueCutoff = new Date(currentNow.getTime() - 48 * MS_PER_HOUR);
  const overdueRes = await query<{
    id: number;
    rfi_no: string;
    revision: number;
    layer_name: string;
    start_m: number;
    end_m: number;
    status: string;
    engineer_name: string | null;
    submitted_at: Date;
  }>(
    `SELECT r.id, r.rfi_no, r.revision, l.name AS layer_name, r.start_m, r.end_m,
            r.status, eu.name AS engineer_name, r.submitted_at
     FROM rfis r
     JOIN layers l ON l.id = r.layer_id
     LEFT JOIN users eu ON eu.id = r.engineer_id
     WHERE r.package_id = $1
       AND r.status IN ('SUBMITTED', 'SCHEDULED')
       AND r.submitted_at < $2
     ORDER BY r.submitted_at ASC`,
    [packageId, overdueCutoff],
  );

  const inspectionOverdue = overdueRes.rows.map((r) => ({
    id: r.id,
    rfiNo: r.revision > 0 ? `${r.rfi_no}/R${r.revision}` : r.rfi_no,
    layerName: r.layer_name,
    startM: r.start_m,
    endM: r.end_m,
    status: r.status,
    engineerName: r.engineer_name ?? 'Unassigned',
    submittedAt: r.submitted_at,
    hoursWaiting: Math.floor(
      (currentNow.getTime() - new Date(r.submitted_at).getTime()) / MS_PER_HOUR,
    ),
  }));

  return { layerStuck, inspectionOverdue };
}

export async function uploadPlansCsv(user: AuthUser, packageId: number, csvText: string) {
  await assertPackageAccess(user, packageId);
  const layers = await layerRepo.listLayers();
  const layerMap = new Map(layers.map((l) => [l.name.toLowerCase(), l]));

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'CSV must include a header row (month,layer,planned_km) and at least one data row',
    );
  }

  const header = lines[0].toLowerCase().split(',').map((h) => h.trim());
  if (header[0] !== 'month' || header[1] !== 'layer' || header[2] !== 'planned_km') {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Invalid CSV header. Expected: month,layer,planned_km',
    );
  }

  const errors: { row: number; message: string }[] = [];
  const parsedRows: { month: string; layerId: number; layerName: string; plannedKm: number }[] =
    [];

  for (let i = 1; i < lines.length; i++) {
    const rowNum = i + 1;
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length !== 3) {
      errors.push({ row: rowNum, message: 'Expected 3 columns: month,layer,planned_km' });
      continue;
    }

    const [monthRaw, layerRaw, kmRaw] = cols;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthRaw)) {
      errors.push({ row: rowNum, message: `Invalid month "${monthRaw}" (expected YYYY-MM)` });
      continue;
    }

    const layer = layerMap.get(layerRaw.toLowerCase());
    if (!layer) {
      errors.push({ row: rowNum, message: `Unknown layer "${layerRaw}"` });
      continue;
    }

    const plannedKm = Number(kmRaw);
    if (!Number.isFinite(plannedKm) || plannedKm < 0) {
      errors.push({ row: rowNum, message: `Invalid planned_km "${kmRaw}"` });
      continue;
    }

    parsedRows.push({
      month: `${monthRaw}-01`,
      layerId: layer.id,
      layerName: layer.name,
      plannedKm,
    });
  }

  if (errors.length > 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'CSV validation failed', { errors });
  }

  return withTransaction(async (client) => {
    for (const row of parsedRows) {
      await client.query(
        `INSERT INTO monthly_plans (package_id, layer_id, month, planned_km)
         VALUES ($1, $2, $3::date, $4)
         ON CONFLICT (package_id, layer_id, month)
         DO UPDATE SET planned_km = EXCLUDED.planned_km`,
        [packageId, row.layerId, row.month, row.plannedKm],
      );
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'monthly_plan',
      entityId: packageId,
      action: 'UPLOAD_CSV',
      oldValue: null,
      newValue: { rowsCount: parsedRows.length },
      at: now(),
    });

    return { saved: parsedRows.length };
  });
}

export async function getPlanVsActual(user: AuthUser, packageId: number, asOn?: string) {
  const pkg = await assertPackageAccess(user, packageId);
  const layers = await layerRepo.listLayers();
  const cutoff = parseAsOnCutoff(asOn);
  const currentNow = cutoff ?? now();

  const plansRes = await query<{
    layer_id: number;
    month: Date | string;
    planned_km: string;
  }>(
    `SELECT layer_id, month, planned_km
     FROM monthly_plans
     WHERE package_id = $1
     ORDER BY month ASC`,
    [packageId],
  );

  const approvalsRes = cutoff
    ? await query<{
        layer_id: number;
        start_m: number;
        end_m: number;
        approved_at: Date;
      }>(
        `SELECT layer_id, start_m, end_m, approved_at
         FROM approved_stretches
         WHERE package_id = $1 AND approved_at <= $2
         ORDER BY approved_at ASC`,
        [packageId, cutoff],
      )
    : await query<{
        layer_id: number;
        start_m: number;
        end_m: number;
        approved_at: Date;
      }>(
        `SELECT layer_id, start_m, end_m, approved_at
         FROM approved_stretches
         WHERE package_id = $1
         ORDER BY approved_at ASC`,
        [packageId],
      );

  const result = layers.map((layer) => {
    const layerPlans = plansRes.rows
      .filter((p) => p.layer_id === layer.id)
      .map((p) => ({
        month:
          p.month instanceof Date
            ? p.month.toISOString().slice(0, 10)
            : String(p.month).slice(0, 10),
        plannedKm: Number(p.planned_km),
      }));

    const layerApprovals = approvalsRes.rows
      .filter((a) => a.layer_id === layer.id)
      .map((a) => ({
        startM: a.start_m,
        endM: a.end_m,
        approvedAt: new Date(a.approved_at),
      }));

    const computed = buildPlanVsActualSeries(layerPlans, layerApprovals, currentNow);
    return {
      layerId: layer.id,
      layerName: layer.name,
      seq: layer.seq,
      ...computed,
    };
  });

  return { package: pkg, layers: result };
}

