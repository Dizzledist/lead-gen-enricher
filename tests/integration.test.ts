import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectDatabase, migrate, sql, rows, scoped, type Database } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob, pendingJobs } from '../apps/server/src/service';
import { DEFAULT_SEARCH } from '@businessos/core';
let db: Database, service: BusinessService;
const admin = 'local-admin',
  ws = 'dizzle';
const create = () => service.createJob(admin, ws, DEFAULT_SEARCH, randomUUID());
beforeAll(async () => {
  db = await connectDatabase({ memory: true, mode: 'portable' });
  await migrate(db);
  await seed(db);
  service = new BusinessService(db);
});
afterAll(async () => {
  await db.close();
});
describe('migration and workspace isolation', () => {
  it('applies cleanly, records checksums, and can be repeated', async () => {
    await migrate(db);
    await seed(db);
    const migrations = await rows<{ name: string }>(
      db.orm,
      sql`SELECT name FROM schema_migrations`,
    );
    expect(migrations.map((m) => m.name)).toEqual(
      expect.arrayContaining([
        '0001_foundation.sql',
        '0002_workspace_policies.sql',
        '0004_real_discovery.sql',
        '0005_provenance_integrity.sql',
      ]),
    );
    expect(await service.workspaces(admin)).toHaveLength(3);
  });
  it('denies nonmembers and planned workspaces', async () => {
    await expect(service.snapshot('unknown', ws)).rejects.toThrow('permission');
    await expect(service.createJob(admin, 'cheddr', DEFAULT_SEARCH, randomUUID())).rejects.toThrow(
      'not enabled',
    );
  });
  it('enforces row-level policies for a non-superuser database role', async () => {
    await db.raw(
      'CREATE ROLE rls_probe NOLOGIN; GRANT USAGE ON SCHEMA public TO rls_probe; GRANT SELECT ON ALL TABLES IN SCHEMA public TO rls_probe;',
    );
    await db.orm.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE rls_probe`);
      await tx.execute(sql`SELECT set_config('app.workspace_id','cheddr',true)`);
      expect(await rows(tx, sql`SELECT * FROM workflows WHERE workspace_id='dizzle'`)).toEqual([]);
      await tx.execute(sql`SELECT set_config('app.workspace_id','dizzle',true)`);
      expect(await rows(tx, sql`SELECT * FROM workflows`)).toHaveLength(1);
    });
  });
});
describe('durable mock discovery', () => {
  it('creates idempotently and detects key reuse with another request', async () => {
    const key = randomUUID();
    const a = await service.createJob(admin, ws, DEFAULT_SEARCH, key),
      b = await service.createJob(
        admin,
        ws,
        {
          ...DEFAULT_SEARCH,
          options: Object.fromEntries(Object.entries(DEFAULT_SEARCH.options).reverse()),
        },
        key,
      );
    expect(a.id).toBe(b.id);
    await expect(
      service.createJob(admin, ws, { ...DEFAULT_SEARCH, city: 'Raleigh' }, key),
    ).rejects.toThrow('different search');
  });
  it('completes with eight labeled locations, ten provenance records, scores, and audit', async () => {
    const job = await create();
    await runDiscoveryJob(db, ws, job.id, 0);
    const snapshot = await service.snapshot(admin, ws);
    const done = snapshot.jobs.find((j) => j.id === job.id)!;
    expect(done).toMatchObject({
      state: 'completed',
      progress: 100,
      checkpoint: 6,
      recordsFound: 8,
      duplicates: 2,
    });
    const results = await service.results(admin, ws, job.id);
    expect(results).toHaveLength(8);
    expect(
      results.every(
        (l) =>
          l.isExample &&
          l.researchStatus === 'simulated' &&
          l.storeFit > 0 &&
          l.contactConfidence < 50,
      ),
    ).toBe(true);
    expect(
      await scoped(db, ws, (tx) =>
        rows(tx, sql`SELECT * FROM source_records WHERE workspace_id=${ws}`),
      ),
    ).toHaveLength(10);
    expect(snapshot.events.some((e) => e.entityId === job.id && e.action === 'job.completed')).toBe(
      true,
    );
    expect((await service.snapshot(admin, 'cheddr')).leads).toEqual([]);
  });
  it('repeated and concurrent execution cannot duplicate leads', async () => {
    const job = await create();
    await Promise.all([runDiscoveryJob(db, ws, job.id, 0), runDiscoveryJob(db, ws, job.id, 0)]);
    await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).leads).toHaveLength(8);
    expect(await service.results(admin, ws, job.id)).toHaveLength(8);
  });
  it('pauses at a fenced checkpoint and resumes without duplicating work', async () => {
    const job = await create();
    const running = runDiscoveryJob(db, ws, job.id, 20);
    await new Promise((resolve) => setTimeout(resolve, 30));
    await service.command(admin, ws, job.id, 'pause');
    await running;
    let saved = (await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)!;
    expect(saved.state).toBe('paused');
    const checkpoint = saved.checkpoint;
    await runDiscoveryJob(db, ws, job.id, 0);
    saved = (await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)!;
    expect(saved.checkpoint).toBe(checkpoint);
    await service.command(admin, ws, job.id, 'resume');
    await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)?.state).toBe(
      'completed',
    );
  });
  it('cancels queued jobs permanently and refuses cross-workspace actions', async () => {
    const job = await create();
    await expect(service.command(admin, 'cheddr', job.id, 'cancel')).rejects.toThrow('not found');
    await service.command(admin, ws, job.id, 'cancel');
    await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)?.state).toBe(
      'cancelled',
    );
    await expect(service.command(admin, ws, job.id, 'resume')).rejects.toThrow();
  });
  it('recovers expired worker leases from the last committed checkpoint', async () => {
    const job = await create();
    await scoped(db, ws, async (tx) => {
      await tx.execute(
        sql`UPDATE discovery_jobs SET state='running',lease_token='dead-worker',lease_until=now()-interval '1 minute' WHERE id=${job.id} AND workspace_id=${ws}`,
      );
    });
    expect((await pendingJobs(db)).some((j) => j.id === job.id)).toBe(true);
    await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)?.state).toBe(
      'completed',
    );
  });
  it('records failures, caps automatic retries, then supports explicit retry', async () => {
    const job = await create();
    await scoped(db, ws, async (tx) => {
      await tx.execute(
        sql`UPDATE agents SET enabled=false WHERE workspace_id=${ws} AND id='dizzle-discovery'`,
      );
    });
    for (let i = 0; i < 3; i++) await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)).toMatchObject({
      state: 'failed',
      attempts: 3,
      checkpoint: 0,
    });
    await scoped(db, ws, async (tx) => {
      await tx.execute(
        sql`UPDATE agents SET enabled=true WHERE workspace_id=${ws} AND id='dizzle-discovery'`,
      );
    });
    await service.command(admin, ws, job.id, 'retry');
    await runDiscoveryJob(db, ws, job.id, 0);
    expect((await service.snapshot(admin, ws)).jobs.find((j) => j.id === job.id)?.state).toBe(
      'completed',
    );
  });
  it('creates a simulated approval without sending or verifying contacts', async () => {
    const job = await service.createJob(
      admin,
      ws,
      { ...DEFAULT_SEARCH, mode: 'prepare_outreach' },
      randomUUID(),
    );
    await runDiscoveryJob(db, ws, job.id, 0);
    expect(await service.approvals(admin, ws)).toHaveLength(1);
    expect(
      await scoped(db, ws, (tx) =>
        rows(tx, sql`SELECT * FROM outreach_activities WHERE workspace_id=${ws}`),
      ),
    ).toEqual([]);
    expect(
      await scoped(db, ws, (tx) =>
        rows(tx, sql`SELECT * FROM verification_results WHERE workspace_id=${ws}`),
      ),
    ).toEqual([]);
  });
  it('exports workspace-scoped rows and logs the export', async () => {
    expect(await service.exportLeads(admin, 'cheddr')).toEqual([]);
    const leads = await service.exportLeads(admin, ws);
    expect(leads).toHaveLength(8);
    expect(
      (await service.snapshot(admin, ws)).events.some((e) => e.action === 'leads.exported'),
    ).toBe(true);
  });
});
describe('file persistence', () => {
  it('retains queued jobs after closing and reopening PostgreSQL', async () => {
    const dataDir = resolve('.data', 'test-persistence-' + randomUUID());
    await mkdir(dataDir, { recursive: true });
    const first = await connectDatabase({ dataDir, mode: 'portable' });
    await migrate(first);
    await seed(first);
    const job = await new BusinessService(first).createJob(admin, ws, DEFAULT_SEARCH, randomUUID());
    await first.close();
    const second = await connectDatabase({ dataDir, mode: 'portable' });
    try {
      const resumed = new BusinessService(second);
      expect((await resumed.snapshot(admin, ws)).jobs[0].id).toBe(job.id);
      await runDiscoveryJob(second, ws, job.id, 0);
      expect((await resumed.snapshot(admin, ws)).jobs[0].state).toBe('completed');
    } finally {
      await second.close();
    }
  });
});
describe('configuration-only expansion', () => {
  it('runs the shared workflow for a fourth business using database records only', async () => {
    const fourth = 'fourth-business';
    await db.orm.execute(
      sql`INSERT INTO workspaces(id,organization_id,slug,name,industry,enabled_modules) VALUES(${fourth},'businessos',${fourth},'Fourth Business','Retail','["lead-engine"]'::jsonb)`,
    );
    await db.orm.execute(
      sql`INSERT INTO memberships(user_id,workspace_id,role_id) VALUES(${admin},${fourth},'admin')`,
    );
    await scoped(db, fourth, async (tx) => {
      await tx.execute(
        sql`INSERT INTO workflows(id,workspace_id,name,definition) VALUES('fourth-discovery-v1',${fourth},'Shared discovery','{"key":"lead-discovery-v1"}'::jsonb)`,
      );
      await tx.execute(
        sql`INSERT INTO agents(id,workspace_id,definition_id,enabled) VALUES('fourth-discovery',${fourth},'dizzle-discovery',true)`,
      );
      await tx.execute(
        sql`INSERT INTO tool_grants(id,workspace_id,agent_id,tool_id,workflow_key) VALUES('fourth-discovery-grant',${fourth},'fourth-discovery','discovery.mock','lead-discovery-v1')`,
      );
    });
    const job = await service.createJob(
      admin,
      fourth,
      { ...DEFAULT_SEARCH, city: 'San Diego', states: ['CA'] },
      randomUUID(),
    );
    await runDiscoveryJob(db, fourth, job.id, 0);
    expect((await service.snapshot(admin, fourth)).jobs[0].state).toBe('completed');
    expect(await service.results(admin, fourth, job.id)).toHaveLength(8);
    expect((await service.snapshot(admin, ws)).leads.every((l) => l.state === 'NC')).toBe(true);
  });
});
