import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('explains partial CBD discovery, category review evidence and zero-match limitations', async ({
  page,
}) => {
  test.setTimeout(60000);
  const response = await page.request.get('/api/workspaces/dizzle/snapshot');
  const snapshot = await response.json();
  const id = 'EXAMPLE-cbd-coverage-ui';
  const job = {
    id,
    workspaceId: 'dizzle',
    name: 'EXAMPLE CBD partial coverage',
    state: 'completed',
    config: {
      name: 'EXAMPLE CBD partial coverage',
      scope: 'city',
      city: 'Las Vegas',
      states: ['NV'],
      categories: ['CBD stores'],
      sources: ['overture', 'osm'],
      mode: 'research',
      options: {},
      radiusMiles: 25,
    },
    checkpoint: 6,
    progress: 100,
    attempts: 1,
    recordsFound: 1,
    duplicates: 0,
    error: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    coveragePartial: true,
    warnings: ['osm: Source returned HTTP 502.'],
    sourceStats: [
      {
        sourceId: 'overture',
        state: 'completed',
        requests: 1,
        listings: 1,
        inserted: 1,
        matched: 0,
        reviewCount: 0,
        errorCount: 0,
        rejected: 0,
        elapsedMs: 1,
        coveragePartial: false,
        lastError: null,
        costCents: 0,
        release: 'EXAMPLE',
      },
      {
        sourceId: 'osm',
        state: 'partial',
        requests: 1,
        listings: 0,
        inserted: 0,
        matched: 0,
        reviewCount: 0,
        errorCount: 1,
        rejected: 0,
        elapsedMs: 1,
        coveragePartial: true,
        lastError: 'Source returned HTTP 502.',
        costCents: 0,
        release: null,
      },
    ],
  };
  const lead = {
    id: 'EXAMPLE-cbd-lead',
    workspaceId: 'dizzle',
    name: 'EXAMPLE Vapery + CBD',
    address: '100 Example Avenue',
    city: 'Las Vegas',
    state: 'NV',
    zip: '00000',
    category: 'CBD stores',
    website: 'https://cbd.example/',
    phone: null,
    email: null,
    isExample: true,
    storeFit: 50,
    contactConfidence: 0,
    researchStatus: 'simulated',
    reasons: ['EXAMPLE unverified category candidate'],
    sourceUrl: 'https://overture.example/record',
    sourcesChecked: ['overture'],
    createdAt: new Date().toISOString(),
    dataOrigin: 'mock',
    sourceEvidence: [
      {
        sourceId: 'overture',
        externalId: 'EXAMPLE-cbd',
        sourceUrl: 'https://overture.example/record',
        license: 'EXAMPLE synthetic fixture',
        observedAt: new Date().toISOString(),
        categoryMatch: {
          category: 'CBD stores',
          basis: 'business_name',
          reviewRequired: true,
          matchedValues: ['EXAMPLE Vapery + CBD'],
        },
      },
    ],
  };
  let results = [lead];
  await page.route('**/api/workspaces/dizzle/snapshot', (route) =>
    route.fulfill({ json: { ...snapshot, jobs: [job], leads: results } }),
  );
  await page.route(`**/api/workspaces/dizzle/results?jobId=${id}`, (route) =>
    route.fulfill({ json: results }),
  );
  await page.goto('/workflows');
  await expect(page.locator('.job-progress .status')).toHaveText('Completed — partial coverage');
  await expect(page.locator('.job-progress')).toContainText('City limits only');
  await expect(page.locator('.job-progress')).toContainText('Source returned HTTP 502.');
  await page.getByRole('link', { name: 'View results', exact: true }).click();
  await expect(page.locator('tbody')).toContainText('Category needs review');
  await page.locator('.company-cell').first().click();
  await expect(page.getByRole('dialog')).toContainText('Product inventory has not been verified.');
  await page.getByRole('button', { name: 'Close lead details' }).click();
  job.recordsFound = 0;
  results = [];
  await page.goto('/workflows');
  await expect(page.locator('.job-progress')).toContainText('No matching businesses returned', {
    timeout: 15000,
  });
  await expect(page.locator('.job-progress')).toContainText(
    'does not establish that no such businesses exist',
  );
  await page.getByRole('link', { name: 'View results', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('/workspaces/dizzle/leads\\?jobId=' + id + '$'));
  await expect(page.getByText('No matching businesses returned', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/cbd-partial-coverage.png', fullPage: true });
});

test('configures research sources, imports permitted fixture data and runs the full waterfall', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
  await page.getByRole('checkbox', { name: 'OpenStreetMap', exact: true }).check();
  const name = 'EXAMPLE Phase 4 ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  await expect(page.locator('.job-progress')).toContainText(name);
  await expect(page.locator('.job-progress .status')).toHaveText('completed', { timeout: 30000 });
  await page.getByRole('link', { name: 'View results' }).click();
  await page.getByRole('link', { name: 'Research contacts', exact: true }).click();
  await expect(page.locator('.research-table tbody tr')).toHaveCount(1);
  const url = new URL(page.url()),
    jobId = url.searchParams.get('jobId')!,
    results = await (
      await page.request.get('/api/workspaces/dizzle/results?jobId=' + jobId)
    ).json();
  const lead = results[0];
  await page.locator('summary').filter({ hasText: 'Configure research waterfall' }).click();
  await expect(page.getByLabel('Enable Openmart', { exact: true })).toBeDisabled();
  await page.getByLabel('Maximum requests per job', { exact: true }).fill('250');
  const earlier = page.getByLabel('Move Business registration records earlier', { exact: true });
  if (await earlier.isDisabled())
    await page.getByLabel('Move Business registration records later', { exact: true }).click();
  await earlier.click();
  await page.getByRole('button', { name: 'Save Research Sources', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Workspace research settings saved.');
  await page.getByText('Import permitted business datasets', { exact: true }).click();
  await page.getByLabel('Dataset source name').fill('EXAMPLE Phase 4 official fixture');
  await page.getByLabel('Dataset source URL').fill('https://registry.example/');
  await page.getByLabel('Dataset license').fill('EXAMPLE controlled browser fixture');
  await page.getByLabel('Research dataset content').fill(
    JSON.stringify([
      {
        id: 'EXAMPLE-phase4-' + Date.now(),
        legalName: lead.name,
        entityId: 'EXAMPLE-ENTITY',
        tradeNames: [],
        address: lead.address,
        city: lead.city,
        state: lead.state,
        website: lead.website,
        phone: lead.phone,
        email: 'coverage@fixture.example',
        sourceUrl: 'https://registry.example/record',
        observedAt: new Date().toISOString(),
        isExample: true,
        people: [
          {
            name: 'Pat Example',
            role: 'owner',
            email: 'pat@fixture.example',
            evidence: 'EXAMPLE documented business owner fixture.',
          },
        ],
      },
    ]),
  );
  await page.getByLabel('Dataset access reviewed').check();
  await page.getByRole('button', { name: 'Import Dataset', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Dataset imported.');
  await page.getByLabel('Select this contact page').check();
  await page.getByRole('button', { name: 'Run Full Enrichment', exact: true }).click();
  await expect(page.locator('.research-jobs .research-job').first()).toContainText('1 / 1', {
    timeout: 30000,
  });
  await expect(page.locator('.research-table')).toContainText('coverage@fixture.example');
  await expect(page.locator('.research-table')).toContainText('Pat Example');
  await page.getByRole('button', { name: 'Refresh coverage', exact: true }).click();
  await page.getByText('Field-level research report', { exact: true }).click();
  await expect(page.locator('.field-report').filter({ hasText: lead.name }).first()).toContainText(
    'awaiting provider configuration',
  );
  await page.getByText('Legal entity and association review', { exact: true }).click();
  await expect(page.locator('.research-coverage')).toContainText('EXAMPLE-ENTITY');
  await page.screenshot({ path: 'artifacts/phase4-research-sources.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'artifacts/phase4-research-mobile.png', fullPage: true });
});

test('enriches selected leads, reviews source evidence and exports contact research', async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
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
  await page
    .locator('.research-table-scroll')
    .first()
    .evaluate((el) => {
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
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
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
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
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
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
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
  await page.getByLabel('Workflow mode', { exact: true }).selectOption('discovery_only');
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  await expect(page.getByRole('heading', { name: 'Find your next opportunity.' })).toBeVisible();
  await page.screenshot({ path: 'artifacts/lead-engine-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await expect(page.getByRole('navigation', { name: 'Global navigation' })).toBeVisible();
});

test('starts discovery and automatic enrichment with one search action and exposes backfill controls', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/workspaces/dizzle/lead-engine');
  await expect(page.getByLabel('Workflow mode', { exact: true })).toHaveValue(
    'discovery_enrichment',
  );
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  await page.getByLabel('Research EXAMPLE results only (simulation)', { exact: true }).check();
  const name = 'EXAMPLE unified browser ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  const parent = page.locator('.pipeline-card').filter({ hasText: name });
  await expect(parent).toBeVisible();
  await expect(parent.locator('.status')).toHaveText(
    /awaiting review|partially completed|research completed/,
    { timeout: 60000 },
  );
  await expect(parent).toContainText('EXAMPLE simulation');
  await expect(parent).toContainText('Businesses researched');
  await parent.getByRole('button', { name: 'View research gaps', exact: true }).click();
  await expect(page.locator('.pipeline-detail')).toContainText('EXAMPLE');
  await parent.getByRole('link', { name: 'Contacts and source evidence', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Build a clearer contact picture.' }),
  ).toBeVisible();
  await expect(page.locator('.research-table tbody')).toContainText('EXAMPLE');
  await page.getByText('Enrich Existing Leads', { exact: true }).click();
  await expect(page.getByLabel('Existing lead selection', { exact: true })).toHaveValue('all');
  await expect(
    page.getByLabel('Research EXAMPLE records only (simulation; excludes real records)', {
      exact: true,
    }),
  ).not.toBeChecked();
  const backfillResponse = page.waitForResponse(
    (r) =>
      r.url().endsWith('/workspaces/dizzle/research-workflows') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Existing Lead Enrichment', exact: true }).click();
  const backfill = await (await backfillResponse).json();
  await expect
    .poll(async () => {
      const response = await page.request.get(
        '/api/workspaces/dizzle/research-workflow-detail?jobId=' + backfill.id,
      );
      return (await response.json()).job.state;
    })
    .toBe('partially_completed');
  const detail = await (
    await page.request.get('/api/workspaces/dizzle/research-workflow-detail?jobId=' + backfill.id)
  ).json();
  expect(detail.leads).toHaveLength(0);
  expect(detail.job.counts.examples_skipped).toBeGreaterThan(0);
  await page.screenshot({ path: 'artifacts/unified-enrichment.png', fullPage: true });
});

test('reviews a website correction, queues missing-field recovery and keeps paid preparation disabled', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto('/workspaces/dizzle/lead-engine');
  await page.getByRole('checkbox', { name: 'Example directory', exact: true }).check();
  await page.getByLabel('Research EXAMPLE results only (simulation)', { exact: true }).check();
  const name = 'EXAMPLE recovery browser ' + Date.now();
  await page.getByLabel('Search name', { exact: true }).fill(name);
  const created = page.waitForResponse(
    (r) => r.url().endsWith('/workspaces/dizzle/jobs') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start Search', exact: true }).click();
  const job = await (await created).json();
  const parent = page.locator('.pipeline-card').filter({ hasText: name });
  await expect(parent.locator('.status')).toHaveText(
    /awaiting review|partially completed|research completed/,
    { timeout: 60000 },
  );
  await parent.getByRole('link', { name: 'Contacts and source evidence', exact: true }).click();
  const results = await (
      await page.request.get('/api/workspaces/dizzle/results?jobId=' + job.id)
    ).json(),
    lead = results[0];
  await page.getByText('Contact recovery & review', { exact: true }).click();
  await page.getByLabel('Show EXAMPLE reviews', { exact: true }).check();
  await page.getByText('Propose a lead correction', { exact: true }).click();
  await page.getByLabel('Business to review', { exact: true }).selectOption(lead.id);
  await page
    .getByLabel('Proposed correction value', { exact: true })
    .fill('https://approved-browser.example/');
  await page
    .getByLabel('Correction supporting source', { exact: true })
    .fill('https://registry.example/browser-proof');
  await page
    .getByLabel('Correction evidence note', { exact: true })
    .fill('EXAMPLE proposed official website with independent business evidence.');
  const proposed = page.waitForResponse(
    (r) => r.url().endsWith('/workspaces/dizzle/lead-reviews') && r.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Save correction proposal', exact: true }).click();
  const review = await (await proposed).json();
  const card = page.locator('[data-review-id="' + review.id + '"]');
  await expect(card).toContainText('https://approved-browser.example/');
  await page.getByLabel('Access review for ' + review.id, { exact: true }).check();
  await page
    .getByLabel('Review decision note for ' + review.id, { exact: true })
    .fill('EXAMPLE business association and permitted access reviewed.');
  const decided = page.waitForResponse((r) =>
    r.url().endsWith('/workspaces/dizzle/lead-review-decision'),
  );
  await card.getByRole('button', { name: 'Approve correction & retry', exact: true }).click();
  const decision = await (await decided).json();
  expect(decision.parentId).toBeTruthy();
  await expect(page.getByRole('status')).toContainText('queued automatically');
  await expect
    .poll(async () => {
      const records = await (
        await page.request.get('/api/workspaces/dizzle/results?jobId=' + job.id)
      ).json();
      return records.find((l: { id: string }) => l.id === lead.id).website;
    })
    .toBe('https://approved-browser.example/');
  await page.getByLabel('Select ' + lead.name, { exact: true }).check();
  const retry = page.waitForResponse((r) => r.url().endsWith('/workspaces/dizzle/retry-missing'));
  await page.getByRole('button', { name: /Retry Missing Fields/ }).click();
  expect((await (await retry).json()).parentIds).toHaveLength(1);
  await page.getByText('Prepare optional enrichment providers', { exact: true }).click();
  await page.getByLabel('Prepared provider', { exact: true }).selectOption('openmart');
  await page.getByLabel('Prepared job budget (cents)', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Save provider preparation', exact: true }).click();
  await expect(
    page.getByText('Preparation saved. Live execution remains disabled.', { exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: 'artifacts/contact-recovery-review.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('keeps live research blocked without credentials and exposes official-source controls', async ({
  page,
}) => {
  await page.goto('/workspaces/dizzle/enrichment');
  await page.getByText('Live research providers & approvals', { exact: true }).click();
  const panel = page
    .locator('details')
    .filter({
      has: page.locator('summary').filter({ hasText: 'Live research providers & approvals' }),
    })
    .first();
  await expect(panel).toContainText('BLOCKED BY CONFIG');
  await page.getByLabel('Live provider request limit', { exact: true }).fill('10');
  await page.getByLabel('Live provider budget (cents)', { exact: true }).fill('0');
  await page.getByLabel('Live provider quoted request cents', { exact: true }).fill('0');
  await page.getByLabel('Live provider quota units', { exact: true }).fill('1');
  await panel
    .getByRole('checkbox', {
      name: 'I reviewed API access terms and the provider quote/credit units.',
      exact: true,
    })
    .check();
  await expect(page.getByLabel('Enable live research provider', { exact: true })).not.toBeChecked();
  await page.getByRole('button', { name: 'Save live provider settings', exact: true }).click();
  await expect(panel).toContainText('Provider settings saved.');
  await page.getByRole('button', { name: 'Test Connection', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('absent');
  await page.getByText('Approve a bounded metered pilot', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Approve metered pilot', exact: true }),
  ).toBeDisabled();
  const status = await (await page.request.get('/api/workspaces/dizzle/metered-providers')).json();
  expect(status.usage).toHaveLength(0);
  expect(
    status.providers.find((p: { provider: string }) => p.provider === 'search').settings.enabled,
  ).toBe(false);
  expect(
    status.providers.find((p: { provider: string }) => p.provider === 'search').settings,
  ).toMatchObject({
    budget_cents: 0,
    quoted_request_cents: 0,
    quota_units_per_request: 1,
  });
  await page.getByText('Nevada & North Carolina official records', { exact: true }).click();
  await page.getByLabel('Official state source', { exact: true }).selectOption('nc-sos-authorized');
  await expect(page.getByLabel('NC official source URL', { exact: true })).toBeVisible();
  await expect(page.getByLabel('NC column registeredAgent', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/live-research-admin.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
