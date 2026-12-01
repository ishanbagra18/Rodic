import { PoolClient } from 'pg';
import { formatIST, formatTimeIST, now } from '../config/clock';
import { withTransaction } from '../db/pool';
import {
  formatInterval,
  mergeIntervals,
  subtractIntervals,
  validateRange,
} from '../domain/chainage';
import { findUncuredStretches } from '../domain/curing';
import { RfiAction, validateTransition } from '../domain/rfiStateMachine';
import { writeAudit } from '../repositories/auditRepo';
import * as layerRepo from '../repositories/layerRepo';
import * as rfiRepo from '../repositories/rfiRepo';
import { assertPackageAccess } from './accessService';
import { createNotification, notifyPackageEngineers } from './notificationService';
import { AuthUser } from '../types/express';
import { AppError } from '../utils/errors';
import { emitRfiChanged } from '../utils/eventBus';

function layerShortCode(name: string): string {
  const upper = name.trim().toUpperCase();
  const known: Record<string, string> = {
    EMBANKMENT: 'EMB',
    SUBGRADE: 'SUB',
    GSB: 'GSB',
    WMM: 'WMM',
    DBM: 'DBM',
    BC: 'BC',
  };
  if (known[upper]) return known[upper];
  return upper.replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'LYR';
}

async function throwConcurrentModification(client: PoolClient, rfiId: number): Promise<never> {
  const current = await rfiRepo.findRfiById(rfiId, client);
  if (!current) {
    throw new AppError(404, 'NOT_FOUND', 'RFI not found');
  }

  let message = `This RFI was modified concurrently (current status: ${current.status}). Please refresh.`;
  if (current.status === 'APPROVED' && current.decided_by_name && current.decided_at) {
    message = `This RFI was already approved by ${current.decided_by_name} at ${formatTimeIST(current.decided_at)}. Please refresh.`;
  } else if (current.status === 'REJECTED' && current.decided_by_name && current.decided_at) {
    message = `This RFI was already rejected by ${current.decided_by_name} at ${formatTimeIST(current.decided_at)}. Please refresh.`;
  } else if (current.status === 'PARTLY_APPROVED' && current.decided_by_name && current.decided_at) {
    message = `This RFI was already partly approved by ${current.decided_by_name} at ${formatTimeIST(current.decided_at)}. Please refresh.`;
  }

  throw new AppError(409, 'CONCURRENT_MODIFICATION', message, {
    currentStatus: current.status,
    currentVersion: current.version,
  });
}

function assertTransition(
  rfi: rfiRepo.RfiRow,
  action: RfiAction,
  user: AuthUser,
): void {
  const check = validateTransition(rfi.status, action, user.role);
  if (!check.ok) {
    const statusCode = check.code === 'FORBIDDEN_ROLE' ? 403 : 400;
    throw new AppError(statusCode, check.code, check.message);
  }
}

export async function createDraft(
  user: AuthUser,
  input: {
    packageId: number;
    layerId: number;
    startM: number;
    endM: number;
    description: string;
  },
) {
  if (user.role !== 'CONTRACTOR') {
    throw new AppError(403, 'FORBIDDEN_ROLE', 'Only contractors can create RFIs');
  }
  const pkg = await assertPackageAccess(user, input.packageId);

  const rangeCheck = validateRange(input.startM, input.endM, pkg.start_m, pkg.end_m);
  if (!rangeCheck.valid) {
    throw new AppError(400, 'INVALID_CHAINAGE', rangeCheck.message);
  }

  const layer = await layerRepo.findLayerById(input.layerId);
  if (!layer) {
    throw new AppError(404, 'NOT_FOUND', 'Layer not found');
  }

  return withTransaction(async (client) => {
    const seqNo = await rfiRepo.nextRfiSequence(client, pkg.id, layer.id);
    const rfiNo = `${pkg.code}/${layerShortCode(layer.name)}/${String(seqNo).padStart(4, '0')}`;
    const currentNow = now();

    const res = await client.query<rfiRepo.RfiRow>(
      `INSERT INTO rfis (
         rfi_no, revision, package_id, layer_id, start_m, end_m, status,
         contractor_id, description, created_at, updated_at
       ) VALUES ($1, 0, $2, $3, $4, $5, 'DRAFT', $6, $7, $8, $8)
       RETURNING *`,
      [rfiNo, pkg.id, layer.id, input.startM, input.endM, user.id, input.description, currentNow],
    );
    const created = res.rows[0];

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: created.id,
      action: 'CREATE',
      oldValue: null,
      newValue: created,
      at: currentNow,
    });

    return (await rfiRepo.findRfiById(created.id, client))!;
  });
}

