import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { resetClock } from '../../src/config/clock';
import { pool } from '../../src/db/pool';

const app = createApp();

async function loginAs(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: 'password123' });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe('Dev Clock (B6) and Demo Reset (B11)', () => {
  afterAll(async () => {
    resetClock();
    await pool.end();
  });

  it('allows ADMIN to shift and reset the dev clock, and rejects non-admin', async () => {
    const adminToken = await loginAs('admin@demo.com');
    const contractorToken = await loginAs('contractor@abc.com');

    const denied = await request(app)
      .post('/api/v1/dev/clock')
      .set('Authorization', `Bearer ${contractorToken}`)
      .send({ offsetHours: 24 });
    expect(denied.status).toBe(403);

    const shifted = await request(app)
      .post('/api/v1/dev/clock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ offsetHours: 48 });
    expect(shifted.status).toBe(200);
    expect(shifted.body.isShifted).toBe(true);

    const resetRes = await request(app)
      .post('/api/v1/dev/clock')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reset: true });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.isShifted).toBe(false);
  });

  it('allows ADMIN to reset demo data via POST /api/v1/dev/reset-demo', async () => {
    const adminToken = await loginAs('admin@demo.com');
    const res = await request(app)
      .post('/api/v1/dev/reset-demo')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

