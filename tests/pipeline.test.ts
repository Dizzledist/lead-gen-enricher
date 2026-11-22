import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, scoped, sql, rows, type Database } from '@businessos/db';
import { DEFAULT_SEARCH, PipelineOptions } from '@businessos/core';
import { parseSerpApiResults } from '@businessos/providers';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { PipelineService, reconcilePipelines } from '../apps/server/src/pipeline/service';
import { pendingEnrichment, runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { fixtureDiscoveryRuntime, fixtureRecord } from '../apps/server/src/discovery/test-fixtures';
import { fixtureEnrichmentRuntime } from '../apps/server/src/enrichment/test-fixtures';
let db: Database,
  sequence = 10;
beforeAll(async () => {
  db = await connectDatabase({ mode: 'portable', memory: true });
  await migrate(db);
  await seed(db);
});
afterAll(async () => {
  await db.close();
});
function fixture() {
  const runtime = fixtureDiscoveryRuntime(),
    n = ++sequence,
    record = {
      ...fixtureRecord('overture', 'pipeline-' + n),
      name: 'EXAMPLE Pipeline ' + n,
      address: n + ' Example Avenue',
      latitude: 35.1 + n * 0.001,
    };
  runtime.adapters.overture = {
    id: 'overture',
    discoverPage: async () => ({
      records: [record],
      cursor: null,
      done: true,
      requests: 1,
      scanned: 1,
      rejected: 0,
      warnings: [],
    }),
  };
  return { runtime, record };
}
async function search(
  database: Database = db,
  options: Partial<PipelineOptions> = {},
  f = fixture(),
) {
  const config = {
    ...DEFAULT_SEARCH,
    name: 'EXAMPLE unified ' + randomUUID(),
    sources: ['overture'],
    workflowMode: 'discovery_enrichment',
    enrichment: PipelineOptions.parse({
      ...options,
      includeExamples: options.includeExamples ?? true,
    }),
  };
  const service = new BusinessService(database, f.runtime),
    job = await service.createJob('local-admin', 'dizzle', config, randomUUID());
  await runDiscoveryJob(database, 'dizzle', job.id, 0, f.runtime);
  await reconcilePipelines(database);
  const parent = (await new PipelineService(database).list('local-admin', 'dizzle')).find(
    (p) => p.discovery_job_id === job.id,
  )!;
  return { job, parent, f, service, config };
}
async function drain(id: string, runtime = fixtureEnrichmentRuntime(), database: Database = db) {
  for (let i = 0; i < 12; i++) {
    await reconcilePipelines(database);
    for (const b of await pendingEnrichment(database))
      await runEnrichmentBatch(database, b.workspaceId, b.id, runtime);
    await reconcilePipelines(database);
    const parent = (await new PipelineService(database).list('local-admin', 'dizzle')).find(
      (p) => p.id === id,
    )!;
    if (
      [
        'research_completed',
        'partially_completed',
        'awaiting_review',
        'failed',
        'cancelled',
      ].includes(parent.state)
    )
      return parent;
  }
  throw new Error('Controlled pipeline did not finish.');
}
async function targets(id: string, database: Database = db) {
  return scoped(database, 'dizzle', (tx) =>
    rows<{ location_id: string; enrichment_job_id: string; batch_id: string; reused: boolean }>(
      tx,
      sql`SELECT * FROM lead_research_targets WHERE workspace_id='dizzle' AND parent_id=${id}`,
    ),
  );
}
it('automatically hands discovery to existing enrichment workers and retains source evidence and gaps', async () => {
  const { parent, job } = await search();
  const result = await drain(parent.id);
  expect(result.counts).toMatchObject({
    discovered: 1,
    eligible: 1,
    enriched: 1,
    unconfigured_sources: 3,
    research_failures: 0,
  });
  expect(['awaiting_review', 'partially_completed']).toContain(result.state);
  expect(
    (await new BusinessService(db).results('local-admin', 'dizzle', job.id))[0].sourceEvidence?.[0]
      .sourceUrl,
  ).toContain('.example');
  expect(
    (await new PipelineService(db).detail('local-admin', 'dizzle', parent.id)).leads,
  ).toHaveLength(1);
  expect(
    (await new EnrichmentService(db).snapshot('local-admin', 'dizzle')).leads.some((l) =>
      l.people.some((p) => p.name === 'Alex Example'),
    ),
  ).toBe(true);
  const approvals = await new BusinessService(db).approvals('local-admin', 'dizzle');
  expect(approvals).toHaveLength(0);
});
it('reuses identical research across duplicate discovery without creating extra enrichment jobs', async () => {
  const first = await search();
  await drain(first.parent.id);
  const before = await targets(first.parent.id);
  const duplicate = await search(db, {}, first.f);
  const second = await drain(duplicate.parent.id);
  const after = await targets(second.id);
  expect(after[0].enrichment_job_id).toBe(before[0].enrichment_job_id);
  expect(after[0].reused).toBe(true);
  expect(second.counts.reused).toBe(1);
  expect(second.requests).toBe(0);
  expect((await duplicate.service.results('local-admin', 'dizzle', duplicate.job.id))[0].id).toBe(
    before[0].location_id,
  );
});
it('excludes examples and saved customers from real lead batches by default', async () => {
  const f = fixture(),
    request = {
      ...DEFAULT_SEARCH,
      sources: ['overture'],
      workflowMode: 'discovery_enrichment',
      enrichment: PipelineOptions.parse({}),
    };
  const service = new BusinessService(db, f.runtime),
    job = await service.createJob('local-admin', 'dizzle', request, randomUUID());
  await runDiscoveryJob(db, 'dizzle', job.id, 0, f.runtime);
  await reconcilePipelines(db);
  const p = (await new PipelineService(db).list('local-admin', 'dizzle')).find(
    (p) => p.discovery_job_id === job.id,
  )!;
  expect(p.counts.examples_skipped).toBe(1);
  expect(await targets(p.id)).toHaveLength(0);
  const customer = await search();
  const [t] = await targets(customer.parent.id);
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE companies SET is_customer=true WHERE workspace_id='dizzle' AND id=(SELECT company_id FROM store_locations WHERE workspace_id='dizzle' AND id=${t.location_id})`,
    ),
  );
  const backfill = await new PipelineService(db).createBackfill(
    'local-admin',
    'dizzle',
    { scope: 'selected', locationIds: [t.location_id], enrichment: { includeExamples: true } },
    randomUUID(),
  );
  await reconcilePipelines(db);
  expect(await targets(backfill.id)).toHaveLength(0);
  const stored = (await new PipelineService(db).list('local-admin', 'dizzle')).find(
    (p) => p.id === backfill.id,
  )!;
  expect(stored.counts.customers_skipped).toBe(1);
  await new PipelineService(db).command('local-admin', 'dizzle', customer.parent.id, 'cancel');
});
it('serializes handoff races and repeated coordinator passes', async () => {
  const p = await search();
  await Promise.all([reconcilePipelines(db), reconcilePipelines(db), reconcilePipelines(db)]);
  const t = await targets(p.parent.id);
  expect(t).toHaveLength(1);
  const [count] = await scoped(db, 'dizzle', (tx) =>
    rows<{ count: number }>(
      tx,
      sql`SELECT count(*)::int AS count FROM enrichment_jobs WHERE workspace_id='dizzle' AND batch_id=${t[0].batch_id}`,
    ),
  );
  expect(count.count).toBe(1);
  await drain(p.parent.id);
});
it('cancels pending children without discarding the discovered records', async () => {
  const p = await search(),
    t = await targets(p.parent.id);
  await new PipelineService(db).command('local-admin', 'dizzle', p.parent.id, 'cancel');
  const runtime = fixtureEnrichmentRuntime();
  let calls = 0;
  runtime.website = async () => {
    calls++;
    throw new Error('Should not run');
  };
  await runEnrichmentBatch(db, 'dizzle', t[0].batch_id, runtime);
  expect(calls).toBe(0);
  expect(
    (await new PipelineService(db).list('local-admin', 'dizzle')).find((j) => j.id === p.parent.id)
      ?.state,
  ).toBe('cancelled');
  expect(await p.service.results('local-admin', 'dizzle', p.job.id)).toHaveLength(1);
});
it('does not cancel work shared by another active parent', async () => {
  const a = await search(),
    b = await search(db, {}, a.f);
  await reconcilePipelines(db);
  const ta = await targets(a.parent.id),
    tb = await targets(b.parent.id);
  expect(ta[0].enrichment_job_id).toBe(tb[0].enrichment_job_id);
  await new PipelineService(db).command('local-admin', 'dizzle', a.parent.id, 'cancel');
  const finished = await drain(b.parent.id);
  expect(finished.counts.enriched).toBe(1);
  expect(
    (await new PipelineService(db).list('local-admin', 'dizzle')).find((p) => p.id === a.parent.id)
      ?.state,
  ).toBe('cancelled');
});
it('retries a failed child using its existing job and cached website checkpoints', async () => {
  const p = await search(),
    runtime = fixtureEnrichmentRuntime(),
    website = runtime.website,
    verify = runtime.verify;
  let calls = 0,
    fail = true;
  runtime.website = async (options) => {
    calls++;
    return website(options);
  };
  runtime.verify = async (...args) => {
    if (fail) throw new Error('EXAMPLE verification transport failure');
    return verify(...args);
  };
  const failed = await drain(p.parent.id, runtime);
  expect(failed.state).toBe('failed');
  const before = await targets(p.parent.id);
  fail = false;
  await new PipelineService(db).command('local-admin', 'dizzle', p.parent.id, 'retry');
  const retried = await drain(p.parent.id, runtime);
  expect(retried.counts.enriched).toBe(1);
  expect((await targets(p.parent.id))[0].enrichment_job_id).toBe(before[0].enrichment_job_id);
  expect(calls).toBe(1);
});
it('preserves manually reviewed contacts and reliable deliverability when reusing source inputs', async () => {
  const p = await search();
  await drain(p.parent.id);
  const [t] = await targets(p.parent.id);
  const [person] = await scoped(db, 'dizzle', (tx) =>
    rows<{ id: string }>(
      tx,
      sql`SELECT id FROM contacts WHERE workspace_id='dizzle' AND location_id=${t.location_id} AND name IS NOT NULL LIMIT 1`,
    ),
  );
  await new EnrichmentService(db).review('local-admin', 'dizzle', {
    locationId: t.location_id,
    entity: 'person',
    id: person.id,
    decision: 'confirmed',
    name: 'Reviewed Example',
    role: 'manager',
    note: 'EXAMPLE independently reviewed role correction.',
  });
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE contact_emails SET deliverability='deliverable',verified_at=now()-interval '10 days' WHERE workspace_id='dizzle' AND contact_id=${person.id}`,
    ),
  );
  const duplicate = await search(db, { maxPages: 3 }, p.f),
    runtime = fixtureEnrichmentRuntime();
  let websiteCalls = 0;
  runtime.website = async () => {
    websiteCalls++;
    throw new Error('Unnecessary source request');
  };
  await drain(duplicate.parent.id, runtime);
  expect(websiteCalls).toBe(0);
  const [email] = await scoped(db, 'dizzle', (tx) =>
    rows<{ deliverability: string }>(
      tx,
      sql`SELECT deliverability FROM contact_emails WHERE workspace_id='dizzle' AND contact_id=${person.id} LIMIT 1`,
    ),
  );
  expect(email.deliverability).toBe('deliverable');
  const [saved] = await scoped(db, 'dizzle', (tx) =>
    rows<{ name: string; role: string; review_status: string }>(
      tx,
      sql`SELECT name,role,review_status FROM contacts WHERE workspace_id='dizzle' AND id=${person.id}`,
    ),
  );
  expect(saved).toMatchObject({
    name: 'Reviewed Example',
    role: 'manager',
    review_status: 'confirmed',
  });
});
it('checks membership, workspace ownership, idempotency and disabled outreach at the service boundary', async () => {
  const p = await search();
  const service = new PipelineService(db);
  expect(await service.list('local-admin', 'cheddr')).toHaveLength(0);
  await expect(service.detail('local-admin', 'cheddr', p.parent.id)).rejects.toThrow('not found');
  await expect(service.createBackfill('unknown', 'dizzle', {}, randomUUID())).rejects.toThrow(
    'permission',
  );
  const [t] = await targets(p.parent.id);
  await expect(
    service.createBackfill(
      'local-admin',
      'cheddr',
      { scope: 'selected', locationIds: [t.location_id] },
      randomUUID(),
    ),
  ).rejects.toThrow('unavailable');
  const key = randomUUID(),
    request = {
      scope: 'selected',
      locationIds: [t.location_id],
      enrichment: { includeExamples: true },
    };
  const a = await service.createBackfill('local-admin', 'dizzle', request, key),
    b = await service.createBackfill('local-admin', 'dizzle', request, key);
  expect(a.id).toBe(b.id);
  await expect(
    service.createBackfill(
      'local-admin',
      'dizzle',
      { ...request, enrichment: { includeExamples: true, maxPages: 3 } },
      key,
    ),
  ).rejects.toThrow('another');
  await expect(
    new BusinessService(db).createJob(
      'local-admin',
      'dizzle',
      { ...DEFAULT_SEARCH, workflowMode: 'outreach_preparation' },
      randomUUID(),
    ),
  ).rejects.toThrow('Outreach');
  await expect(
    service.createBackfill(
      'local-admin',
      'dizzle',
      { enrichment: { providers: ['search'] } },
      randomUUID(),
    ),
  ).rejects.toThrow('disabled');
  await drain(p.parent.id);
});
it('recovers a persisted parent and queued handoff after closing and reopening portable storage', async () => {
  const path = '.data/test-unified-' + randomUUID();
  let persistent = await connectDatabase({ mode: 'portable', dataDir: path });
  await migrate(persistent);
  await seed(persistent);
  const p = await search(persistent),
    before = await targets(p.parent.id, persistent);
  await persistent.close();
  persistent = await connectDatabase({ mode: 'portable', dataDir: path });
  try {
    await reconcilePipelines(persistent);
    const after = await targets(p.parent.id, persistent);
    expect(after[0].enrichment_job_id).toBe(before[0].enrichment_job_id);
    const result = await drain(p.parent.id, fixtureEnrichmentRuntime(), persistent);
    expect(result.counts.enriched).toBe(1);
  } finally {
    await persistent.close();
  }
});

