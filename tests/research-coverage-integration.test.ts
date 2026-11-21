import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, scoped, sql, rows, type Database } from '@businessos/db';
import {
  DEFAULT_SEARCH,
  ResearchSettings,
  DatasetRecord,
  type ResearchSettings as Settings,
} from '@businessos/core';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { CoverageService } from '../apps/server/src/enrichment/coverage-service';
import { runEnrichmentBatch, enrichmentGrants } from '../apps/server/src/enrichment/engine';
import { processResearchStages } from '../apps/server/src/enrichment/research-workflow';
import { fixtureEnrichmentRuntime } from '../apps/server/src/enrichment/test-fixtures';
import { extractResearch } from '@businessos/providers';
let db: Database,
  service: EnrichmentService,
  coverage: CoverageService,
  location: {
    id: string;
    company_id: string;
    name: string;
    address: string;
    city: string;
    state: string;
    website: string | null;
    phone: string | null;
    is_example: boolean;
  },
  ids: string[];
beforeAll(async () => {
  db = await connectDatabase({ memory: true, mode: 'portable' });
  await migrate(db);
  await seed(db);
  service = new EnrichmentService(db);
  coverage = new CoverageService(db);
  const discovery = new BusinessService(db),
    job = await discovery.createJob('local-admin', 'dizzle', DEFAULT_SEARCH, randomUUID());
  await runDiscoveryJob(db, 'dizzle', job.id, 0);
  ids = (await discovery.results('local-admin', 'dizzle', job.id)).map((l) => l.id);
  [location] = await scoped(db, 'dizzle', (tx) =>
    rows<typeof location>(
      tx,
      sql`SELECT * FROM store_locations WHERE workspace_id='dizzle' AND id=${ids[0]}`,
    ),
  );
});
afterAll(async () => {
  await db.close();
});
const payload = (provider = 'identity', email = 'store@coverage.example') => ({
  provider,
  sourceName: 'EXAMPLE permitted public export',
  sourceUrl: 'https://registry.example/',
  license: 'EXAMPLE controlled dataset permission',
  accessReviewed: true,
  format: 'json',
  content: JSON.stringify([
    {
      id: 'row-' + provider,
      legalName: 'EXAMPLE Legal Entity LLC',
      entityId: 'EXAMPLE-001',
      tradeNames: [location.name],
      address: location.address,
      city: location.city,
      state: location.state,
      website: location.website,
      phone: location.phone,
      email,
      sourceUrl: 'https://registry.example/row',
      observedAt: '2026-11-21T00:00:00Z',
      isExample: true,
      people: [
        {
          name: 'Sam Example',
          role: 'owner',
          email: 'sam@coverage.example',
          evidence: 'Sam Example explicitly documented as business owner.',
        },
        {
          name: 'Buyer Example',
          role: 'buyer',
          email: null,
          evidence: 'Buyer Example explicitly documented as purchasing manager.',
        },
        {
          name: 'Agent Example',
          role: 'registered_agent',
          email: null,
          evidence: 'Agent Example is the registered agent, with no ownership statement.',
        },
      ],
    },
  ]),
});
async function settings(change: Partial<Settings> = {}) {
  const current = await coverage.settings('local-admin', 'dizzle');
  await coverage.configure('local-admin', 'dizzle', {
    revision: current.revision,
    settings: { ...current.settings, ...change },
  });
}
it('persists workspace-specific settings with revision checks and immutable paid-call denial', async () => {
  const first = await coverage.settings('local-admin', 'dizzle');
  await settings({ enabled: ['identity', 'directory', 'verification'] });
  expect((await coverage.settings('local-admin', 'dizzle')).settings.enabled).toContain('identity');
  expect((await coverage.settings('local-admin', 'cheddr')).revision).toBe(0);
  await expect(
    coverage.configure('local-admin', 'dizzle', {
      revision: first.revision,
      settings: first.settings,
    }),
  ).rejects.toThrow('changed');
  const current = await coverage.settings('local-admin', 'dizzle');
  await expect(
    coverage.configure('local-admin', 'dizzle', {
      revision: current.revision,
      settings: { ...current.settings, enabled: ['openmart'] },
    }),
  ).rejects.toThrow('disabled');
  await expect(coverage.import('unknown', 'dizzle', payload())).rejects.toThrow('permission');
});
it('imports idempotently, matches legal/DBA identity and retains registered agents separately', async () => {
  const a = await coverage.import('local-admin', 'dizzle', payload()),
    b = await coverage.import('local-admin', 'dizzle', payload());
  expect(a.id).toBe(b.id);
  expect(b.cached).toBe(true);
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [location.id], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const lead = (await service.snapshot('local-admin', 'dizzle')).leads.find(
    (l) => l.id === location.id,
  )!;
  expect(lead.people).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'Sam Example', role: 'owner' }),
      expect.objectContaining({ name: 'Agent Example', role: 'registered_agent' }),
    ]),
  );
  expect(lead.emails.some((e) => e.email === 'store@coverage.example')).toBe(true);
  const report = await coverage.report('local-admin', 'dizzle', location.id);
  expect(report.entities.some((e) => e.decision === 'matched')).toBe(true);
  expect(report.entities[0].record).toMatchObject({ legalName: 'EXAMPLE Legal Entity LLC' });
  expect(lead.fields.owner.state).toBe('research_complete');
  expect(lead.fields.owner_email.state).not.toBe('research_exhausted');
});
it('counts the same email once across providers and keeps useful-source attribution idempotent', async () => {
  await coverage.import('local-admin', 'dizzle', payload('directory'));
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [location.id], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const counted = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT * FROM research_contact_contributions WHERE workspace_id='dizzle' AND kind='email' AND normalized_value='store@coverage.example'`,
    ),
  );
  expect(counted).toHaveLength(1);
  const report = await coverage.report('local-admin', 'dizzle');
  expect(report.performance.filter((p) => p.provider === 'directory')[0].unique_contacts).toBe(0);
});
it('retains generic emails without stopping missing owner/buyer fields and exposes configuration gaps', async () => {
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [ids[1]], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const lead = (await service.snapshot('local-admin', 'dizzle')).leads.find(
    (l) => l.id === ids[1],
  )!;
  expect(lead.fields.owner.state).not.toBe('research_exhausted');
  expect([
    'awaiting_provider_configuration',
    'additional_sources_available',
    'source_access_blocked',
  ]).toContain(lead.fields.owner.state);
});
it('keeps false matches for review and prevents cross-workspace dataset leakage', async () => {
  const imported = JSON.parse(payload().content);
  imported[0].id = 'wrong-location';
  imported[0].address = '999 Other Branch';
  await coverage.import('local-admin', 'dizzle', {
    ...payload(),
    content: JSON.stringify(imported),
  });
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [location.id], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const report = await coverage.report('local-admin', 'dizzle', location.id);
  const review = report.entities.find((e) => (e.record as { id: string }).id === 'wrong-location')!;
  expect(review.decision).toBe('review');
  await coverage.reviewLink('local-admin', 'dizzle', {
    id: review.id,
    decision: 'rejected',
    note: 'EXAMPLE different physical branch.',
  });
  expect((await coverage.report('local-admin', 'cheddr')).entities).toHaveLength(0);
  await expect(
    coverage.reviewLink('local-admin', 'cheddr', {
      id: review.id,
      decision: 'matched',
      note: 'Wrong workspace',
    }),
  ).rejects.toThrow('not found');
});
it('caches search queries, fetches supporting pages, and rejects snippet-only identities', async () => {
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [ids[2]], mode: 'all' },
    randomUUID(),
  );
  const [job] = await scoped(db, 'dizzle', (tx) =>
    rows<{ id: string }>(
      tx,
      sql`SELECT id FROM enrichment_jobs WHERE workspace_id='dizzle' AND batch_id=${batch.id}`,
    ),
  );
  const [target] = await scoped(db, 'dizzle', (tx) =>
    rows<typeof location>(
      tx,
      sql`SELECT * FROM store_locations WHERE workspace_id='dizzle' AND id=${ids[2]}`,
    ),
  );
  let searches = 0,
    pages = 0;
  const config = ResearchSettings.parse({ enabled: ['search'], maxSearches: 2, maxResults: 2 }),
    context = {
      db,
      workspaceId: 'dizzle',
      jobId: job.id,
      location: target,
      signal: AbortSignal.timeout(10000),
      settings: config,
      active: async () => {},
      grant: (agent: string, tool: string) => enrichmentGrants(db, 'dizzle', agent, tool),
      beforeRequest: async () => {},
      fixtures: true,
      search: {
        search: async () => {
          searches++;
          return [
            {
              url: 'https://announcements.example/right',
              title: 'EXAMPLE search hint',
              snippet: 'Unsupported owner Suggested Person',
            },
            {
              url: 'https://announcements.example/wrong',
              title: 'EXAMPLE other business',
              snippet: 'Wrong Person owns it',
            },
          ];
        },
      },
      website: async (options: { website: string }) => {
        pages++;
        const html = options.website.endsWith('/right')
          ? `<body>${target.name} ${target.address} ${target.city} ${target.state} ${target.phone ?? ''}. <a href="mailto:supported@coverage.example">Published contact</a></body>`
          : '<body>Wrong Business Raleigh NC. Wrong Person - Owner.</body>';
        return {
          pages: [extractResearch(html, options.website)],
          requests: 0,
          limited: false,
          remaining: [],
        };
      },
    };
  await processResearchStages(['search'], context);
  await processResearchStages(['search'], context);
  expect(searches).toBe(2);
  expect(pages).toBe(2);
  const lead = (await service.snapshot('local-admin', 'dizzle')).leads.find(
    (l) => l.id === target.id,
  )!;
  expect(lead.emails.some((e) => e.email === 'supported@coverage.example')).toBe(true);
  expect(lead.people.some((p) => p.name === 'Suggested Person' || p.name === 'Wrong Person')).toBe(
    false,
  );
});
it('retains structured site diagnostics and recovers stopped provider work without duplicate records', async () => {
  await settings({ enabled: ['website', 'identity', 'verification'] });
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [ids[3]], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  const runtime = fixtureEnrichmentRuntime();
  let interrupted = true;
  const original = runtime.website;
  runtime.website = async (options) => {
    if (interrupted) {
      interrupted = false;
      throw new Error('EXAMPLE transient provider failure');
    }
    return original(options);
  };
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  await service.command('local-admin', 'dizzle', batch.id, 'retry');
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  const report = await coverage.report('local-admin', 'dizzle');
  expect(report.sites.some((s) => s.location_id === ids[3])).toBe(true);
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.done,
  ).toBe(1);
});
it('runs the same identity pipeline in a second state without claiming live coverage', async () => {
  const [target] = await scoped(db, 'dizzle', (tx) =>
    rows<typeof location>(
      tx,
      sql`UPDATE store_locations SET state='CA',city='San Diego',website='https://ca.example/' WHERE workspace_id='dizzle' AND id=${ids[4]} RETURNING *`,
    ),
  );
  const row = DatasetRecord.parse({
    ...JSON.parse(payload().content)[0],
    id: 'CA-row',
    legalName: target.name,
    tradeNames: [],
    address: target.address,
    city: target.city,
    state: 'CA',
    phone: target.phone,
    website: target.website,
  });
  await coverage.import('local-admin', 'dizzle', { ...payload(), content: JSON.stringify([row]) });
  await settings({ enabled: ['identity', 'verification'] });
  const batch = await service.create(
    'local-admin',
    'dizzle',
    { locationIds: [target.id], mode: 'all', fullResearch: true },
    randomUUID(),
  );
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  expect(
    (await service.snapshot('local-admin', 'dizzle', { state: 'CA' })).leads
      .find((l) => l.id === target.id)
      ?.people.some((p) => p.role === 'owner'),
  ).toBe(true);
});

it('continues a configured public-data source after an independent website transport failure', async () => {
  const [target] = await scoped(db, 'dizzle', (tx) =>
    rows<typeof location>(
      tx,
      sql`UPDATE store_locations SET website='https://fallback.example/' WHERE workspace_id='dizzle' AND id=${ids[6]} RETURNING *`,
    ),
  );
  const row = {
    ...JSON.parse(payload('directory').content)[0],
    id: 'EXAMPLE-website-failure-fallback',
    legalName: target.name,
    tradeNames: [],
    address: target.address,
    city: target.city,
    state: target.state,
    website: target.website,
    phone: target.phone,
    email: 'fallback@coverage.example',
    people: [],
  };
  await coverage.import('local-admin', 'dizzle', {
    ...payload('directory'),
    content: JSON.stringify([row]),
  });
  await settings({ enabled: ['website', 'directory', 'verification'] });
  const batch = await service.create(
    'local-admin',
    'dizzle',
    {
      locationIds: [target.id],
      mode: 'all',
      fullResearch: true,
    },
    randomUUID(),
  );
  const runtime = fixtureEnrichmentRuntime();
  runtime.website = async () => {
    throw new Error('EXAMPLE website transport unavailable');
  };
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  const snapshot = await service.snapshot('local-admin', 'dizzle');
  expect(snapshot.jobs.find((j) => j.id === batch.id)?.done).toBe(1);
  expect(
    snapshot.leads
      .find((l) => l.id === target.id)
      ?.emails.some((e) => e.email === 'fallback@coverage.example'),
  ).toBe(true);
  const runs = await scoped(db, 'dizzle', (tx) =>
    rows<{ provider: string; state: string }>(
      tx,
      sql`SELECT r.provider,r.state FROM research_provider_runs r JOIN enrichment_jobs j ON j.id=r.job_id AND j.workspace_id=r.workspace_id WHERE r.workspace_id='dizzle' AND j.batch_id=${batch.id}`,
    ),
  );
  expect(runs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ provider: 'website', state: 'failed' }),
      expect.objectContaining({ provider: 'directory', state: 'success' }),
    ]),
  );
});