export async function editDraft(
  user: AuthUser,
  rfiId: number,
  input: {
    version: number;
    layerId?: number;
    startM?: number;
    endM?: number;
    description?: string;
  },
) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    const pkg = await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'edit', user);

    const nextStart = input.startM ?? existing.start_m;
    const nextEnd = input.endM ?? existing.end_m;
    const rangeCheck = validateRange(nextStart, nextEnd, pkg.start_m, pkg.end_m);
    if (!rangeCheck.valid) {
      throw new AppError(400, 'INVALID_CHAINAGE', rangeCheck.message);
    }

    const nextLayerId = input.layerId ?? existing.layer_id;
    const nextDesc = input.description ?? existing.description;
    const currentNow = now();

    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET layer_id = $1, start_m = $2, end_m = $3, description = $4,
           version = version + 1, updated_at = $5
       WHERE id = $6 AND version = $7
       RETURNING *`,
      [nextLayerId, nextStart, nextEnd, nextDesc, currentNow, rfiId, input.version],
    );

    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'EDIT',
      oldValue: {
        layer_id: existing.layer_id,
        start_m: existing.start_m,
        end_m: existing.end_m,
        description: existing.description,
      },
      newValue: {
        layer_id: nextLayerId,
        start_m: nextStart,
        end_m: nextEnd,
        description: nextDesc,
      },
      at: currentNow,
    });

    return (await rfiRepo.findRfiById(rfiId, client))!;
  });
}

export async function submitRfi(user: AuthUser, rfiId: number, version: number) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'submit', user);

    // Prevent concurrent submit race conditions on the same package + layer
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [
      existing.package_id,
      existing.layer_id,
    ]);

    const layer = await layerRepo.findLayerById(existing.layer_id, client);
    if (!layer) {
      throw new AppError(404, 'NOT_FOUND', 'Layer not found');
    }

    // Check lower-layer prerequisite
    const prevLayer = await layerRepo.findPreviousLayer(layer.seq, client);
    const currentNow = now();
    if (prevLayer) {
      const lowerApprovals = await rfiRepo.getApprovedStretches(
        existing.package_id,
        prevLayer.id,
        client,
      );
      const covered = mergeIntervals(
        lowerApprovals.map((a) => ({ startM: a.start_m, endM: a.end_m })),
      );
      const missing = subtractIntervals(
        { startM: existing.start_m, endM: existing.end_m },
        covered,
      );

      if (missing.length > 0) {
        const stretchText = missing.map(formatInterval).join(', ');
        throw new AppError(
          422,
          'LAYER_NOT_APPROVED',
          `${prevLayer.name} not approved on ${stretchText}`,
          {
            requiredLayer: prevLayer,
            missing,
          },
        );
      }

      // Variant A: Curing time check
      const curingHours = await layerRepo.getCuringHoursForLayer(prevLayer.id, client);
      if (curingHours > 0) {
        const uncured = findUncuredStretches(
          { startM: existing.start_m, endM: existing.end_m },
          lowerApprovals.map((a) => ({
            startM: a.start_m,
            endM: a.end_m,
            approvedAt: new Date(a.approved_at),
          })),
          curingHours,
          currentNow,
        );
        if (uncured.length > 0) {
          const msg = uncured
            .map((u) => `${prevLayer.name} on ${formatInterval(u)} cures at ${formatIST(u.eligibleAt)}`)
            .join('; ');
          throw new AppError(422, 'CURING_TIME_NOT_ELAPSED', msg, {
            requiredLayer: prevLayer,
            curingHours,
            missing: uncured,
            uncured,
          });
        }
      }
    }

    // Check overlap with open RFIs or approved stretches of the same layer
    const openConflicts = await rfiRepo.findConflictingOpenRfis(
      client,
      existing.package_id,
      existing.layer_id,
      existing.start_m,
      existing.end_m,
      existing.id,
    );
    const approvedConflicts = await rfiRepo.findConflictingApprovals(
      client,
      existing.package_id,
      existing.layer_id,
      existing.start_m,
      existing.end_m,
    );

    if (openConflicts.length > 0 || approvedConflicts.length > 0) {
      const parts = [
        ...openConflicts.map(
          (c) => `${c.rfi_no} (${c.status}: ${formatInterval({ startM: c.start_m, endM: c.end_m })})`,
        ),
        ...approvedConflicts.map(
          (c) => `${c.rfi_no} (APPROVED: ${formatInterval({ startM: c.start_m, endM: c.end_m })})`,
        ),
      ];
      throw new AppError(
        409,
        'OVERLAP',
        `Overlaps existing RFI/approval on ${parts.join(', ')}`,
        { openConflicts: openConflicts.map((c) => c.rfi_no), approvedConflicts: approvedConflicts.map((c) => c.rfi_no) },
      );
    }

    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'SUBMITTED', submitted_at = $1, version = version + 1, updated_at = $1
       WHERE id = $2 AND version = $3
       RETURNING *`,
      [currentNow, rfiId, version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'SUBMIT',
      oldValue: { status: existing.status },
      newValue: { status: 'SUBMITTED', submitted_at: currentNow },
      at: currentNow,
    });

    await notifyPackageEngineers(
      existing.package_id,
      {
        rfiId,
        kind: 'RFI_SUBMITTED',
        title: `${existing.rfi_no} submitted`,
        body: `${existing.layer_name} (${formatInterval({ startM: existing.start_m, endM: existing.end_m })}) awaiting schedule.`,
      },
      client,
    );

    return (await rfiRepo.findRfiById(rfiId, client))!;
  }).then((res) => {
    emitRfiChanged({ rfiId: res.id, packageId: res.package_id, status: res.status });
    return res;
  });
}