it('parses the optional search response safely without treating snippets as contact claims', () => {
  const hits = parseSerpApiResults({
    organic_results: [
      {
        link: 'https://public.example/page',
        title: 'EXAMPLE store',
        snippet: 'An uncorroborated owner suggestion',
      },
    ],
  });
  expect(hits).toEqual([
    {
      url: 'https://public.example/page',
      title: 'EXAMPLE store',
      snippet: 'An uncorroborated owner suggestion',
    },
  ]);
  expect(hits[0]).not.toHaveProperty('claims');
  expect(() =>
    parseSerpApiResults({ organic_results: [{ link: 'javascript:alert(1)' }] }),
  ).toThrow();
});

it('stops in-flight child writes under the parent cancellation fence', async () => {
  const p = await search(),
    [t] = await targets(p.parent.id),
    runtime = fixtureEnrichmentRuntime(),
    original = runtime.website;
  let started!: () => void, release!: () => void;
  const began = new Promise<void>((r) => {
      started = r;
    }),
    finish = new Promise<void>((r) => {
      release = r;
    });
  runtime.website = async (options) => {
    started();
    await finish;
    return original(options);
  };
  const worker = runEnrichmentBatch(db, 'dizzle', t.batch_id, runtime);
  await began;
  await new PipelineService(db).command('local-admin', 'dizzle', p.parent.id, 'cancel');
  const before = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT id FROM research_evidence WHERE workspace_id='dizzle' AND location_id=${t.location_id}`,
    ),
  );
  release();
  await worker;
  const after = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT id FROM research_evidence WHERE workspace_id='dizzle' AND location_id=${t.location_id}`,
    ),
  );
  expect(after).toHaveLength(before.length);
  const [job] = await scoped(db, 'dizzle', (tx) =>
    rows<{ state: string }>(
      tx,
      sql`SELECT state FROM enrichment_jobs WHERE workspace_id='dizzle' AND id=${t.enrichment_job_id}`,
    ),
  );
  expect(job.state).toBe('cancelled');
});
it('applies one parent request budget across bounded child batches', async () => {
  const f = fixture(),
    second = {
      ...f.record,
      externalId: 'EXAMPLE-budget-second',
      name: 'EXAMPLE Budget Second',
      address: '902 Example Street',
      latitude: 35.22,
    };
  f.runtime.adapters.overture = {
    id: 'overture',
    discoverPage: async () => ({
      records: [f.record, second],
      cursor: null,
      done: true,
      requests: 1,
      scanned: 2,
      rejected: 0,
      warnings: [],
    }),
  };
  const p = await search(db, { maxRequests: 2, batchSize: 1 }, f),
    result = await drain(p.parent.id);
  expect(result.requests).toBeLessThanOrEqual(2);
  expect(result.counts).toMatchObject({ eligible: 2, enriched: 1, skipped_budget: 1 });
  expect(result.state).toBe('partially_completed');
});
it('keeps real-only dashboard counts separate from explicit EXAMPLE executions', async () => {
  const metrics = await new PipelineService(db).dashboard('local-admin', 'dizzle');
  expect(metrics.businesses).toBe(0);
  expect(metrics.business_emails).toBe(0);
  expect(metrics.unconfigured_sources).toBe(3);
  expect(metrics.cost_cents).toBe(0);
});

it('reports failed stage progress and missing website configuration accurately', async () => {
  const failed = await search(),
    [target] = await targets(failed.parent.id);
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE enrichment_jobs SET state='failed' WHERE workspace_id='dizzle' AND id=${target.enrichment_job_id}`,
    ),
  );
  await reconcilePipelines(db);
  const parent = (await new PipelineService(db).list('local-admin', 'dizzle')).find(
    (p) => p.id === failed.parent.id,
  )!;
  expect(parent.counts.child_failures).toBe(1);
  expect(parent.stages.verification.done).toBe(0);
  expect(parent.stages.scoring.done).toBe(0);
  expect(parent.stages.verification.state).toBe('partial');
  const f = fixture();
  f.record.website = null;
  const missing = await search(db, {}, f);
  await drain(missing.parent.id);
  const detail = await new PipelineService(db).detail('local-admin', 'dizzle', missing.parent.id);
  const fields = detail.leads[0].fields as Record<
    string,
    { state: string; remaining: string[]; unconfigured: string[] }
  >;
  expect(fields.owner.remaining).not.toContain('website');
  expect(fields.owner.unconfigured).toContain('website');
  expect(fields.owner.state).toBe('awaiting_provider_configuration');
});
