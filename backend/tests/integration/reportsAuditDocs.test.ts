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

describe('Weekly PDF (B2), Audit Viewer (B7), and OpenAPI Docs (B10)', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('generates a weekly progress PDF for a package', async () => {
    const pmToken = await loginAs('pm@demo.com');
    const res = await request(app)
      .get('/api/v1/packages/1/reports/weekly')
      .set('Authorization', `Bearer ${pmToken}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.body.slice(0, 4).toString()).toBe('%PDF');
  });

  it('allows ADMIN to query audit log and export CSV', async () => {
    const adminToken = await loginAs('admin@demo.com');
    const jsonRes = await request(app)
      .get('/api/v1/audit?entity=rfi')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jsonRes.status).toBe(200);
    expect(Array.isArray(jsonRes.body.entries)).toBe(true);

    const csvRes = await request(app)
      .get('/api/v1/audit?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
  });

  it('serves OpenAPI JSON and Swagger UI at /api/docs', async () => {
    const specRes = await request(app).get('/api/docs.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.0.3');

    const uiRes = await request(app).get('/api/docs/');
    expect(uiRes.status).toBe(200);
    expect(uiRes.text).toContain('Swagger');
  });
});

