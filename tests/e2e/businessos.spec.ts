import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('enriches selected leads, reviews source evidence and exports contact research', async ({
  page,
}) => {
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'OpenStreetMap', exact: true }).check();
  const enrichmentSearchName = 'EXAMPLE enrichment E2E ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(enrichmentSearchName);
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  await expect(page.locator('.job-progress')).toContainText(enrichmentSearchName);
  await expect(page.locator('.job-progress .status')).toHaveText('completed', { timeout: 30000 });
  await page.getByRole('link', { name: 'View results' }).click();
  await page.getByRole('link', { name: 'Research contacts', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Build a clearer contact picture.' }),
  ).toBeVisible();
  await expect(page.locator('.research-table tbody tr')).toHaveCount(1);
  await page.getByLabel('Select this contact page').check();
  await page.getByRole('button', { name: 'Enrich Selected', exact: false }).click();
  await expect(page.locator('.research-jobs .research-job').first()).toContainText('1 / 1', {
    timeout: 20000,
  });
  await expect(page.locator('.research-table')).toContainText('store@fixture.example');
  await expect(page.locator('.research-table')).toContainText('Alex Example');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Contact research details' });
  await expect(dialog).toContainText('Person-to-business');
  await expect(dialog).toContainText('Deliverability: unknown');
  await page
    .getByLabel('Contact review note')
    .fill('EXAMPLE association reviewed with source evidence.');
  await dialog.getByRole('button', { name: 'Confirm association', exact: true }).first().click();
  await expect(dialog).toContainText('local-admin');
  await page.getByRole('button', { name: 'Close contact details' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export CSV', exact: true }).click();
  const download = await downloading;
  const csv = await readFile((await download.path())!, 'utf8');
  expect(csv).toContain('EXAMPLE');
  expect(csv).toContain('fixture.example');
  expect(csv).toContain('source_url');
  await page.locator('.research-table-scroll').evaluate((el) => {
    el.scrollLeft = 0;
  });
  await page.screenshot({ path: 'artifacts/phase3-enrichment.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: 'artifacts/phase3-enrichment-mobile.png', fullPage: true });
});
test('runs the public-source job path with controlled fixtures and exposes source controls', async ({
  page,
}) => {
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'OpenStreetMap', exact: true }).check();
  const name = 'EXAMPLE public-source E2E ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  await expect(page.locator('.job-progress .status')).toHaveText('completed', { timeout: 30000 });
  await expect(page.locator('.source-run-stats')).toContainText('osm');
  await page.getByRole('link', { name: 'View results' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByLabel('Filter lead source').selectOption('osm');
  await expect(page.locator('tbody')).toContainText('EXAMPLE');
  await page.screenshot({ path: 'artifacts/phase2-source-results.png', fullPage: true });
  await page.goto('/workspaces/dizzle/sources');
  await expect(
    page.getByRole('heading', { name: 'Know where your pipeline comes from.' }),
  ).toBeVisible();
  const smoke = page.locator('.integration-card').filter({ hasText: 'SmokeShops.com' });
  await expect(smoke.getByRole('button', { name: 'Enable', exact: true })).toBeDisabled();
});
test('renders the command center and keeps future workspaces separate', async ({ page }) => {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Every business. One clear picture.' }),
  ).toBeVisible();
  await expect(page.locator('.business-card')).toHaveCount(3);
  await page.screenshot({ path: 'artifacts/dashboard-desktop.png', fullPage: true });
  await page.locator('.business-card').filter({ hasText: 'Cheddr' }).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'A dedicated home for Cheddr.' })).toBeVisible();
  await expect(page.locator('nav[aria-label="Business navigation"]')).toHaveCount(0);
  const response = await page.request.get('/api/workspaces/cheddr/results');
  expect(await response.json()).toEqual([]);
});
test('runs Charlotte research after the browser tab closes, filters results, and exports CSV', async ({
  page,
  context,
}) => {
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  const name = 'Charlotte E2E ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Preview Search', exact: true }).click();
  await expect(page.getByText('Search preview · $0.00')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'artifacts/lead-engine-desktop.png', fullPage: true });
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/workspaces/dizzle/jobs') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  const job = await (await response).json();
  expect(job.state).toBe('queued');
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/workflows');
  const card = reopened.locator('.job-progress').filter({ hasText: name });
  await expect(card.locator('.status')).toHaveText('completed', { timeout: 30000 });
  await card.getByRole('link', { name: 'View results' }).click();
  await expect(reopened.locator('tbody tr')).toHaveCount(8);
  await expect(reopened.locator('tbody')).toContainText('EXAMPLE');
  await reopened.getByRole('textbox', { name: 'Search leads' }).fill('Juniper');
  await expect(reopened.locator('tbody tr')).toHaveCount(1);
  await reopened.getByRole('textbox', { name: 'Search leads' }).clear();
  await reopened.getByLabel('Filter lead category').selectOption('Vape shops');
  await expect(reopened.locator('tbody tr')).toHaveCount(4);
  await reopened.getByLabel('Filter lead category').selectOption('all');
  await reopened.screenshot({ path: 'artifacts/leads-desktop.png', fullPage: true });
  const download = reopened.waitForEvent('download');
  await reopened.getByRole('link', { name: 'Export Results' }).click();
  const file = await download;
  const path = await file.path();
  const csv = await readFile(path!, 'utf8');
  expect(csv).toContain('"isExample"');
  expect(csv).toContain('EXAMPLE');
  expect(csv.split('\r\n')).toHaveLength(9);
  await reopened.locator('.company-cell').first().click();
  await expect(reopened.getByRole('dialog')).toContainText('not verified');
  await reopened.getByRole('button', { name: 'Close lead details' }).click();
});
test('pauses and resumes a persistent job from the interface', async ({ page }) => {
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  await page.getByLabel('Search name', { exact: true }).fill('Pause resume ' + Date.now());
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.locator('.job-progress .status')).toHaveText('paused');
  await page.reload();
  await expect(page.locator('.job-progress .status')).toHaveText('paused');
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await expect(page.locator('.job-progress .status')).toHaveText('completed', { timeout: 30000 });
});
test('rejects cross-origin writes and exposes no horizontal overflow on mobile', async ({
  page,
}) => {
  const rejected = await page.request.post('/api/workspaces/dizzle/jobs', { data: {} });
  expect(rejected.status()).toBe(403);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  await expect(page.getByRole('heading', { name: 'Find your next opportunity.' })).toBeVisible();
  await page.screenshot({ path: 'artifacts/lead-engine-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Global navigation' })).toBeVisible();
});
