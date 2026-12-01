import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';

describe('Health endpoint (smoke)', () => {
  it('returns 200 or 500 depending on DB availability', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health');
    expect([200, 500]).toContain(res.status);
  });
});