export async function scheduleRfi(
  user: AuthUser,
  rfiId: number,
  version: number,
  scheduledFor: Date,
) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'schedule', user);

    const currentNow = now();
    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'SCHEDULED', engineer_id = $1, scheduled_for = $2, scheduled_at = $3,
           version = version + 1, updated_at = $3
       WHERE id = $4 AND version = $5
       RETURNING *`,
      [user.id, scheduledFor, currentNow, rfiId, version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'SCHEDULE',
      oldValue: { status: existing.status },
      newValue: { status: 'SCHEDULED', scheduled_for: scheduledFor, engineer_id: user.id },
      at: currentNow,
    });

    await createNotification(
      {
        userId: existing.contractor_id,
        rfiId,
        kind: 'RFI_SCHEDULED',
        title: `${existing.rfi_no} scheduled`,
        body: `Inspection scheduled for ${formatIST(scheduledFor)}.`,
      },
      client,
    );

    return (await rfiRepo.findRfiById(rfiId, client))!;
  }).then((res) => {
    emitRfiChanged({ rfiId: res.id, packageId: res.package_id, status: res.status });
    return res;
  });
}

export async function inspectRfi(
  user: AuthUser,
  rfiId: number,
  version: number,
  inspectionNotes: string,
) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'inspect', user);

    const currentNow = now();
    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'INSPECTED', engineer_id = $1, inspection_notes = $2, inspected_at = $3,
           version = version + 1, updated_at = $3
       WHERE id = $4 AND version = $5
       RETURNING *`,
      [user.id, inspectionNotes, currentNow, rfiId, version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'INSPECT',
      oldValue: { status: existing.status },
      newValue: { status: 'INSPECTED', inspection_notes: inspectionNotes },
      at: currentNow,
    });

    return (await rfiRepo.findRfiById(rfiId, client))!;
  });
}

