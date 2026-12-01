import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { resetClock, setClock } from '../../src/config/clock';
import { pool } from '../../src/db/pool';
import { seedDatabase } from '../../src/db/seed';

const app = createApp();

async function resetAndSeedTestDb() {
  const client = await pool.connect();
  try {
    await client.query(`
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
    `);
    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../migrations/001_initial_schema.sql'),
      'utf8',
    );
    await client.query(migrationSql);
    const migration2Sql = fs.readFileSync(
      path.resolve(__dirname, '../../migrations/002_curing_times.sql'),
      'utf8',
    );
    await client.query(migration2Sql);
  } finally {
    client.release();
  }
  await seedDatabase();
}

async function loginAs(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'password123' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('RFI Workflow Integration Tests', () => {
  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
  });

  beforeEach(async () => {
    resetClock();
    await resetAndSeedTestDb();
  });

  afterAll(async () => {
    resetClock();
    await pool.end();
  });

  it('executes the full panel scenario: layer refusal, partial approval, km done, and /R1 draft', async () => {
    const contractorToken = await loginAs('contractor@abc.com');
    const engToken = await loginAs('eng1@demo.com');

    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${contractorToken}`);
    const pkg1 = pkgRes.body.packages.find((p: { code: string }) => p.code === 'PKG1');

    const layerRes = await request(app)
      .get('/api/v1/layers')
      .set('Authorization', `Bearer ${contractorToken}`);
    const wmm = layerRes.body.layers.find((l: { name: string }) => l.name === 'WMM');

    // 1. Raise WMM RFI for 10+000 to 11+000 -> must be refused
    const badDraft = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({
        packageId: pkg1.id,
        layerId: wmm.id,
        from: '10+000',
        to: '11+000',
        description: 'WMM full stretch',
      });
    expect(badDraft.status).toBe(201);

    const badSubmit = await request(app)
      .post(`/api/v1/rfis/${badDraft.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: badDraft.body.rfi.version });

    expect(badSubmit.status).toBe(422);
    expect(badSubmit.body.error.code).toBe('LAYER_NOT_APPROVED');
    expect(badSubmit.body.error.message).toContain('GSB not approved on 10+500 to 10+700');

    // 2. Raise WMM for 10+000 to 10+500 and partly approve 10+000 to 10+300
    const draft2 = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({
        packageId: pkg1.id,
        layerId: wmm.id,
        from: '10+000',
        to: '10+500',
        description: 'WMM 10+000 to 10+500',
      });
    expect(draft2.status).toBe(201);

    const sub2 = await request(app)
      .post(`/api/v1/rfis/${draft2.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: draft2.body.rfi.version });
    expect(sub2.status).toBe(200);

    const sch2 = await request(app)
      .post(`/api/v1/rfis/${draft2.body.rfi.id}/schedule`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ version: sub2.body.rfi.version, scheduledFor: new Date().toISOString() });
    expect(sch2.status).toBe(200);

    const ins2 = await request(app)
      .post(`/api/v1/rfis/${draft2.body.rfi.id}/inspect`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ version: sch2.body.rfi.version, inspectionNotes: '10+300 to 10+500 undulating' });
    expect(ins2.status).toBe(200);

    const part2 = await request(app)
      .post(`/api/v1/rfis/${draft2.body.rfi.id}/partly-approve`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({
        version: ins2.body.rfi.version,
        approvedFrom: '10+000',
        approvedTo: '10+300',
        rejectionReason: 'Re-grade 10+300 to 10+500',
      });
    expect(part2.status).toBe(200);
    expect(part2.body.rfi.status).toBe('PARTLY_APPROVED');
    expect(part2.body.createdRevisions).toHaveLength(1);
    expect(part2.body.createdRevisions[0].revision).toBe(1);
    expect(part2.body.createdRevisions[0].status).toBe('DRAFT');
    expect(part2.body.createdRevisions[0].start_m).toBe(10300);
    expect(part2.body.createdRevisions[0].end_m).toBe(10500);

    // 3. Check WMM km done = 0.300
    const progRes = await request(app)
      .get(`/api/v1/packages/${pkg1.id}/progress`)
      .set('Authorization', `Bearer ${contractorToken}`);
    expect(progRes.status).toBe(200);
    const wmmProg = progRes.body.progress.find((p: { layerName: string }) => p.layerName === 'WMM');
    expect(wmmProg.kmDoneFormatted).toBe('0.300');
  });

  it('refuses overlapping RFIs on the same layer and allows touching ranges', async () => {
    const contractorToken = await loginAs('contractor@abc.com');
    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${contractorToken}`);
    const pkg1 = pkgRes.body.packages[0];

    const layerRes = await request(app)
      .get('/api/v1/layers')
      .set('Authorization', `Bearer ${contractorToken}`);
    const wmm = layerRes.body.layers.find((l: { name: string }) => l.name === 'WMM');

    // Submit WMM 10+000 to 10+300
    const d1 = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: wmm.id, from: '10+000', to: '10+300', description: 'WMM 1' });
    const s1 = await request(app)
      .post(`/api/v1/rfis/${d1.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: d1.body.rfi.version });
    expect(s1.status).toBe(200);

    // Overlapping 10+200 to 10+400 -> 409
    const d2 = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: wmm.id, from: '10+200', to: '10+400', description: 'WMM overlap' });
    const s2 = await request(app)
      .post(`/api/v1/rfis/${d2.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: d2.body.rfi.version });
    expect(s2.status).toBe(409);
    expect(s2.body.error.code).toBe('OVERLAP');

    // Touching 10+300 to 10+500 -> 200
    const d3 = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: wmm.id, from: '10+300', to: '10+500', description: 'WMM touch' });
    const s3 = await request(app)
      .post(`/api/v1/rfis/${d3.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: d3.body.rfi.version });
    expect(s3.status).toBe(200);
  });

  it('enforces optimistic locking on concurrent approvals (one 200, one 409)', async () => {
    const contractorToken = await loginAs('contractor@abc.com');
    const eng1Token = await loginAs('eng1@demo.com');
    const eng2Token = await loginAs('eng2@demo.com');

    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${contractorToken}`);
    const pkg1 = pkgRes.body.packages[0];
    const layerRes = await request(app)
      .get('/api/v1/layers')
      .set('Authorization', `Bearer ${contractorToken}`);
    const wmm = layerRes.body.layers.find((l: { name: string }) => l.name === 'WMM');

    const d = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: wmm.id, from: '10+000', to: '10+500', description: 'Concurrency test' });
    const s = await request(app)
      .post(`/api/v1/rfis/${d.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: d.body.rfi.version });
    const sch = await request(app)
      .post(`/api/v1/rfis/${d.body.rfi.id}/schedule`)
      .set('Authorization', `Bearer ${eng1Token}`)
      .send({ version: s.body.rfi.version, scheduledFor: new Date().toISOString() });
    const ins = await request(app)
      .post(`/api/v1/rfis/${d.body.rfi.id}/inspect`)
      .set('Authorization', `Bearer ${eng1Token}`)
      .send({ version: sch.body.rfi.version, inspectionNotes: 'OK' });

    const ver = ins.body.rfi.version;
    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/api/v1/rfis/${d.body.rfi.id}/approve`)
        .set('Authorization', `Bearer ${eng1Token}`)
        .send({ version: ver }),
      request(app)
        .post(`/api/v1/rfis/${d.body.rfi.id}/approve`)
        .set('Authorization', `Bearer ${eng2Token}`)
        .send({ version: ver }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.error.code).toBe('CONCURRENT_MODIFICATION');
    expect(conflictRes.body.error.message).toContain('IST');

    const countRes = await pool.query<{ count: string }>(
      'SELECT COUNT(*) FROM approved_stretches WHERE rfi_id = $1',
      [d.body.rfi.id],
    );
    expect(Number(countRes.rows[0].count)).toBe(1);
  });

  it('creates next revision on resubmit, enforces access control, and keeps audit_log immutable', async () => {
    const abcToken = await loginAs('contractor@abc.com');
    const xyzToken = await loginAs('contractor@xyz.com');
    const eng3Token = await loginAs('eng3@demo.com'); // assigned only to PKG2

    const listRes = await request(app)
      .get('/api/v1/rfis')
      .set('Authorization', `Bearer ${abcToken}`);
    const rejectedRfi = listRes.body.rfis.find((r: { status: string }) => r.status === 'REJECTED');
    expect(rejectedRfi).toBeDefined();

    // Contractor from XYZ cannot read ABC's RFI
    const forbiddenRead = await request(app)
      .get(`/api/v1/rfis/${rejectedRfi.id}`)
      .set('Authorization', `Bearer ${xyzToken}`);
    expect(forbiddenRead.status).toBe(403);

    // Engineer 3 (PKG2) cannot read or act on PKG1 RFI
    const forbiddenEng = await request(app)
      .get(`/api/v1/rfis/${rejectedRfi.id}`)
      .set('Authorization', `Bearer ${eng3Token}`);
    expect(forbiddenEng.status).toBe(403);

    // Resubmit creates revision 1 in DRAFT
    const resub = await request(app)
      .post(`/api/v1/rfis/${rejectedRfi.id}/resubmit`)
      .set('Authorization', `Bearer ${abcToken}`)
      .send({ version: rejectedRfi.version });
    expect(resub.status).toBe(201);
    expect(resub.body.rfi.revision).toBe(1);
    expect(resub.body.rfi.status).toBe('DRAFT');

    // Audit log has RESUBMIT and is immutable
    const detail = await request(app)
      .get(`/api/v1/rfis/${resub.body.rfi.id}`)
      .set('Authorization', `Bearer ${abcToken}`);
    expect(detail.body.audit.some((a: { action: string }) => a.action === 'RESUBMIT')).toBe(true);

    await expect(
      pool.query("UPDATE audit_log SET action = 'TAMPERED'"),
    ).rejects.toThrow(/immutable/i);
  });

  it('detects stuck stretches (>30d) and overdue inspections (>48h) using injectable clock', async () => {
    const pmToken = await loginAs('pm@demo.com');
    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${pmToken}`);
    const pkg1 = pkgRes.body.packages.find((p: { code: string }) => p.code === 'PKG1');

    const stuckRes = await request(app)
      .get(`/api/v1/packages/${pkg1.id}/stuck`)
      .set('Authorization', `Bearer ${pmToken}`);
    expect(stuckRes.status).toBe(200);
    expect(stuckRes.body.layerStuck.length).toBeGreaterThan(0);
    expect(stuckRes.body.inspectionOverdue.length).toBeGreaterThan(0);

    // Advance clock by 40 days -> even recent GSB approvals become stuck
    setClock({ now: () => new Date(Date.now() + 40 * 24 * 60 * 60 * 1000) });
    const futureStuck = await request(app)
      .get(`/api/v1/packages/${pkg1.id}/stuck`)
      .set('Authorization', `Bearer ${pmToken}`);
    expect(
      futureStuck.body.layerStuck.some((s: { layerName: string }) => s.layerName === 'GSB'),
    ).toBe(true);
  });

  it('validates plan CSV upload and computes plan-vs-actual with days behind', async () => {
    const pmToken = await loginAs('pm@demo.com');
    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${pmToken}`);
    const pkg1 = pkgRes.body.packages.find((p: { code: string }) => p.code === 'PKG1');

    const badCsv = 'month,layer,planned_km\n2026-13,GSB,1.0';
    const badRes = await request(app)
      .post(`/api/v1/packages/${pkg1.id}/plans`)
      .set('Authorization', `Bearer ${pmToken}`)
      .send({ csv: badCsv });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error.details.errors[0].row).toBe(2);

    const pvaRes = await request(app)
      .get(`/api/v1/packages/${pkg1.id}/plan-vs-actual`)
      .set('Authorization', `Bearer ${pmToken}`);
    expect(pvaRes.status).toBe(200);
    expect(pvaRes.body.layers).toHaveLength(6);
  });

  it('enforces curing time (Variant A) until N hours have elapsed and allows admin updates', async () => {
    const contractorToken = await loginAs('contractor@abc.com');
    const engToken = await loginAs('eng1@demo.com');
    const adminToken = await loginAs('admin@demo.com');

    const pkgRes = await request(app)
      .get('/api/v1/packages')
      .set('Authorization', `Bearer ${contractorToken}`);
    const pkg1 = pkgRes.body.packages.find((p: { code: string }) => p.code === 'PKG1');

    const layerRes = await request(app)
      .get('/api/v1/layers')
      .set('Authorization', `Bearer ${contractorToken}`);
    const gsb = layerRes.body.layers.find((l: { name: string }) => l.name === 'GSB');
    const wmm = layerRes.body.layers.find((l: { name: string }) => l.name === 'WMM');

    // Approve GSB on 12+000 to 12+500 right now
    const baseTime = new Date('2026-12-02T08:30:00.000Z'); // 14:00 IST
    setClock({ now: () => baseTime });

    const gsbDraft = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: gsb.id, from: '12+000', to: '12+500', description: 'GSB fresh' });
    const gsbSub = await request(app)
      .post(`/api/v1/rfis/${gsbDraft.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: gsbDraft.body.rfi.version });
    const gsbSch = await request(app)
      .post(`/api/v1/rfis/${gsbDraft.body.rfi.id}/schedule`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ version: gsbSub.body.rfi.version, scheduledFor: baseTime.toISOString() });
    const gsbIns = await request(app)
      .post(`/api/v1/rfis/${gsbDraft.body.rfi.id}/inspect`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ version: gsbSch.body.rfi.version, inspectionNotes: 'Passed' });
    const gsbApp = await request(app)
      .post(`/api/v1/rfis/${gsbDraft.body.rfi.id}/approve`)
      .set('Authorization', `Bearer ${engToken}`)
      .send({ version: gsbIns.body.rfi.version });
    expect(gsbApp.status).toBe(200);

    // Try submitting WMM on 12+000 to 12+500 1 hour later -> refused (GSB has 24h curing)
    setClock({ now: () => new Date(baseTime.getTime() + 60 * 60 * 1000) });
    const wmmDraft = await request(app)
      .post('/api/v1/rfis')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ packageId: pkg1.id, layerId: wmm.id, from: '12+000', to: '12+500', description: 'WMM too early' });
    const wmmEarly = await request(app)
      .post(`/api/v1/rfis/${wmmDraft.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: wmmDraft.body.rfi.version });
    expect(wmmEarly.status).toBe(422);
    expect(wmmEarly.body.error.code).toBe('CURING_TIME_NOT_ELAPSED');
    expect(wmmEarly.body.error.message).toContain('GSB on 12+000 to 12+500 cures at');
    expect(wmmEarly.body.error.message).toContain('IST');

    // Advance clock past 24h -> submit succeeds
    setClock({ now: () => new Date(baseTime.getTime() + 24 * 60 * 60 * 1000 + 1000) });
    const wmmOk = await request(app)
      .post(`/api/v1/rfis/${wmmDraft.body.rfi.id}/submit`)
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ version: wmmDraft.body.rfi.version });
    expect(wmmOk.status).toBe(200);

    // Admin can update curing time
    const updCuring = await request(app)
      .put('/api/v1/layers/curing-times')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ curingTimes: [{ layerId: gsb.id, hours: 48 }] });
    expect(updCuring.status).toBe(200);
  });
});
