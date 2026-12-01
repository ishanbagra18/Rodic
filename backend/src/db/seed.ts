import bcrypt from 'bcrypt';
import { PoolClient } from 'pg';
import { logger } from '../config/logger';
import { pool, withTransaction } from './pool';
import { writeAudit } from '../repositories/auditRepo';

function daysAgo(days: number, base = new Date()): Date {
  return new Date(base.getTime() - days * 24 * 60 * 60 * 1000);
}

function hoursAgo(hours: number, base = new Date()): Date {
  return new Date(base.getTime() - hours * 60 * 60 * 1000);
}

function monthStart(offsetMonths: number, base = new Date()): string {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offsetMonths, 1));
  return d.toISOString().slice(0, 10);
}

async function seedApprovedRfi(
  client: PoolClient,
  opts: {
    rfiNo: string;
    packageId: number;
    layerId: number;
    startM: number;
    endM: number;
    contractorId: number;
    engineerId: number;
    description: string;
    submittedAt: Date;
    approvedAt: Date;
  },
) {
  const existing = await client.query<{ id: number }>(
    'SELECT id FROM rfis WHERE rfi_no = $1 AND revision = 0',
    [opts.rfiNo],
  );
  if (existing.rows.length > 0) return;

  const rfiRes = await client.query<{ id: number }>(
    `INSERT INTO rfis (
       rfi_no, revision, package_id, layer_id, start_m, end_m, status,
       contractor_id, engineer_id, description, inspection_notes,
       submitted_at, scheduled_for, scheduled_at, inspected_at, decided_at, decided_by,
       created_at, updated_at
     ) VALUES (
       $1, 0, $2, $3, $4, $5, 'APPROVED',
       $6, $7, $8, 'Site inspection passed. Compaction and levels verified.',
       $9, $9, $9, $10, $10, $7,
       $9, $10
     ) RETURNING id`,
    [
      opts.rfiNo,
      opts.packageId,
      opts.layerId,
      opts.startM,
      opts.endM,
      opts.contractorId,
      opts.engineerId,
      opts.description,
      opts.submittedAt,
      opts.approvedAt,
    ],
  );
  const rfiId = rfiRes.rows[0].id;

  await client.query(
    `INSERT INTO approved_stretches (rfi_id, package_id, layer_id, start_m, end_m, approved_at, approved_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [rfiId, opts.packageId, opts.layerId, opts.startM, opts.endM, opts.approvedAt, opts.engineerId],
  );

  await writeAudit(client, {
    actorId: opts.engineerId,
    entity: 'rfi',
    entityId: rfiId,
    action: 'APPROVE',
    oldValue: { status: 'INSPECTED' },
    newValue: { status: 'APPROVED', start_m: opts.startM, end_m: opts.endM },
    at: opts.approvedAt,
  });
}

export async function seedDatabase(): Promise<void> {
  const now = new Date();
  const passwordHash = await bcrypt.hash('password123', 10);

  await withTransaction(async (client) => {
    // 1. Companies
    await client.query(
      `INSERT INTO companies (name) VALUES ('ABC Infra Pvt Ltd'), ('XYZ Roads Ltd')
       ON CONFLICT (name) DO NOTHING`,
    );
    const compRes = await client.query<{ id: number; name: string }>('SELECT id, name FROM companies');
    const compByName = new Map(compRes.rows.map((c) => [c.name, c.id]));
    const abcId = compByName.get('ABC Infra Pvt Ltd')!;
    const xyzId = compByName.get('XYZ Roads Ltd')!;

    // 2. Users
    const usersToSeed = [
      { name: 'System Admin', email: 'admin@demo.com', role: 'ADMIN', companyId: null },
      { name: 'Project Manager', email: 'pm@demo.com', role: 'PM', companyId: null },
      { name: 'Eng. R. Sharma', email: 'eng1@demo.com', role: 'ENGINEER', companyId: null },
      { name: 'Eng. S. Verma', email: 'eng2@demo.com', role: 'ENGINEER', companyId: null },
      { name: 'Eng. A. Patel', email: 'eng3@demo.com', role: 'ENGINEER', companyId: null },
      { name: 'ABC Contractor', email: 'contractor@abc.com', role: 'CONTRACTOR', companyId: abcId },
      { name: 'XYZ Contractor', email: 'contractor@xyz.com', role: 'CONTRACTOR', companyId: xyzId },
    ];

    for (const u of usersToSeed) {
      await client.query(
        `INSERT INTO users (name, email, password_hash, role, company_id)
         VALUES ($1, $2, $3, $4::user_role, $5)
         ON CONFLICT (email) DO NOTHING`,
        [u.name, u.email, passwordHash, u.role, u.companyId],
      );
    }

    const userRes = await client.query<{ id: number; email: string }>('SELECT id, email FROM users');
    const userByEmail = new Map(userRes.rows.map((u) => [u.email, u.id]));
    const eng1Id = userByEmail.get('eng1@demo.com')!;
    const eng2Id = userByEmail.get('eng2@demo.com')!;
    const eng3Id = userByEmail.get('eng3@demo.com')!;
    const contractorAbcId = userByEmail.get('contractor@abc.com')!;
    const contractorXyzId = userByEmail.get('contractor@xyz.com')!;

    // 3. Packages
    await client.query(
      `INSERT INTO packages (code, name, start_m, end_m, contractor_company_id)
       VALUES
         ('PKG1', 'Package 1: Km 0+000 to 20+000 (North Corridor)', 0, 20000, $1),
         ('PKG2', 'Package 2: Km 0+000 to 20+000 (South Corridor)', 0, 20000, $2)
       ON CONFLICT (code) DO NOTHING`,
      [abcId, xyzId],
    );
    const pkgRes = await client.query<{ id: number; code: string }>('SELECT id, code FROM packages');
    const pkgByCode = new Map(pkgRes.rows.map((p) => [p.code, p.id]));
    const pkg1Id = pkgByCode.get('PKG1')!;
    const pkg2Id = pkgByCode.get('PKG2')!;

    // 4. Package engineers (2 on PKG1, 1 on PKG2)
    await client.query(
      `INSERT INTO package_engineers (package_id, user_id)
       VALUES ($1, $2), ($1, $3), ($4, $5)
       ON CONFLICT DO NOTHING`,
      [pkg1Id, eng1Id, eng2Id, pkg2Id, eng3Id],
    );

    // 5. Layers
    const layerDefs = [
      { name: 'Embankment', seq: 1 },
      { name: 'Subgrade', seq: 2 },
      { name: 'GSB', seq: 3 },
      { name: 'WMM', seq: 4 },
      { name: 'DBM', seq: 5 },
      { name: 'BC', seq: 6 },
    ];
    for (const l of layerDefs) {
      await client.query(
        `INSERT INTO layers (name, seq) VALUES ($1, $2)
         ON CONFLICT (name) DO NOTHING`,
        [l.name, l.seq],
      );
    }
    const layerRes = await client.query<{ id: number; name: string }>('SELECT id, name FROM layers');
    const layerByName = new Map(layerRes.rows.map((l) => [l.name, l.id]));
    const embId = layerByName.get('Embankment')!;
    const subId = layerByName.get('Subgrade')!;
    const gsbId = layerByName.get('GSB')!;
    const wmmId = layerByName.get('WMM')!;
    const dbmId = layerByName.get('DBM')!;
    const bcId = layerByName.get('BC')!;

    // 5b. Seed default curing times (Variant A)
    const curingDefs = [
      { layerId: embId, hours: 0 },
      { layerId: subId, hours: 0 },
      { layerId: gsbId, hours: 24 },
      { layerId: wmmId, hours: 24 },
      { layerId: dbmId, hours: 72 },
      { layerId: bcId, hours: 0 },
    ];
    for (const c of curingDefs) {
      await client.query(
        `INSERT INTO curing_times (layer_id, hours) VALUES ($1, $2)
         ON CONFLICT (layer_id) DO NOTHING`,
        [c.layerId, c.hours],
      );
    }

    // 6. PKG1 Historical Approvals (matching panel scenario + 4-month curve + stuck stretches)
    // Embankment: 8+000 to 14+000 approved across last 4 months (all > 30 days ago)
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/EMB/0001',
      packageId: pkg1Id,
      layerId: embId,
      startM: 8000,
      endM: 10000,
      contractorId: contractorAbcId,
      engineerId: eng1Id,
      description: 'Embankment layer compaction 8+000 to 10+000',
      submittedAt: daysAgo(105, now),
      approvedAt: daysAgo(100, now),
    });
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/EMB/0002',
      packageId: pkg1Id,
      layerId: embId,
      startM: 10000,
      endM: 12000,
      contractorId: contractorAbcId,
      engineerId: eng1Id,
      description: 'Embankment layer compaction 10+000 to 12+000',
      submittedAt: daysAgo(80, now),
      approvedAt: daysAgo(75, now),
    });
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/EMB/0003',
      packageId: pkg1Id,
      layerId: embId,
      startM: 12000,
      endM: 14000,
      contractorId: contractorAbcId,
      engineerId: eng2Id,
      description: 'Embankment layer compaction 12+000 to 14+000',
      submittedAt: daysAgo(50, now),
      approvedAt: daysAgo(45, now),
    });

    // Subgrade: 9+000 to 13+000 approved (leaving Embankment 8+000-9+000 and 13+000-14+000 stuck >30d)
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/SUB/0001',
      packageId: pkg1Id,
      layerId: subId,
      startM: 9000,
      endM: 11000,
      contractorId: contractorAbcId,
      engineerId: eng1Id,
      description: 'Subgrade preparation 9+000 to 11+000',
      submittedAt: daysAgo(60, now),
      approvedAt: daysAgo(55, now),
    });
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/SUB/0002',
      packageId: pkg1Id,
      layerId: subId,
      startM: 11000,
      endM: 13000,
      contractorId: contractorAbcId,
      engineerId: eng2Id,
      description: 'Subgrade preparation 11+000 to 13+000',
      submittedAt: daysAgo(38, now),
      approvedAt: daysAgo(35, now),
    });

    // GSB: 10+000-10+500 and 10+700-11+000 approved (5-10 days ago so cured for live demo)
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/GSB/0001',
      packageId: pkg1Id,
      layerId: gsbId,
      startM: 10000,
      endM: 10500,
      contractorId: contractorAbcId,
      engineerId: eng1Id,
      description: 'GSB laying and rolling 10+000 to 10+500',
      submittedAt: daysAgo(12, now),
      approvedAt: daysAgo(10, now),
    });
    await seedApprovedRfi(client, {
      rfiNo: 'PKG1/GSB/0002',
      packageId: pkg1Id,
      layerId: gsbId,
      startM: 10700,
      endM: 11000,
      contractorId: contractorAbcId,
      engineerId: eng2Id,
      description: 'GSB laying and rolling 10+700 to 11+000',
      submittedAt: daysAgo(7, now),
      approvedAt: daysAgo(5, now),
    });

    // GSB REJECTED on 10+500-10+700 (shows red in strip view)
    const rejCheck = await client.query('SELECT id FROM rfis WHERE rfi_no = $1', ['PKG1/GSB/0003']);
    if (rejCheck.rows.length === 0) {
      const rejRes = await client.query<{ id: number }>(
        `INSERT INTO rfis (
           rfi_no, revision, package_id, layer_id, start_m, end_m, status,
           contractor_id, engineer_id, description, inspection_notes, rejection_reason,
           submitted_at, scheduled_for, scheduled_at, inspected_at, decided_at, decided_by,
           created_at, updated_at
         ) VALUES (
           'PKG1/GSB/0003', 0, $1, $2, 10500, 10700, 'REJECTED',
           $3, $4, 'GSB laying 10+500 to 10+700', 'FDT density 94.2% (below 98% spec)',
           'Failed MDD compaction test; re-compact and re-submit',
           $5, $5, $5, $6, $6, $4, $5, $6
         ) RETURNING id`,
        [pkg1Id, gsbId, contractorAbcId, eng1Id, daysAgo(6, now), daysAgo(4, now)],
      );
      await writeAudit(client, {
        actorId: eng1Id,
        entity: 'rfi',
        entityId: rejRes.rows[0].id,
        action: 'REJECT',
        oldValue: { status: 'INSPECTED' },
        newValue: { status: 'REJECTED', rejection_reason: 'Failed MDD compaction test' },
        at: daysAgo(4, now),
      });
    }

    // Overdue RFI (> 48 hours waiting in SUBMITTED) on PKG1 GSB 11+000-11+500
    const overdueCheck = await client.query('SELECT id FROM rfis WHERE rfi_no = $1', ['PKG1/GSB/0004']);
    if (overdueCheck.rows.length === 0) {
      const ovRes = await client.query<{ id: number }>(
        `INSERT INTO rfis (
           rfi_no, revision, package_id, layer_id, start_m, end_m, status,
           contractor_id, description, submitted_at, created_at, updated_at
         ) VALUES (
           'PKG1/GSB/0004', 0, $1, $2, 11000, 11500, 'SUBMITTED',
           $3, 'GSB level and thickness check 11+000 to 11+500', $4, $4, $4
         ) RETURNING id`,
        [pkg1Id, gsbId, contractorAbcId, hoursAgo(72, now)],
      );
      await writeAudit(client, {
        actorId: contractorAbcId,
        entity: 'rfi',
        entityId: ovRes.rows[0].id,
        action: 'SUBMIT',
        oldValue: { status: 'DRAFT' },
        newValue: { status: 'SUBMITTED' },
        at: hoursAgo(72, now),
      });
    }

    // Seed PKG2 initial Embankment approval so PKG2 is non-empty
    await seedApprovedRfi(client, {
      rfiNo: 'PKG2/EMB/0001',
      packageId: pkg2Id,
      layerId: embId,
      startM: 0,
      endM: 2000,
      contractorId: contractorXyzId,
      engineerId: eng3Id,
      description: 'Embankment initial stretch 0+000 to 2+000',
      submittedAt: daysAgo(20, now),
      approvedAt: daysAgo(18, now),
    });

    // Update rfi_sequences to match seeded RFIs
    const seqData = [
      { pkg: pkg1Id, layer: embId, lastNo: 3 },
      { pkg: pkg1Id, layer: subId, lastNo: 2 },
      { pkg: pkg1Id, layer: gsbId, lastNo: 4 },
      { pkg: pkg2Id, layer: embId, lastNo: 1 },
    ];
    for (const s of seqData) {
      await client.query(
        `INSERT INTO rfi_sequences (package_id, layer_id, last_no)
         VALUES ($1, $2, $3)
         ON CONFLICT (package_id, layer_id) DO UPDATE SET last_no = GREATEST(rfi_sequences.last_no, EXCLUDED.last_no)`,
        [s.pkg, s.layer, s.lastNo],
      );
    }

    // 7. Monthly plans for PKG1: last 4 months (-3, -2, -1, 0) and next 3 months (+1, +2, +3)
    const planRows: { offset: number; layerId: number; km: number }[] = [
      // Embankment
      { offset: -3, layerId: embId, km: 2.0 },
      { offset: -2, layerId: embId, km: 2.0 },
      { offset: -1, layerId: embId, km: 2.5 },
      { offset: 0, layerId: embId, km: 2.0 },
      { offset: 1, layerId: embId, km: 2.0 },
      { offset: 2, layerId: embId, km: 2.0 },
      { offset: 3, layerId: embId, km: 2.0 },
      // Subgrade
      { offset: -3, layerId: subId, km: 0.5 },
      { offset: -2, layerId: subId, km: 1.5 },
      { offset: -1, layerId: subId, km: 2.0 },
      { offset: 0, layerId: subId, km: 2.0 },
      { offset: 1, layerId: subId, km: 2.0 },
      { offset: 2, layerId: subId, km: 2.0 },
      { offset: 3, layerId: subId, km: 2.0 },
      // GSB
      { offset: -2, layerId: gsbId, km: 0.5 },
      { offset: -1, layerId: gsbId, km: 1.0 },
      { offset: 0, layerId: gsbId, km: 1.5 },
      { offset: 1, layerId: gsbId, km: 2.0 },
      { offset: 2, layerId: gsbId, km: 2.0 },
      { offset: 3, layerId: gsbId, km: 2.0 },
      // WMM
      { offset: -1, layerId: wmmId, km: 0.5 },
      { offset: 0, layerId: wmmId, km: 1.0 },
      { offset: 1, layerId: wmmId, km: 1.5 },
      { offset: 2, layerId: wmmId, km: 2.0 },
      { offset: 3, layerId: wmmId, km: 2.0 },
    ];

    for (const p of planRows) {
      await client.query(
        `INSERT INTO monthly_plans (package_id, layer_id, month, planned_km)
         VALUES ($1, $2, $3::date, $4)
         ON CONFLICT (package_id, layer_id, month) DO NOTHING`,
        [pkg1Id, p.layerId, monthStart(p.offset, now), p.km],
      );
    }
  });

  logger.info('Database seed completed successfully');
}

export async function resetAndSeed(): Promise<void> {
  await withTransaction(async (client) => {
    await client.query(
      `TRUNCATE TABLE
         audit_log,
         approved_stretches,
         rfis,
         monthly_plans,
         curing_times,
         package_engineers,
         packages,
         layers,
         users,
         companies
       RESTART IDENTITY CASCADE`,
    );
  });
  await seedDatabase();
}

if (require.main === module) {
  seedDatabase()
    .then(() => pool.end())
    .catch((err) => {
      logger.error({ err }, 'Database seed failed');
      process.exit(1);
    });
}