export async function approveRfi(user: AuthUser, rfiId: number, version: number) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'approve', user);

    const currentNow = now();
    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'APPROVED', decided_at = $1, decided_by = $2,
           version = version + 1, updated_at = $1
       WHERE id = $3 AND version = $4
       RETURNING *`,
      [currentNow, user.id, rfiId, version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await client.query(
      `INSERT INTO approved_stretches (rfi_id, package_id, layer_id, start_m, end_m, approved_at, approved_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        rfiId,
        existing.package_id,
        existing.layer_id,
        existing.start_m,
        existing.end_m,
        currentNow,
        user.id,
      ],
    );

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'APPROVE',
      oldValue: { status: existing.status },
      newValue: {
        status: 'APPROVED',
        start_m: existing.start_m,
        end_m: existing.end_m,
      },
      at: currentNow,
    });

    await createNotification(
      {
        userId: existing.contractor_id,
        rfiId,
        kind: 'RFI_APPROVED',
        title: `${existing.rfi_no} approved`,
        body: `${existing.layer_name} (${formatInterval({ startM: existing.start_m, endM: existing.end_m })}) approved.`,
      },
      client,
    );

    return (await rfiRepo.findRfiById(rfiId, client))!;
  }).then((res) => {
    emitRfiChanged({ rfiId: res.id, packageId: res.package_id, status: res.status });
    return res;
  });
}

export async function rejectRfi(
  user: AuthUser,
  rfiId: number,
  version: number,
  rejectionReason: string,
) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'reject', user);

    const currentNow = now();
    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'REJECTED', rejection_reason = $1, decided_at = $2, decided_by = $3,
           version = version + 1, updated_at = $2
       WHERE id = $4 AND version = $5
       RETURNING *`,
      [rejectionReason, currentNow, user.id, rfiId, version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'REJECT',
      oldValue: { status: existing.status },
      newValue: { status: 'REJECTED', rejection_reason: rejectionReason },
      at: currentNow,
    });

    await createNotification(
      {
        userId: existing.contractor_id,
        rfiId,
        kind: 'RFI_REJECTED',
        title: `${existing.rfi_no} returned`,
        body: rejectionReason,
      },
      client,
    );

    return (await rfiRepo.findRfiById(rfiId, client))!;
  }).then((res) => {
    emitRfiChanged({ rfiId: res.id, packageId: res.package_id, status: res.status });
    return res;
  });
}

export async function partlyApproveRfi(
  user: AuthUser,
  rfiId: number,
  input: {
    version: number;
    approvedStartM: number;
    approvedEndM: number;
    rejectionReason: string;
  },
) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'partly_approve', user);

    if (
      input.approvedStartM >= input.approvedEndM ||
      input.approvedStartM < existing.start_m ||
      input.approvedEndM > existing.end_m ||
      (input.approvedStartM === existing.start_m && input.approvedEndM === existing.end_m)
    ) {
      throw new AppError(
        400,
        'INVALID_PARTIAL_RANGE',
        'Approved sub-range must lie strictly inside the RFI range and not equal the full range',
      );
    }

    const currentNow = now();
    const upd = await client.query<rfiRepo.RfiRow>(
      `UPDATE rfis
       SET status = 'PARTLY_APPROVED', rejection_reason = $1, decided_at = $2, decided_by = $3,
           version = version + 1, updated_at = $2
       WHERE id = $4 AND version = $5
       RETURNING *`,
      [input.rejectionReason, currentNow, user.id, rfiId, input.version],
    );
    if (upd.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    await client.query(
      `INSERT INTO approved_stretches (rfi_id, package_id, layer_id, start_m, end_m, approved_at, approved_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        rfiId,
        existing.package_id,
        existing.layer_id,
        input.approvedStartM,
        input.approvedEndM,
        currentNow,
        user.id,
      ],
    );

    const remainders = subtractIntervals(
      { startM: existing.start_m, endM: existing.end_m },
      [{ startM: input.approvedStartM, endM: input.approvedEndM }],
    );

    let nextRev = await rfiRepo.getMaxRevision(client, existing.rfi_no);
    const createdRevisions: rfiRepo.RfiRow[] = [];

    for (const piece of remainders) {
      nextRev += 1;
      const revRes = await client.query<rfiRepo.RfiRow>(
        `INSERT INTO rfis (
           rfi_no, revision, package_id, layer_id, start_m, end_m, status,
           parent_rfi_id, contractor_id, description, rejection_reason,
           created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7, $8, $9, $10, $11, $11)
         RETURNING *`,
        [
          existing.rfi_no,
          nextRev,
          existing.package_id,
          existing.layer_id,
          piece.startM,
          piece.endM,
          existing.id,
          existing.contractor_id,
          existing.description,
          input.rejectionReason,
          currentNow,
        ],
      );
      const revRow = revRes.rows[0];
      createdRevisions.push(revRow);
      await writeAudit(client, {
        actorId: user.id,
        entity: 'rfi',
        entityId: revRow.id,
        action: 'CREATE_REVISION',
        oldValue: null,
        newValue: revRow,
        at: currentNow,
      });
    }

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'PARTLY_APPROVE',
      oldValue: { status: existing.status },
      newValue: {
        status: 'PARTLY_APPROVED',
        approved_start_m: input.approvedStartM,
        approved_end_m: input.approvedEndM,
        rejection_reason: input.rejectionReason,
        created_revisions: createdRevisions.map((r) => `${r.rfi_no}/R${r.revision}`),
      },
      at: currentNow,
    });

    await createNotification(
      {
        userId: existing.contractor_id,
        rfiId,
        kind: 'RFI_PARTLY_APPROVED',
        title: `${existing.rfi_no} partly approved`,
        body: `Approved ${formatInterval({ startM: input.approvedStartM, endM: input.approvedEndM })}; remainder returned as Draft.`,
      },
      client,
    );

    return {
      rfi: (await rfiRepo.findRfiById(rfiId, client))!,
      createdRevisions,
    };
  }).then((res) => {
    emitRfiChanged({
      rfiId: res.rfi.id,
      packageId: res.rfi.package_id,
      status: res.rfi.status,
    });
    return res;
  });
}

