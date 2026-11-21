import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { connectDatabase, migrate, rows, scoped, sql, type Database } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { fixtureDiscoveryRuntime, fixtureRecord } from '../apps/server/src/discovery/test-fixtures';
import { DEFAULT_SEARCH } from '@businessos/core';
import { SourceError } from '@businessos/providers';
let db: Database;
beforeAll(async () => {
  db = await connectDatabase({ memory: true, mode: 'portable' });
  await migrate(db);
  await seed(db);
});
afterAll(async () => {
  await db.close();
});
describe('real discovery pipeline with controlled source fixtures', () => {
  it('ingests two sources into one canonical location and retains observations', async () => {
    const runtime = fixtureDiscoveryRuntime(),
      service = new BusinessService(db, runtime);
    const job = await service.createJob(
      'local-admin',
      'dizzle',
      { ...DEFAULT_SEARCH, sources: ['osm', 'overture'] },
      randomUUID(),
    );
    await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
    const results = await service.results('local-admin', 'dizzle', job.id);
    expect(results).toHaveLength(1);
    expect(results[0].sourceEvidence).toHaveLength(2);
    const snapshot = await service.snapshot('local-admin', 'dizzle');
    expect(snapshot.jobs.find((j) => j.id === job.id)).toMatchObject({
      state: 'completed',
      recordsFound: 1,
      duplicates: 1,
    });
    expect(
      (
        await scoped(db, 'dizzle', (tx) =>
          rows(tx, sql`SELECT * FROM source_observations WHERE workspace_id='dizzle'`),
        )
      ).length,
    ).toBe(2);
  });
  it('keeps working sources when one source fails and exposes partial coverage', async () => {
    const runtime = fixtureDiscoveryRuntime();
    runtime.adapters.overture = {
      id: 'overture',
      discoverPage: async () => {
        throw new SourceError('FIXTURE_UNAVAILABLE', 'Controlled upstream failure.');
      },
    };
    const service = new BusinessService(db, runtime),
      job = await service.createJob(
        'local-admin',
        'dizzle',
        { ...DEFAULT_SEARCH, sources: ['osm', 'overture'] },
        randomUUID(),
      );
    await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
    const saved = (await service.snapshot('local-admin', 'dizzle')).jobs.find(
      (j) => j.id === job.id,
    )!;
    expect(saved.state).toBe('completed');
    expect(saved.coveragePartial).toBe(true);
    expect(saved.sourceStats?.find((s) => s.sourceId === 'overture')?.errorCount).toBeGreaterThan(
      0,
    );
    expect(await service.results('local-admin', 'dizzle', job.id)).toHaveLength(1);
  });
  it('retries a failed cursor without replaying the completed first page', async () => {
    const runtime = fixtureDiscoveryRuntime();
    let firstPageCalls = 0,
      fail = true;
    runtime.adapters.osm = {
      id: 'osm',
      discoverPage: async (context) => {
        if (!context.cursor) {
          firstPageCalls++;
          return {
            records: [fixtureRecord()],
            cursor: 'next',
            done: false,
            requests: 1,
            scanned: 1,
            rejected: 0,
            warnings: [],
          };
        }
        if (fail) throw new SourceError('TEST_FAIL', 'Second page failed.');
        return {
          records: [fixtureRecord('osm', 'two')],
          cursor: null,
          done: true,
          requests: 1,
          scanned: 1,
          rejected: 0,
          warnings: [],
        };
      },
    };
    const service = new BusinessService(db, runtime),
      job = await service.createJob(
        'local-admin',
        'dizzle',
        { ...DEFAULT_SEARCH, sources: ['osm'] },
        randomUUID(),
      );
    await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
    expect(
      (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === job.id)
        ?.coveragePartial,
    ).toBe(true);
    fail = false;
    await service.command('local-admin', 'dizzle', job.id, 'retry');
    await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
    expect(firstPageCalls).toBe(1);
    expect(await service.results('local-admin', 'dizzle', job.id)).toHaveLength(2);
  });
  it('enforces source controls and blocks unverified SmokeShops access', async () => {
    const service = new BusinessService(db);
    await expect(
      service.configureSource('local-admin', 'dizzle', { sourceId: 'smokeshops', enabled: true }),
    ).rejects.toMatchObject({ code: 'SOURCE_ACCESS_UNVERIFIED' });
    await service.configureSource('local-admin', 'dizzle', { sourceId: 'osm', enabled: false });
    await expect(
      service.createJob(
        'local-admin',
        'dizzle',
        { ...DEFAULT_SEARCH, sources: ['osm'] },
        randomUUID(),
      ),
    ).rejects.toThrow('disabled');
    await service.configureSource('local-admin', 'dizzle', { sourceId: 'osm', enabled: true });
    await expect(
      service.configureSource('unknown', 'dizzle', { sourceId: 'osm', enabled: true }),
    ).rejects.toThrow('permission');
  });
  it('fences a paused real-source run and resumes its persisted state', async () => {
    const runtime = fixtureDiscoveryRuntime(),
      service = new BusinessService(db, runtime);
    const job = await service.createJob(
      'local-admin',
      'dizzle',
      { ...DEFAULT_SEARCH, sources: ['osm'] },
      randomUUID(),
    );
    const running = runDiscoveryJob(db, 'dizzle', job.id, 40, runtime);
    await new Promise((resolve) => setTimeout(resolve, 55));
    await service.command('local-admin', 'dizzle', job.id, 'pause');
    await running;
    expect(
      (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === job.id)?.state,
    ).toBe('paused');
    await service.command('local-admin', 'dizzle', job.id, 'resume');
    await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
    expect(
      (await service.snapshot('local-admin', 'dizzle')).jobs.find((j) => j.id === job.id)?.state,
    ).toBe('completed');
  });
  it('refuses a second portable owner of the same data directory', async () => {
    const dataDir = resolve('.data', 'ownership-' + randomUUID());
    const first = await connectDatabase({ dataDir, mode: 'portable' });
    try {
      await expect(connectDatabase({ dataDir, mode: 'portable' })).rejects.toThrow();
    } finally {
      await first.close();
    }
  });
  it('persists an explicit human decision on ambiguous physical locations', async () => {
    const service = new BusinessService(db);
    const pending = await service.duplicates('local-admin', 'dizzle');
    expect(pending.length).toBeGreaterThan(0);
    const id = String(pending[0].id);
    await service.reviewDuplicate('local-admin', 'dizzle', { id, decision: 'distinct' });
    expect((await service.duplicates('local-admin', 'dizzle')).some((row) => row.id === id)).toBe(
      false,
    );
    const decisions = await scoped(db, 'dizzle', (tx) =>
      rows(
        tx,
        sql`SELECT * FROM merge_decisions WHERE workspace_id='dizzle' AND actor_id='local-admin'`,
      ),
    );
    expect(decisions.length).toBeGreaterThan(0);
  });
  it('retains original source observations when a human approves a merge', async () => {
    const service = new BusinessService(db);
    const locations = await scoped(db, 'dizzle', (tx) =>
      rows<{ id: string }>(
        tx,
        sql`SELECT id FROM store_locations WHERE workspace_id='dizzle' AND merged_into_id IS NULL ORDER BY created_at`,
      ),
    );
    expect(locations.length).toBeGreaterThanOrEqual(2);
    const id = randomUUID();
    const before = await scoped(db, 'dizzle', (tx) =>
      rows(tx, sql`SELECT id FROM source_records WHERE workspace_id='dizzle'`),
    );
    await scoped(db, 'dizzle', async (tx) => {
      await tx.execute(
        sql`INSERT INTO duplicate_candidates(id,workspace_id,location_a,location_b,reason,confidence) VALUES(${id},'dizzle',${locations[1].id},${locations[0].id},'Controlled fixture alias reviewed by a human',70)`,
      );
    });
    await service.reviewDuplicate('local-admin', 'dizzle', { id, decision: 'merge' });
    const after = await scoped(db, 'dizzle', (tx) =>
      rows(tx, sql`SELECT id FROM source_records WHERE workspace_id='dizzle'`),
    );
    expect(after).toHaveLength(before.length);
    expect(
      (
        await scoped(db, 'dizzle', (tx) =>
          rows(tx, sql`SELECT id FROM source_observations WHERE workspace_id='dizzle'`),
        )
      ).length,
    ).toBeGreaterThanOrEqual(before.length);
  });
  it('retains CBD category review evidence in results, snapshot and export when matching an existing location', async () => {
    const runtime = fixtureDiscoveryRuntime(),
      service = new BusinessService(db, runtime);
    const record = { ...fixtureRecord('overture', 'cbd-review'), name: 'EXAMPLE CBD Review Store' };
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
    const first = await service.createJob(
      'local-admin',
      'dizzle',
      { ...DEFAULT_SEARCH, sources: ['overture'] },
      randomUUID(),
    );
    await runDiscoveryJob(db, 'dizzle', first.id, 0, runtime);
    record.evidence = {
      ...record.evidence,
      categoryMatch: {
        category: 'CBD stores',
        basis: 'business_name',
        reviewRequired: true,
        matchedValues: [record.name],
      },
    };
    record.category = 'CBD stores';
    const second = await service.createJob(
      'local-admin',
      'dizzle',
      { ...DEFAULT_SEARCH, sources: ['overture'], categories: ['CBD stores'] },
      randomUUID(),
    );
    await runDiscoveryJob(db, 'dizzle', second.id, 0, runtime);
    const [lead] = await service.results('local-admin', 'dizzle', second.id);
    expect(lead.sourceEvidence?.[0].categoryMatch).toMatchObject({
      category: 'CBD stores',
      basis: 'business_name',
      reviewRequired: true,
    });
    expect(
      (await service.exportLeads('local-admin', 'dizzle', second.id))[0].sourceEvidence,
    ).toEqual(lead.sourceEvidence);
    expect(
      (await service.snapshot('local-admin', 'dizzle')).leads.find((l) => l.id === lead.id)
        ?.sourceEvidence,
    ).toEqual(lead.sourceEvidence);
    expect((await service.results('local-admin', 'dizzle', first.id))[0].id).toBe(lead.id);
  });
});
