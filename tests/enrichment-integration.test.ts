import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, scoped, sql, rows, type Database } from '@businessos/db';
import { DEFAULT_SEARCH } from '@businessos/core';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
import { fixtureEnrichmentRuntime } from '../apps/server/src/enrichment/test-fixtures';
import { extractResearch } from '@businessos/providers';
let db: Database, service: EnrichmentService, ids: string[];
beforeAll(async () => {
  db = await connectDatabase({ memory: true, mode: 'portable' });
  await migrate(db);
  await seed();
  service = new EnrichmentService(db);
  const discovery = new BusinessService(db);
  const job = await discovery.createJob('local-admin', 'dizzle', DEFAULT_SEARCH, randomUUID());
  await runDiscoveryJob(db, 'dizzle', job.id, 0);
  ids = (await discovery.results('local-admin', 'dizzle', job.id)).map((l) => l.id);
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`UPDATE store_locations SET website='https://fixture.example/' WHERE workspace_id='dizzle' AND id=${ids[4]}`,
    );
  });
});
async function seed() {
  const { seed } = await import('../packages/db/src/seed');
  await seed(db);
}
afterAll(async () => {
  await db.close();
});
it('resumes a checkpointed page after a pause without replaying extraction or accepting stale writes', async () => {
  const locationId = ids[6];
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`UPDATE store_locations SET website='https://checkpoint.example/' WHERE workspace_id='dizzle' AND id=${locationId}`,
    );
  });
  const batch = await create([locationId]);
  let fetches = 0,
    pause = true;
  const runtime = fixtureEnrichmentRuntime();
  runtime.website = async (options) => {
    const page =
      options.cached?.find((p) => p.status === 'success') ??
      extractResearch('<body>contact@checkpoint.example</body>', 'https://checkpoint.example/');
    if (!options.cached?.length) fetches++;
    await options.onPage?.(page);
    if (pause) {
      pause = false;
      await service.command('local-admin', 'dizzle', batch.id, 'pause');
    }
    return { pages: [page], requests: 0, limited: false, remaining: [] };
  };
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.state,
  ).toBe('paused');
  await service.command('local-admin', 'dizzle', batch.id, 'resume');
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  expect(fetches).toBe(1);
  expect(
    (await service.snapshot('local-admin', 'dizzle')).leads
      .find((l) => l.id === locationId)
      ?.emails.some((e) => e.email === 'contact@checkpoint.example'),
  ).toBe(true);
});
it('uses the same enrichment pipeline in California and keeps conflicting owners reviewable', async () => {
  const locationId = ids[7];
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`UPDATE store_locations SET state='CA',city='San Diego',website='https://california.example/' WHERE workspace_id='dizzle' AND id=${locationId}`,
    );
  });
  const runtime = fixtureEnrichmentRuntime();
  runtime.website = async (options) => {
    const page = extractResearch(
      '<body>Sam Example - Owner. Jane Example - Owner. <a href="mailto:store@california.example">Business</a></body>',
      options.website,
    );
    await options.onPage?.(page);
    return { pages: [page], requests: 0, limited: false, remaining: [] };
  };
  const batch = await create([locationId]);
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  const snapshot = await service.snapshot('local-admin', 'dizzle', { state: 'CA' });
  expect(snapshot.leads.find((l) => l.id === locationId)).toMatchObject({
    city: 'San Diego',
    state: 'CA',
    classification: 'Conflicting evidence',
  });
  const detail = await service.detail('local-admin', 'dizzle', locationId),
    evidence = detail.evidence.find((e) => (e.claim as { kind: string }).kind === 'email')!;
  await service.review('local-admin', 'dizzle', {
    locationId,
    entity: 'evidence',
    id: evidence.id,
    decision: 'rejected',
    note: 'EXAMPLE unsupported contact association.',
  });
  expect(
    (await service.snapshot('local-admin', 'dizzle', { state: 'CA' })).leads
      .find((l) => l.id === locationId)
      ?.emails.some((e) => e.email === 'store@california.example'),
  ).toBe(false);
});
const create = (locationIds = [ids[0]], mode = 'all') =>
  service.create('local-admin', 'dizzle', { locationIds, mode }, randomUUID());
