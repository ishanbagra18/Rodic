import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { pool } from '../../src/db/pool';

const app = createApp();

async function loginAs(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'password123' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('As-On Date (B1) and Excel Export (B4)', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('excludes later approvals when ?asOn=YYYY-MM-DD is in the past', async () => {
    const pmToken = await loginAs('pm@demo.com');

    const nowRes = await request(app)
      .get('/api/v1/packages/1/progress')
      .set('Authorization', `Bearer ${pmToken}`);
    expect(nowRes.status).toBe(200);
    const embNow = nowRes.body.progress.find((p: { layerName: string }) => p.layerName === 'Embankment');
    expect(embNow.kmDone).toBeGreaterThan(0);

    const pastRes = await request(app)
      .get('/api/v1/packages/1/progress?asOn=2020-01-01')
      .set('Authorization', `Bearer ${pmToken}`);
    expect(pastRes.status).toBe(200);
    const embPast = pastRes.body.progress.find((p: { layerName: string }) => p.layerName === 'Embankment');
    expect(embPast.kmDone).toBe(0);
  });

  it('exports RFI register as an xlsx workbook', async () => {
    const pmToken = await loginAs('pm@demo.com');
    const res = await request(app)
      .get('/api/v1/rfis/export/excel')
      .set('Authorization', `Bearer ${pmToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });
});

