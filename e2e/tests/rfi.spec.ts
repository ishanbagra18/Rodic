import { expect, test } from '@playwright/test';

const API_URL = process.env.E2E_API_URL || 'http://localhost:4000/api/v1';

async function apiLogin(request: any, email: string): Promise<string> {
  const res = await request.post(`${API_URL}/auth/login`, {
    data: { email, password: 'password123' },
  });
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  return body.token as string;
}

async function resetDemo(request: any) {
  const adminToken = await apiLogin(request, 'admin@demo.com');
  const res = await request.post(`${API_URL}/dev/reset-demo`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(res.ok()).toBeTruthy();
}

test.describe('RFI Control Room E2E (B12)', () => {
  test.beforeEach(async ({ request }) => {
    await resetDemo(request);
  });

  test('Panel scenario: layer refusal, partial approval, and WMM 0.300 km on dashboard', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: /Contractor · ABC/i }).click();
    await expect(page).toHaveURL(/\/rfis/);

    // 1. Try WMM 10+000 to 11+000 -> refused naming 10+500 to 10+700
    await page.getByRole('link', { name: 'Raise RFI' }).first().click();
    await page.locator('#rfi-layer').selectOption({ label: '4. WMM' });
    await page.locator('#rfi-from').fill('10+000');
    await page.locator('#rfi-to').fill('11+000');
    await page.locator('#rfi-desc').fill('WMM compaction 10+000 to 11+000');
    await page.getByRole('button', { name: 'Save & Submit' }).click();

    await expect(page.getByRole('alert')).toContainText('10+500 to 10+700');

    // 2. Raise WMM 10+000 to 10+500 -> succeeds
    await page.locator('#rfi-to').fill('10+500');
    await page.getByRole('button', { name: 'Save & Submit' }).click();
    await expect(page).toHaveURL(/\/rfis\/\d+/);
    const rfiUrl = page.url();

    // 3. Login as Engineer 1, schedule, inspect, partly approve 10+000 to 10+300
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: /Engineer 1/i }).click();
    await page.goto(rfiUrl);

    await page.getByRole('button', { name: 'Schedule Inspection' }).click();
    await expect(page.getByText('SCHEDULED', { exact: true }).first()).toBeVisible();

    await page
      .getByPlaceholder(/Enter field density/i)
      .fill('Density passed 10+000–10+300; soft spot 10+300–10+500');
    await page.getByRole('button', { name: 'Record Inspection' }).click();
    await expect(page.getByText('INSPECTED', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: /Partly Approve/i }).click();
    await page.getByLabel('Approved From').fill('10+000');
    await page.getByLabel('Approved To').fill('10+300');
    await page.getByPlaceholder(/Compaction failed/i).fill('Re-compact 10+300 to 10+500');
    await page.getByRole('button', { name: 'Confirm Partial Approval' }).click();
    await expect(page.getByText('PARTLY APPROVED', { exact: true }).first()).toBeVisible();

    // 4. Dashboard shows WMM 0.300 km
    await page.goto('/dashboard');
    const wmmRow = page.locator('tr', { hasText: 'WMM' }).first();
    await expect(wmmRow).toContainText('0.300 km');
  });

  test('Concurrent approvals in two browser contexts: one succeeds, second sees 409 modal', async ({
    browser,
    request,
  }) => {
    // Prepare an INSPECTED RFI via API
    const cToken = await apiLogin(request, 'contractor@abc.com');
    const e1Token = await apiLogin(request, 'eng1@demo.com');

    const createRes = await request.post(`${API_URL}/rfis`, {
      headers: { Authorization: `Bearer ${cToken}` },
      data: { packageId: 1, layerId: 1, startM: 15000, endM: 15500, description: 'Emb 15+000-15+500' },
    });
    const created = await createRes.json();
    const rfiId = created.rfi.id;
    let ver = created.rfi.version;

    const sub = await request.post(`${API_URL}/rfis/${rfiId}/submit`, {
      headers: { Authorization: `Bearer ${cToken}` },
      data: { version: ver },
    });
    ver = (await sub.json()).rfi.version;

    const sch = await request.post(`${API_URL}/rfis/${rfiId}/schedule`, {
      headers: { Authorization: `Bearer ${e1Token}` },
      data: { version: ver, scheduledFor: new Date(Date.now() + 3600_000).toISOString() },
    });
    ver = (await sch.json()).rfi.version;

    await request.post(`${API_URL}/rfis/${rfiId}/inspect`, {
      headers: { Authorization: `Bearer ${e1Token}` },
      data: { version: ver, inspectionNotes: 'Site OK' },
    });

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    await page1.goto('/login');
    await page1.getByRole('button', { name: /Engineer 1/i }).click();
    await page1.goto(`/rfis/${rfiId}`);

    await page2.goto('/login');
    await page2.getByRole('button', { name: /Engineer 2/i }).click();
    await page2.goto(`/rfis/${rfiId}`);

    // Eng1 approves first
    await page1.getByRole('button', { name: /Approve Full/i }).click();
    await page1.getByRole('button', { name: 'Confirm Approve' }).click();
    await expect(page1.getByText('APPROVED', { exact: true }).first()).toBeVisible();

    // Eng2 approves with stale version -> 409 modal
    await page2.getByRole('button', { name: /Approve Full/i }).click();
    await page2.getByRole('button', { name: 'Confirm Approve' }).click();
    await expect(page2.getByText('Concurrent Modification Detected')).toBeVisible();
    await expect(page2.getByRole('button', { name: 'Refresh RFI' })).toBeVisible();

    await ctx1.close();
    await ctx2.close();
  });

  test('Variant A curing time enforced until dev clock advances +25h', async ({ page, request }) => {
    // Seed has Subgrade approved on 12+000..13+000? Let's approve GSB 13+000..13+500 first or use 8+000..8+500
    // In seed, Embankment & Subgrade & GSB: let's approve GSB 11+000..11+500 right now so it's fresh
    const cToken = await apiLogin(request, 'contractor@abc.com');
    const e1Token = await apiLogin(request, 'eng1@demo.com');
    const adminToken = await apiLogin(request, 'admin@demo.com');

    // Check Subgrade 11+000..11+500 is already approved in seed; approve GSB 11+000..11+500
    const gsbCreate = await request.post(`${API_URL}/rfis`, {
      headers: { Authorization: `Bearer ${cToken}` },
      data: { packageId: 1, layerId: 3, startM: 11000, endM: 11500, description: 'GSB 11+000-11+500' },
    });
    const gsbId = (await gsbCreate.json()).rfi.id;
    let ver = 0;
    await request.post(`${API_URL}/rfis/${gsbId}/submit`, {
      headers: { Authorization: `Bearer ${cToken}` },
      data: { version: ver++ },
    });
    await request.post(`${API_URL}/rfis/${gsbId}/schedule`, {
      headers: { Authorization: `Bearer ${e1Token}` },
      data: { version: ver++, scheduledFor: new Date(Date.now() + 3600_000).toISOString() },
    });
    await request.post(`${API_URL}/rfis/${gsbId}/inspect`, {
      headers: { Authorization: `Bearer ${e1Token}` },
      data: { version: ver++, inspectionNotes: 'GSB OK' },
    });
    await request.post(`${API_URL}/rfis/${gsbId}/approve`, {
      headers: { Authorization: `Bearer ${e1Token}` },
      data: { version: ver++ },
    });

    // Try submitting WMM on 11+000..11+500 immediately -> curing error
    await page.goto('/login');
    await page.getByRole('button', { name: /Contractor · ABC/i }).click();
    await page.getByRole('link', { name: 'Raise RFI' }).first().click();
    await page.locator('#rfi-layer').selectOption({ label: '4. WMM' });
    await page.locator('#rfi-from').fill('11+000');
    await page.locator('#rfi-to').fill('11+500');
    await page.locator('#rfi-desc').fill('WMM curing check');
    await page.getByRole('button', { name: 'Save & Submit' }).click();

    await expect(page.getByRole('alert')).toContainText('cures at');

    // Shift dev clock +25h
    await request.post(`${API_URL}/dev/clock`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { offsetHours: 25 },
    });

    // Submit the created draft RFI from its detail page or raise again
    await page.goto('/rfis');
    await page.locator('tr', { hasText: '11+000 – 11+500' }).first().locator('a').first().click();
    await page.getByRole('button', { name: 'Submit RFI' }).click();
    await expect(page.getByText('SUBMITTED', { exact: true }).first()).toBeVisible();

    await request.post(`${API_URL}/dev/clock`, {
      headers: { Authorization: `Bearer ${adminToken}` },
      data: { reset: true },
    });
  });
});