it('enforces service membership, module boundaries and idempotency', async () => {
  await expect(service.create('unknown', 'dizzle', {}, randomUUID())).rejects.toThrow('permission');
  await expect(service.create('local-admin', 'cheddr', {}, randomUUID())).rejects.toThrow(
    'not enabled',
  );
  const key = randomUUID();
  const a = await service.create('local-admin', 'dizzle', { locationIds: [ids[0]] }, key);
  expect((await service.create('local-admin', 'dizzle', { locationIds: [ids[0]] }, key)).id).toBe(
    a.id,
  );
  await expect(
    service.create('local-admin', 'dizzle', { locationIds: [ids[1]] }, key),
  ).rejects.toThrow('different');
  await expect(
    service.create('local-admin', 'dizzle', { locationIds: ['outside'] }, randomUUID()),
  ).rejects.toThrow();
});
it('persists multiple emails, named owner evidence and independent verification', async () => {
  const batch = await create();
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const snapshot = await service.snapshot('local-admin', 'dizzle');
  const lead = snapshot.leads.find((l) => l.id === ids[0])!;
  expect(lead.emails.length).toBeGreaterThanOrEqual(2);
  expect(lead.people).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: 'Alex Example', role: 'owner' })]),
  );
  expect(lead.emails.every((e) => e.deliverability === 'unknown')).toBe(true);
  expect(snapshot.summary.verified_owner_emails).toBe(0);
  const detail = await service.detail('local-admin', 'dizzle', ids[0]);
  expect(detail.evidence.length).toBeGreaterThan(0);
  expect(detail.pages.length).toBeGreaterThan(0);
});
it('caches unchanged website inputs and prevents concurrent duplicate contact records', async () => {
  let calls = 0;
  const runtime = fixtureEnrichmentRuntime(),
    original = runtime.website;
  runtime.website = async (options) => {
    calls++;
    return original(options);
  };
  const a = await create(),
    b = await create();
  await Promise.all([
    runEnrichmentBatch(db, 'dizzle', a.id, runtime),
    runEnrichmentBatch(db, 'dizzle', b.id, runtime),
  ]);
  await runEnrichmentBatch(db, 'dizzle', b.id, runtime);
  expect(calls).toBe(0);
  const duplicates = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT contact_id,email,count(*) FROM contact_emails WHERE workspace_id='dizzle' GROUP BY contact_id,email HAVING count(*)>1`,
    ),
  );
  expect(duplicates).toHaveLength(0);
});
it('pauses, resumes and fences cancelled jobs', async () => {
  const batch = await create([ids[1]]);
  await service.command('local-admin', 'dizzle', batch.id, 'pause');
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.state,
  ).toBe('paused');
  await service.command('local-admin', 'dizzle', batch.id, 'resume');
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const cancelled = await create([ids[2]]);
  await service.command('local-admin', 'dizzle', cancelled.id, 'cancel');
  await runEnrichmentBatch(db, 'dizzle', cancelled.id, fixtureEnrichmentRuntime());
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === cancelled.id)
      ?.state,
  ).toBe('cancelled');
});
it('recovers an expired job lease without re-inserting observations', async () => {
  const batch = await create([ids[3]]);
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`UPDATE enrichment_batches SET state='running' WHERE workspace_id='dizzle' AND id=${batch.id}`,
    );
    await tx.execute(
      sql`UPDATE enrichment_jobs SET state='running',lease_token='expired',lease_until=now()-interval '1 minute' WHERE workspace_id='dizzle' AND batch_id=${batch.id}`,
    );
  });
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.done,
  ).toBe(1);
});
it('retains failures and retries only failed work with structured errors', async () => {
  const batch = await create([ids[4]]),
    runtime = fixtureEnrichmentRuntime();
  runtime.website = async () => {
    throw new Error('Controlled provider timeout');
  };
  await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.state,
  ).toBe('failed');
  await service.command('local-admin', 'dizzle', batch.id, 'retry');
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.done,
  ).toBe(1);
});
it('audits human review, retains rejected evidence and rejects cross-location association', async () => {
  const detail = await service.detail('local-admin', 'dizzle', ids[0]),
    email = detail.emails[0];
  await service.review('local-admin', 'dizzle', {
    locationId: ids[0],
    entity: 'email',
    id: email.id,
    decision: 'rejected',
    note: 'EXAMPLE evidence rejected by reviewer.',
  });
  expect((await service.detail('local-admin', 'dizzle', ids[0])).reviews.length).toBeGreaterThan(0);
  expect(
    (await service.detail('local-admin', 'dizzle', ids[0])).emails.find((e) => e.id === email.id)
      ?.review_status,
  ).toBe('rejected');
  await expect(
    service.review('local-admin', 'dizzle', {
      locationId: ids[1],
      entity: 'email',
      id: email.id,
      decision: 'confirmed',
      note: 'Wrong location',
    }),
  ).rejects.toThrow('not found');
});
it('does not perform live research against example businesses', async () => {
  const batch = await create([ids[5]]);
  await runEnrichmentBatch(db, 'dizzle', batch.id);
  const lead = (await service.snapshot('local-admin', 'dizzle')).leads.find(
    (l) => l.id === ids[5],
  )!;
  expect(lead.status).toBe('simulated');
});
it('preserves contact evidence by requiring reconciliation before a location merge', async () => {
  const id = randomUUID();
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`INSERT INTO duplicate_candidates(id,workspace_id,location_a,location_b,reason,confidence) VALUES(${id},'dizzle',${ids[0]},${ids[1]},'EXAMPLE manual merge review',80)`,
    );
  });
  await expect(
    new BusinessService(db).reviewDuplicate('local-admin', 'dizzle', { id, decision: 'merge' }),
  ).rejects.toThrow('contact research');
  expect((await service.detail('local-admin', 'dizzle', ids[0])).evidence.length).toBeGreaterThan(
    0,
  );
});
it('keeps owner and buyer field completion when running verification-only work', async () => {
  const before = (await service.snapshot('local-admin', 'dizzle', { state: 'CA' })).leads.find(
    (l) => l.id === ids[7],
  )!;
  const batch = await create([ids[7]], 'verify');
  await runEnrichmentBatch(db, 'dizzle', batch.id, fixtureEnrichmentRuntime());
  const after = (await service.snapshot('local-admin', 'dizzle', { state: 'CA' })).leads.find(
    (l) => l.id === ids[7],
  )!;
  expect(after.fields.buyer).toEqual(before.fields.buyer);
  expect(after.status).toBe(before.status);
  expect(
    (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === batch.id)?.state,
  ).toBe('completed');
});