export async function resubmitRfi(user: AuthUser, rfiId: number, version: number) {
  return withTransaction(async (client) => {
    const existing = await rfiRepo.findRfiById(rfiId, client);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'RFI not found');
    }

    await assertPackageAccess(user, existing.package_id);
    assertTransition(existing, 'resubmit', user);

    const currentNow = now();
    const lockRes = await client.query(
      'UPDATE rfis SET version = version + 1, updated_at = $1 WHERE id = $2 AND version = $3',
      [currentNow, rfiId, version],
    );
    if (lockRes.rowCount === 0) {
      await throwConcurrentModification(client, rfiId);
    }

    const nextRev = (await rfiRepo.getMaxRevision(client, existing.rfi_no)) + 1;
    const revRes = await client.query<rfiRepo.RfiRow>(
      `INSERT INTO rfis (
         rfi_no, revision, package_id, layer_id, start_m, end_m, status,
         parent_rfi_id, contractor_id, description, rejection_reason,
         created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'DRAFT', $7, $8, $9, $10, $11, $11)
       RETURNING *`,
      [
        existing.rfi_no,
        nextRev,
        existing.package_id,
        existing.layer_id,
        existing.start_m,
        existing.end_m,
        existing.id,
        user.id,
        existing.description,
        existing.rejection_reason,
        currentNow,
      ],
    );
    const created = revRes.rows[0];

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: rfiId,
      action: 'RESUBMIT',
      oldValue: { status: existing.status },
      newValue: { new_revision_id: created.id, revision: nextRev },
      at: currentNow,
    });

    await writeAudit(client, {
      actorId: user.id,
      entity: 'rfi',
      entityId: created.id,
      action: 'CREATE_REVISION',
      oldValue: null,
      newValue: created,
      at: currentNow,
    });

    return (await rfiRepo.findRfiById(created.id, client))!;
  });
}

export async function getRfiDetail(user: AuthUser, rfiId: number) {
  const rfi = await rfiRepo.findRfiById(rfiId);
  if (!rfi) {
    throw new AppError(404, 'NOT_FOUND', 'RFI not found');
  }
  await assertPackageAccess(user, rfi.package_id);

  const revisions = await rfiRepo.listRevisions(rfi.rfi_no);
  const audit = await rfiRepo.listRfiAudit(revisions.map((r) => r.id));

  return { rfi, revisions, audit };
}
