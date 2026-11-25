import { beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, rows, scoped, sql, type Database } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { AppError, DEFAULT_SEARCH, ResearchSettings, websiteAssociation } from '@businessos/core';
import {
  SerpApiSearch,
  MeteredApiError,
  MeteredHttp,
  researchWebsite,
  SourceError,
  OpenmartClient,
  openmartClaims,
  nevadaRows,
  nevadaDatasetRecord,
  parseNorthCarolina,
  researchQueries,
  extractResearch,
  type MeteredTransport,
} from '@businessos/providers';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { enrichmentGrants, runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
import { MeteredService } from '../apps/server/src/enrichment/metered-service';
import { StateSourceService } from '../apps/server/src/enrichment/state-source-service';
import {
  processResearchStages,
  type StageContext,
} from '../apps/server/src/enrichment/research-workflow';
import { fixtureEnrichmentRuntime } from '../apps/server/src/enrichment/test-fixtures';
import { resolveBusinessWebsite } from '../apps/server/src/enrichment/website-resolution';
import { correctLocation } from '../apps/server/src/enrichment/recovery-store';
let db: Database, location: StageContext['location'];
const key = 'EXAMPLE-credential-never-expose';
const baseConfig = {
  action: 'configure',
  provider: 'search',
  revision: 0,
  enabled: true,
  maxRequests: 20,
  budgetCents: 100,
  quotedRequestCents: 2,
  quotaUnitsPerRequest: 1,
  minIntervalMs: 1500,
  accessReviewed: true,
};
const approval = {
  action: 'approve',
  provider: 'search',
  maxRequests: 10,
  budgetCents: 20,
  hours: 24,
  note: 'EXAMPLE bounded metered fixture test only.',
  approveMeteredUse: true,
};
beforeAll(async () => {
  db = await connectDatabase({ mode: 'portable', memory: true });
  await migrate(db);
  await seed(db);
  const service = new BusinessService(db),
    job = await service.createJob('local-admin', 'dizzle', DEFAULT_SEARCH, randomUUID());
  await runDiscoveryJob(db, 'dizzle', job.id, 0);
  [location] = await scoped(db, 'dizzle', (tx) =>
    rows<StageContext['location']>(
      tx,
      sql`SELECT * FROM store_locations WHERE workspace_id='dizzle' AND is_example=true ORDER BY id LIMIT 1`,
    ),
  );
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(sql`DELETE FROM metered_requests WHERE workspace_id='dizzle'`);
    await tx.execute(sql`DELETE FROM metered_authorizations WHERE workspace_id='dizzle'`);
    await tx.execute(sql`DELETE FROM metered_provider_settings WHERE workspace_id='dizzle'`);
    await tx.execute(sql`DELETE FROM research_settings WHERE workspace_id='dizzle'`);
  });
});
function transport(overrides: Partial<MeteredTransport> = {}): MeteredTransport {
  return {
    fixture: true,
    json: async (provider, path) =>
      path === '/account.json'
        ? { total_searches_left: 100, this_month_usage: 4, api_key: key }
        : path === '/api/v2/credit-balance'
          ? { balance: 1000 }
          : path === '/search.json'
            ? {
                organic_results: [
                  {
                    link: 'https://fixture-search.example/contact',
                    title: 'EXAMPLE business',
                    snippet: 'Candidate only',
                  },
                ],
              }
            : {},
    ...overrides,
  };
}
async function context(target: StageContext['location'] = location): Promise<StageContext> {
  const batch = await new EnrichmentService(db).create(
    'local-admin',
    'dizzle',
    { mode: 'all', locationIds: [target.id], maxLeads: 1, maxRequests: 100 },
    randomUUID(),
  );
  const [job] = await scoped(db, 'dizzle', (tx) =>
    rows<{ id: string }>(
      tx,
      sql`SELECT id FROM enrichment_jobs WHERE workspace_id='dizzle' AND batch_id=${batch.id}`,
    ),
  );
  return {
    db,
    workspaceId: 'dizzle',
    jobId: job.id,
    location: { ...target },
    signal: AbortSignal.timeout(30000),
    settings: ResearchSettings.parse({
      enabled: ['website', 'search', 'identity', 'licensing', 'verification'],
      maxSearches: 1,
    }),
    active: async (tx) => {
      const active = await rows(
        tx,
        sql`SELECT id FROM enrichment_jobs WHERE workspace_id='dizzle' AND id=${job.id} AND state NOT IN('cancelled','failed')`,
      );
      if (!active.length) throw new AppError('LEASE_LOST', 'EXAMPLE inactive job', 409);
    },
    grant: (agent, tool) => enrichmentGrants(db, 'dizzle', agent, tool),
    website: fixtureEnrichmentRuntime().website,
    beforeRequest: async () => {},
    fixtures: true,
    requestedFields: ['business_email', 'owner', 'manager', 'buyer', 'owner_email'],
  } satisfies StageContext;
}
async function ready(
  p: 'search' | 'openmart' = 'search',
  http = transport(),
  limits: Record<string, unknown> = {},
) {
  const service = new MeteredService(db, http, () => key, true);
  await service.command('local-admin', 'dizzle', { ...baseConfig, provider: p, ...limits });
  await service.command('local-admin', 'dizzle', { action: 'test', provider: p });
  const approved = await service.command('local-admin', 'dizzle', {
    ...approval,
    provider: p,
    budgetCents: Math.min(20, Number(limits.budgetCents ?? 100)),
  });
  return { service, approved };
}
it('requires server credentials before testing and never returns the secret account fields', async () => {
  let calls = 0;
  const http = transport({
    json: async () => {
      calls++;
      return { total_searches_left: 100, api_key: key };
    },
  });
  const missing = new MeteredService(db, http, () => undefined, true);
  await expect(
    missing.command('local-admin', 'dizzle', { action: 'test', provider: 'search' }),
  ).rejects.toThrow('absent');
  expect(calls).toBe(0);
  const { service } = await ready('search', http);
  const status = await service.status('local-admin', 'dizzle');
  expect(JSON.stringify(status)).not.toContain(key);
  expect(JSON.stringify(status)).not.toContain('credential_fingerprint');
  expect(status.providers[0].credentialsConfigured).toBe(true);
});
it('does not let a key or the legacy budget object enable a search', async () => {
  const client = new SerpApiSearch(
    key,
    { enabled: true, approvedCents: 10, spentCents: 0, maxRequests: 10, requests: 0 },
    transport(),
  );
  await expect(client.search('EXAMPLE shop', new AbortController().signal)).rejects.toThrow(
    'disabled',
  );
  const ctx = await context(),
    service = new MeteredService(db, transport(), () => key, true);
  await expect(service.search(ctx)!.search('EXAMPLE shop', ctx.signal)).rejects.toThrow(
    'not enabled',
  );
});
it('requires deliberate enablement, fresh quota and a separate approval', async () => {
  const ctx = await context(),
    service = new MeteredService(db, transport(), () => key, true);
  await service.command('local-admin', 'dizzle', { ...baseConfig, enabled: false });
  await expect(service.command('local-admin', 'dizzle', approval)).rejects.toThrow('enable');
  await service.command('local-admin', 'dizzle', { ...baseConfig, revision: 1 });
  await expect(service.command('local-admin', 'dizzle', approval)).rejects.toThrow('quota');
  await service.command('local-admin', 'dizzle', { action: 'test', provider: 'search' });
  await expect(service.search(ctx)!.search('EXAMPLE query', ctx.signal)).rejects.toThrow(
    'approval',
  );
});
it('supports a zero-fee included-credit budget while retaining the hard request cap', async () => {
  const { service } = await ready('search', transport(), {
    budgetCents: 0,
    quotedRequestCents: 0,
  });
  await service.command('local-admin', 'dizzle', {
    ...baseConfig,
    revision: 1,
    maxRequests: 1,
    budgetCents: 0,
    quotedRequestCents: 0,
  });
  const first = await context();
  await service.search(first)!.search('EXAMPLE included-credit lookup', first.signal);
  const second = await context();
  await expect(
    service.search(second)!.search('EXAMPLE second included-credit lookup', second.signal),
  ).rejects.toMatchObject({ code: 'BUDGET_LIMIT' });
  const status = await service.status('local-admin', 'dizzle');
  expect(status.usage).toHaveLength(1);
  expect(status.usage[0]).toMatchObject({ estimate_cents: 0, quota_units: 1 });
  await expect(
    service.command('local-admin', 'dizzle', {
      ...baseConfig,
      revision: 2,
      budgetCents: 0,
      quotedRequestCents: 0,
      quotaUnitsPerRequest: 0,
    }),
  ).rejects.toThrow();
});
it('persists query results once and reuses equivalent searches across jobs without spending again', async () => {
  let calls = 0;
  const http = transport({
    json: async (_p, path) => {
      if (path === '/account.json') return { total_searches_left: 100 };
      calls++;
      return {
        organic_results: [{ link: 'https://candidate.example/', title: 'EXAMPLE candidate' }],
      };
    },
  });
  const { service } = await ready('search', http),
    ctx = await context();
  expect(await service.search(ctx)!.search('  EXAMPLE   Store Email ', ctx.signal)).toHaveLength(1);
  const another = await context();
  await service.search(another)!.search('example store email', another.signal);
  expect(calls).toBe(1);
  const status = await service.status('local-admin', 'dizzle');
  expect(status.usage).toHaveLength(1);
  expect(status.metrics[0]).toMatchObject({ requests: 1, estimated_cents: 2, unreconciled: 1 });
});
it('serializes competing identical lookups and retains the in-flight reservation', async () => {
  let calls = 0,
    release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const { service } = await ready(
    'search',
    transport({
      json: async (_p, path) => {
        if (path === '/account.json') return { total_searches_left: 100 };
        calls++;
        await gate;
        return { organic_results: [] };
      },
    }),
  );
  const first = await context(),
    second = await context();
  const running = service.search(first)!.search('EXAMPLE competing', first.signal);
  await new Promise((r) => setTimeout(r, 50));
  await expect(service.search(second)!.search('EXAMPLE competing', second.signal)).rejects.toThrow(
    /in-flight|uncertain/,
  );
  release();
  await running;
  expect(calls).toBe(1);
});
it('reserves money atomically and blocks a new query after budget exhaustion', async () => {
  const { service } = await ready('search', transport(), { budgetCents: 2 });
  const ctx = await context();
  await service.command('local-admin', 'dizzle', {
    action: 'revoke',
    provider: 'search',
    approvalId: (await service.status('local-admin', 'dizzle')).authorizations[0].id,
  });
  await service.command('local-admin', 'dizzle', { ...approval, budgetCents: 2, maxRequests: 2 });
  await service.search(ctx)!.search('EXAMPLE first', ctx.signal);
  await expect(service.search(ctx)!.search('EXAMPLE second', ctx.signal)).rejects.toThrow(
    'reservation limit',
  );
  expect((await service.status('local-admin', 'dizzle')).usage).toHaveLength(1);
});
it('blocks exhausted or stale quota and credential changes before dispatch', async () => {
  const { service } = await ready();
  const ctx = await context();
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE metered_provider_settings SET quota_remaining=0 WHERE workspace_id='dizzle' AND provider='search'`,
    ),
  );
  await expect(service.search(ctx)!.search('EXAMPLE quota', ctx.signal)).rejects.toThrow('quota');
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE metered_provider_settings SET quota_remaining=10,quota_checked_at=now()-interval '2 hours' WHERE workspace_id='dizzle' AND provider='search'`,
    ),
  );
  await expect(service.search(ctx)!.search('EXAMPLE quota', ctx.signal)).rejects.toThrow('quota');
  const changed = new MeteredService(db, transport(), () => key + 'changed', true);
  await expect(changed.search(ctx)!.search('EXAMPLE quota', ctx.signal)).rejects.toThrow('quota');
});
it('does not resubmit an uncertain paid outcome after a worker/service restart', async () => {
  let calls = 0;
  const http = transport({
    json: async (_p, path) => {
      if (path === '/account.json') return { total_searches_left: 100 };
      calls++;
      throw new AppError('PROVIDER_OUTCOME_UNKNOWN', 'EXAMPLE network timeout', 502);
    },
  });
  const { service } = await ready('search', http),
    ctx = await context();
  await expect(service.search(ctx)!.search('EXAMPLE timeout', ctx.signal)).rejects.toThrow(
    'timeout',
  );
  const restarted = new MeteredService(db, http, () => key, true),
    next = await context();
  await expect(restarted.search(next)!.search('EXAMPLE timeout', next.signal)).rejects.toThrow(
    'uncertain',
  );
  expect(calls).toBe(1);
  expect((await service.status('local-admin', 'dizzle')).usage[0].state).toBe('uncertain');
});
it('persists 429 cooldowns and permits an explicit later retry without losing accounting', async () => {
  let calls = 0;
  const http = transport({
    json: async (_p, path) => {
      if (path === '/account.json') return { total_searches_left: 100 };
      if (++calls === 1) throw new MeteredApiError(429, 120);
      return { organic_results: [] };
    },
  });
  const { service } = await ready('search', http),
    ctx = await context();
  await expect(service.search(ctx)!.search('EXAMPLE rate', ctx.signal)).rejects.toThrow('429');
  const next = await context();
  await expect(service.search(next)!.search('EXAMPLE rate', next.signal)).rejects.toThrow(
    'cooling',
  );
  expect(calls).toBe(1);
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE metered_requests SET cache_until=now()-interval '1 second' WHERE workspace_id='dizzle'`,
    ),
  );
  await service.search(next)!.search('EXAMPLE rate', next.signal);
  expect(calls).toBe(2);
  expect((await service.status('local-admin', 'dizzle')).usage).toHaveLength(2);
});
it('honors revocation, location scopes, tenant permissions and cancellation', async () => {
  const { service } = await ready();
  let ctx = await context();
  const status = await service.status('local-admin', 'dizzle');
  await service.command('local-admin', 'dizzle', {
    action: 'revoke',
    provider: 'search',
    approvalId: status.authorizations[0].id,
  });
  await expect(service.search(ctx)!.search('EXAMPLE revoked', ctx.signal)).rejects.toThrow(
    'approval',
  );
  await expect(service.command('outsider', 'dizzle', baseConfig)).rejects.toThrow();
  await expect(
    service.command('local-admin', 'dizzle', { ...approval, locationIds: ['foreign-id'] }),
  ).rejects.toThrow('unavailable');
  await service.command('local-admin', 'dizzle', approval);
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE enrichment_jobs SET state='cancelled' WHERE workspace_id='dizzle' AND id=${ctx.jobId}`,
    ),
  );
  await expect(service.search(ctx)!.search('EXAMPLE cancelled', ctx.signal)).rejects.toThrow(
    'inactive',
  );
  ctx = { ...(await context()), workspaceId: 'cheddr' };
  await expect(service.search(ctx)!.search('EXAMPLE foreign tenant', ctx.signal)).rejects.toThrow();
  expect((await service.status('local-admin', 'dizzle')).usage).toHaveLength(0);
});
it('checks agent grants before search dispatch and continues other sources after a provider failure', async () => {
  let calls = 0;
  const { service } = await ready(
    'search',
    transport({
      json: async (_p, path) => {
        if (path === '/account.json') return { total_searches_left: 100 };
        calls++;
        throw new MeteredApiError(503);
      },
    }),
  );
  const ctx = await context();
  ctx.search = service.search(ctx)!;
  await processResearchStages(['search', 'identity'], {
    ...ctx,
    grant: async () => {
      throw new AppError('TOOL_FORBIDDEN', 'EXAMPLE missing grant', 403);
    },
  });
  expect(calls).toBe(0);
  await processResearchStages(['search', 'identity'], ctx);
  expect(calls).toBe(1);
  const runs = await scoped(db, 'dizzle', (tx) =>
    rows<{ provider: string; state: string }>(
      tx,
      sql`SELECT provider,state FROM research_provider_runs WHERE workspace_id='dizzle' AND job_id=${ctx.jobId}`,
    ),
  );
  expect(runs).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ provider: 'search', state: 'failed' }),
      expect.objectContaining({ provider: 'identity', state: 'unconfigured' }),
    ]),
  );
});
it('resumes an Openmart batch from its durable ID without another paid submission', async () => {
  let submits = 0,
    readyFlag = false;
  const http = transport({
    json: async (_p, path) => {
      if (path === '/api/v2/credit-balance') return { balance: 1000 };
      if (path === '/api/v1/task/batch/find_people') {
        submits++;
        return { batch_id: 'EXAMPLE-batch' };
      }
      if (path.endsWith('/status')) return { batch_ready: readyFlag };
      if (path.endsWith('/task_ids')) return ['EXAMPLE-task'];
      return {
        task_id: 'EXAMPLE-task',
        status: 'COMPLETED',
        data: [
          {
            first_name: 'Sam',
            last_name: 'Example',
            title: 'Registered Agent',
            email: { email: 'sam@contact.example', verified: true },
          },
        ],
      };
    },
  });
  const { service } = await ready('openmart', http),
    ctx = await context();
  ctx.location.website = 'https://business.example/';
  await expect(service.openmart(ctx)).rejects.toThrow('processing');
  readyFlag = true;
  const next = { ...(await context()), location: { ...ctx.location } };
  const restarted = new MeteredService(db, http, () => key, true);
  const claims = await restarted.openmart(next);
  expect(submits).toBe(1);
  expect(claims[0]).toMatchObject({
    role: 'registered_agent',
    association: 'unconfirmed',
    personConfidence: 55,
  });
  expect(claims.some((c) => c.role === 'owner')).toBe(false);
  expect(claims.every((c) => c.sourceUrl.includes('.example'))).toBe(true);
});
it('uses documented Openmart authentication/normalization contracts and refuses fixture/live mixing', async () => {
  let operation = '';
  const client = new OpenmartClient(
    key,
    transport({
      json: async (_p, path, input) => {
        operation = path;
        expect(input.credential).toBe(key);
        return { batch_id: 'EXAMPLE-batch' };
      },
    }),
  );
  await client.submit(
    {
      domain: 'business.example',
      name: 'EXAMPLE Store',
      city: 'Charlotte',
      state: 'NC',
      trackingId: 'EXAMPLE-track',
      title: 'Owner',
    },
    new AbortController().signal,
  );
  expect(operation).toContain('/find_people');
  const claims = openmartClaims(
    {
      task_id: 'EXAMPLE-task',
      status: 'COMPLETED',
      data: [
        {
          first_name: 'Jo',
          last_name: 'Example',
          title: 'President',
          email: { email: 'jo@store.example', verified: true },
        },
      ],
    },
    true,
  );
  expect(claims[0].role).toBe('officer');
  expect(claims[1].association).toBe('unconfirmed');
  expect(() => new MeteredService(db, new MeteredHttp(), () => key, true)).toThrow(
    'fixture transport',
  );
});
it('balances missing-field query strategies and keeps named owner/email research separate', () => {
  const input = {
    workspaceId: 'dizzle',
    locationId: location.id,
    name: 'EXAMPLE Shop',
    city: 'Charlotte',
    state: 'NC',
    website: 'https://business.example',
    phone: '+17045550101',
    missingFields: ['business_email', 'owner', 'buyer'],
    inputHash: 'EXAMPLE',
    budgetCents: 0,
  };
  const queries = researchQueries(input);
  expect(queries.slice(0, 3).join(' ')).toContain('email');
  expect(queries.slice(0, 3).join(' ')).toContain('owner');
  expect(queries.slice(0, 3).join(' ')).toContain('purchasing manager');
  expect(new Set(queries).size).toBe(queries.length);
  expect(
    researchQueries({ ...input, missingFields: ['owner_email'], personName: 'Sam Example' })
      .slice(0, 2)
      .join(' '),
  ).toContain('Sam Example');
});
it('distinguishes co-owners, managers, purchasing roles and officers while rejecting former/review claims', () => {
  const result = extractResearch(
    '<body>Sam Example - Co-owner. Jane Example - Store Manager. Pat Example - Purchasing Manager. Chris Example - President. Former Owner: Alice Example. <div class="google-review">Owner: Fake Example</div></body>',
    'https://business.example',
  );
  expect(result.claims).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ person: 'Sam Example', role: 'owner', roleDetail: 'co_owner' }),
      expect.objectContaining({
        person: 'Jane Example',
        role: 'manager',
        roleDetail: 'store_manager',
      }),
      expect.objectContaining({
        person: 'Pat Example',
        role: 'buyer',
        roleDetail: 'purchasing_manager',
      }),
      expect.objectContaining({ person: 'Chris Example', role: 'officer' }),
    ]),
  );
  expect(
    result.claims.some((c) => ['Alice Example', 'Fake Example'].includes(c.person ?? '')),
  ).toBe(false);
  expect(
    websiteAssociation(
      { ...location, name: 'Other business' },
      'EXAMPLE unrelated owner Sam Example',
    ).supported,
  ).toBe(false);
});
it('parses Nevada physical columns without guessing legal names, geography or store categories', () => {
  const cells = [
    ['1006464751-001', 38],
    ['TRL-0000-3604-4519', 117],
    ['EXAMPLE GAS & FOOD', 195],
    ['10 Example Road,', 407],
    ['LAS VEGAS', 566],
    ['NV', 643],
    ['89101-', 673],
  ].map(([text, x]) => ({ text: String(text), x: Number(x), y: 400 }));
  const [raw] = nevadaRows(cells, 1),
    record = nevadaDatasetRecord(
      raw,
      'https://nevada.example/list.pdf',
      '2020-01-01',
      'EXAMPLE-sha',
      true,
    );
  expect(record).toMatchObject({
    state: 'NV',
    city: 'LAS VEGAS',
    isExample: true,
    people: [],
    email: null,
  });
  expect(record.sourceDetails).toMatchObject({
    sourceRecordId: '1006464751-001',
    publicationDate: '2020-01-01',
    currentStatus: expect.stringContaining('Unknown'),
  });
  const moved = { ...raw, address: '20 Example Road', state: 'TX' };
  expect(
    nevadaDatasetRecord(moved, 'https://nevada.example/list.pdf', '2020-01-01', 'EXAMPLE', true)
      .state,
  ).toBe('TX');
  expect(
    nevadaDatasetRecord(moved, 'https://nevada.example/list.pdf', '2020-01-01', 'EXAMPLE', true).id,
  ).not.toBe(record.id);
  expect(() =>
    nevadaRows(
      cells.map((c) => (c.x === 407 ? { ...c, x: 200 } : c)),
      1,
    ),
  ).toThrow('format changed');
});
it('imports bounded Nevada snapshot pages idempotently and pins tenant/filter-aware cursors', async () => {
  let calls = 0;
  const snapshot = async () => {
    calls++;
    return {
      sourceUrl: 'https://nevada.example/list.pdf',
      indexUrl: 'https://nevada.example/',
      publicationDate: '2020-01-01',
      sha256: 'EXAMPLE-snapshot',
      requests: 3,
      pages: 1,
      duplicatePublishedIds: 0,
      records: [1, 2].map((n) => ({
        locationId: 'EXAMPLE-' + n,
        accountId: 'EXAMPLE-account-' + n,
        name: 'EXAMPLE NV ' + n,
        address: n + ' Example Street',
        city: 'LAS VEGAS',
        state: 'NV',
        zip: '89101',
        page: '1',
      })),
    };
  };
  const service = new StateSourceService(db, snapshot, true),
    input = { sourceId: 'nv-tobacco', city: 'Las Vegas', limit: 1, accessReviewed: true };
  const first = await service.import('local-admin', 'dizzle', input),
    second = await service.import('local-admin', 'dizzle', input);
  expect(first).toMatchObject({ count: 1, hasMore: true, requests: 3 });
  expect(second).toMatchObject({ count: 1, cached: true, requests: 0 });
  expect(second.id).toBe(first.id);
  expect(calls).toBe(1);
  const next = await service.import('local-admin', 'dizzle', {
    ...input,
    cursor: first.nextCursor,
  });
  expect(next).toMatchObject({ count: 1, hasMore: false });
  await expect(
    service.import('local-admin', 'dizzle', { ...input, city: 'Reno', cursor: first.nextCursor }),
  ).rejects.toThrow('different filters');
  await expect(
    service.import('local-admin', 'cheddr', { ...input, cursor: first.nextCursor }),
  ).rejects.toThrow('unavailable');
});
it('imports mapped authorized NC files with raw records, historical status and distinct officer/agent roles', async () => {
  const input = {
    sourceId: 'nc-sos-authorized',
    sourceUrl: 'https://ncsos.example/authorized.csv',
    publicationDate: '2020-01-01',
    license: 'EXAMPLE authorized public fixture reuse',
    accessReviewed: true,
    format: 'json',
    mapping: {
      id: 'SOSID',
      legalName: 'Entity',
      address: 'Street',
      city: 'Town',
      state: 'Region',
      registeredAgent: 'Agent',
      officers: 'Officers',
      status: 'Status',
    },
    content: JSON.stringify([
      {
        SOSID: 'EXAMPLE-NC-1',
        Entity: 'EXAMPLE NC Retail LLC',
        Street: '10 Example Street',
        Town: 'Charlotte',
        Region: 'NC',
        Agent: 'Sam Example',
        Officers: JSON.stringify([{ name: 'Jane Example', title: 'President' }]),
        Status: 'Dissolved',
      },
    ]),
  };
  const result = parseNorthCarolina(input, true);
  expect(result.records[0]).toMatchObject({
    isExample: true,
    state: 'NC',
    people: [
      { name: 'Sam Example', role: 'registered_agent' },
      { name: 'Jane Example', role: 'officer' },
    ],
  });
  expect(result.records[0].sourceDetails).toMatchObject({
    publicationDate: '2020-01-01',
    publishedStatus: 'Dissolved',
  });
  const outside = parseNorthCarolina(
    { ...input, content: input.content.replace('"Region":"NC"', '"Region":"SC"') },
    true,
  );
  expect(outside.records[0].state).toBe('SC');
  const service = new StateSourceService(db, undefined, true),
    first = await service.import('local-admin', 'dizzle', input),
    second = await service.import('local-admin', 'dizzle', input);
  expect(second.id).toBe(first.id);
  expect(() =>
    parseNorthCarolina({ ...input, sourceUrl: 'https://unapproved.example/records' }, false),
  ).toThrow('official');
  await expect(service.import('outsider', 'dizzle', input)).rejects.toThrow();
});

it('requeues a pending Openmart job durably and resumes through the existing worker without resubmission', async () => {
  let submits = 0,
    done = false;
  const http = transport({
    json: async (_provider, path) => {
      if (path === '/api/v2/credit-balance') return { balance: 1000 };
      if (path === '/api/v1/task/batch/find_people') {
        submits++;
        return { batch_id: 'EXAMPLE-durable-batch' };
      }
      if (path.endsWith('/status')) return { batch_ready: done };
      if (path.endsWith('/task_ids')) return ['EXAMPLE-durable-task'];
      return { task_id: 'EXAMPLE-durable-task', status: 'COMPLETED', data: [] };
    },
  });
  const previous = process.env.OPENMART_API_KEY;
  process.env.OPENMART_API_KEY = key;
  try {
    await scoped(db, 'dizzle', (tx) =>
      tx.execute(
        sql`UPDATE store_locations SET website='https://pending-openmart.example/' WHERE workspace_id='dizzle' AND id=${location.id}`,
      ),
    );
    const { service } = await ready('openmart', http);
    const batch = await new EnrichmentService(db).create(
      'local-admin',
      'dizzle',
      {
        mode: 'all',
        fullResearch: true,
        sourceSelection: ['openmart'],
        providers: ['openmart'],
        requestedFields: ['owner_email'],
        locationIds: [location.id],
        maxLeads: 1,
        maxRequests: 30,
      },
      randomUUID(),
    );
    const runtime = { ...fixtureEnrichmentRuntime(), metered: service };
    await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
    const [first] = await scoped(db, 'dizzle', (tx) =>
      rows<{ id: string; state: string; checkpoint: { retryAfter: string } }>(
        tx,
        sql`SELECT id,state,checkpoint FROM enrichment_jobs WHERE workspace_id='dizzle' AND batch_id=${batch.id}`,
      ),
    );
    const diagnostics = await scoped(db, 'dizzle', (tx) =>
      rows(
        tx,
        sql`SELECT provider,state,error FROM research_provider_runs WHERE workspace_id='dizzle' AND job_id=${first.id}`,
      ),
    );
    expect(first.state, JSON.stringify(diagnostics)).toBe('queued');
    expect(first.checkpoint.retryAfter).toBeTruthy();
    expect(submits).toBe(1);
    await runEnrichmentBatch(db, 'dizzle', batch.id, runtime);
    expect(submits).toBe(1);
    done = true;
    await scoped(db, 'dizzle', (tx) =>
      tx.execute(
        sql`UPDATE enrichment_jobs SET checkpoint=jsonb_set(checkpoint,'{retryAfter}',to_jsonb((now()-interval '1 second')::text)) WHERE workspace_id='dizzle' AND id=${first.id}`,
      ),
    );
    await runEnrichmentBatch(db, 'dizzle', batch.id, {
      ...fixtureEnrichmentRuntime(),
      metered: new MeteredService(db, http, () => key, true),
    });
    const [last] = await scoped(db, 'dizzle', (tx) =>
      rows<{ state: string }>(
        tx,
        sql`SELECT state FROM enrichment_jobs WHERE workspace_id='dizzle' AND id=${first.id}`,
      ),
    );
    expect(last.state).not.toBe('queued');
    expect(submits).toBe(1);
    expect((await service.status('local-admin', 'dizzle')).usage[0].state).toBe('success');
  } finally {
    await scoped(db, 'dizzle', (tx) =>
      tx.execute(
        sql`UPDATE store_locations SET website=${location.website} WHERE workspace_id='dizzle' AND id=${location.id}`,
      ),
    );
    if (previous === undefined) delete process.env.OPENMART_API_KEY;
    else process.env.OPENMART_API_KEY = previous;
  }
});

it('rechecks cancellation and approval after waiting for a host request slot', async () => {
  let calls = 0;
  const http = transport({
    json: async (_provider, path) => {
      if (path === '/account.json') return { total_searches_left: 100 };
      calls++;
      return { organic_results: [] };
    },
  });
  const { service } = await ready('search', http),
    ctx = await context();
  const auth = (await service.status('local-admin', 'dizzle')).authorizations[0];
  ctx.beforeRequest = async () => {
    await service.command('local-admin', 'dizzle', {
      action: 'revoke',
      provider: 'search',
      approvalId: auth.id,
    });
  };
  await expect(
    service.search(ctx)!.search('EXAMPLE predispatch revoke', ctx.signal),
  ).rejects.toThrow('before dispatch');
  expect(calls).toBe(0);
  expect((await service.status('local-admin', 'dizzle')).usage[0].state).toBe('failed');
});

it('withholds any credential echoed by a provider response from history and API status', async () => {
  const { service } = await ready(
    'search',
    transport({
      json: async (_p, path) =>
        path === '/account.json'
          ? { total_searches_left: 100 }
          : {
              organic_results: [
                { link: 'https://store.example/', title: 'EXAMPLE store', snippet: key },
              ],
            },
    }),
  );
  const ctx = await context();
  await expect(
    service.search(ctx)!.search('EXAMPLE sensitive response', ctx.signal),
  ).rejects.toThrow('sensitive');
  const status = await service.status('local-admin', 'dizzle');
  expect(JSON.stringify(status)).not.toContain(key);
  expect(status.usage[0].state).toBe('uncertain');
});

it('does not collect restricted directories merely because they appear in search results', async () => {
  let calls = 0;
  await expect(
    researchWebsite({
      website: 'https://www.bbb.org/profile/store',
      maxPages: 2,
      signal: new AbortController().signal,
      transport: {
        get: async () => {
          calls++;
          throw Error('EXAMPLE forbidden request');
        },
      },
    }),
  ).rejects.toThrow('authorized API');
  expect(calls).toBe(0);
  const ctx = await context();
  ctx.search = {
    search: async () => [
      {
        url: 'https://www.bbb.org/profile/store',
        title: 'EXAMPLE restricted',
        snippet: 'Unsupported owner claim',
      },
      { url: 'https://permitted.example/', title: 'EXAMPLE public business page', snippet: '' },
    ],
  };
  ctx.website = async (options) => {
    if (options.website.includes('bbb.org'))
      throw new SourceError('SOURCE_BLOCKED', 'EXAMPLE directory access is restricted');
    return fixtureEnrichmentRuntime().website(options);
  };
  await processResearchStages(['search'], ctx);
  const pages = await scoped(db, 'dizzle', (tx) =>
    rows<{ page: { url: string; status: string } }>(
      tx,
      sql`SELECT page FROM research_pages WHERE workspace_id='dizzle' AND job_id=${ctx.jobId}`,
    ),
  );
  expect(pages.some((p) => p.page.url.includes('bbb.org') && p.page.status === 'restricted')).toBe(
    true,
  );
  expect(
    pages.some((p) => p.page.url.includes('permitted.example') && p.page.status === 'success'),
  ).toBe(true);
});

it('continues independent website recovery after a search API failure', async () => {
  const ctx = await context();
  ctx.location.website = 'https://outdated-recovery.example/';
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE store_locations SET website=${ctx.location.website} WHERE workspace_id='dizzle' AND id=${ctx.location.id}`,
    ),
  );
  ctx.search = {
    search: async () => {
      throw new MeteredApiError(503);
    },
  };
  ctx.website = async (options) => {
    const page = extractResearch(
      `<body>${ctx.location.name} ${ctx.location.address} ${ctx.location.city} ${ctx.location.state} ${ctx.location.phone}</body>`,
      options.website,
    );
    return { pages: [page], requests: 0, limited: false, remaining: [] };
  };
  const page = {
    url: ctx.location.website,
    title: '',
    status: 'failed',
    error: 'ENOTFOUND',
    retrievedAt: new Date().toISOString(),
    hash: '',
    claims: [],
    links: [],
    depth: 0,
    bytes: 0,
    failureCategory: 'dns_failure' as const,
    retryEligible: false,
  };
  const result = await resolveBusinessWebsite(
    ctx,
    { pages: [page], requests: 0, limited: false, remaining: [] },
    'failed',
  );
  expect(result.corrected).toBe(1);
  const queue = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT id FROM lead_review_items WHERE workspace_id='dizzle' AND location_id=${ctx.location.id} AND kind='evidence' AND evidence->>'provider'='search'`,
    ),
  );
  expect(queue).toHaveLength(1);
});

it.each(['after-query', 'before-query'])(
  'processes saved result pages when the shared query cap is reached %s',
  async (when) => {
    const ctx = await context();
    ctx.location.name = 'EXAMPLE partial results ' + randomUUID();
    ctx.requestedFields = ['buyer'];
    ctx.settings = ResearchSettings.parse({ ...ctx.settings, maxSearches: 2 });
    const hits = [
      {
        url: 'https://partial-results.example/contact',
        title: 'EXAMPLE public contact',
        snippet: '',
      },
    ];
    await scoped(db, 'dizzle', async (tx) => {
      await tx.execute(
        sql`DELETE FROM research_attempts WHERE workspace_id='dizzle' AND location_id=${ctx.location.id} AND provider='search-query'`,
      );
      if (when === 'before-query')
        await tx.execute(
          sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result) VALUES(${randomUUID()},'dizzle',${ctx.location.id},'search-query',${randomUUID()},'success',${JSON.stringify({ hits, query: 'EXAMPLE completed website-recovery query' })}::jsonb)`,
        );
    });
    let queries = 0,
      pages = 0;
    ctx.search = {
      metered: true,
      search: async () => {
        queries++;
        if (when === 'after-query' && queries === 1) return hits;
        throw new AppError('BUDGET_LIMIT', 'EXAMPLE shared query cap reached', 422);
      },
    };
    ctx.website = async (options) => {
      pages++;
      return {
        pages: [
          extractResearch(
            `<body>${ctx.location.name} ${ctx.location.address} ${ctx.location.city} ${ctx.location.state} ${ctx.location.phone}<a href="mailto:retained@partial-results.example">Contact</a></body>`,
            options.website,
          ),
        ],
        requests: 0,
        limited: false,
        remaining: [],
      };
    };
    await processResearchStages(['search'], ctx);
    expect(queries).toBe(when === 'after-query' ? 2 : 1);
    expect(pages).toBe(1);
    const runs = await scoped(db, 'dizzle', (tx) =>
      rows(
        tx,
        sql`SELECT state,result FROM research_provider_runs WHERE workspace_id='dizzle' AND job_id=${ctx.jobId} AND provider='search'`,
      ),
    );
    expect(runs[0]).toMatchObject({ state: 'limited', result: { limitReason: 'BUDGET_LIMIT' } });
    const emails = await scoped(db, 'dizzle', (tx) =>
      rows(
        tx,
        sql`SELECT e.email FROM contact_emails e JOIN contacts c ON c.workspace_id=e.workspace_id AND c.id=e.contact_id WHERE e.workspace_id='dizzle' AND c.location_id=${ctx.location.id} AND e.email='retained@partial-results.example'`,
      ),
    );
    expect(emails).toHaveLength(1);
  },
);

it('retains completed page claims when the public-page request cap is reached', async () => {
  const ctx = await context();
  ctx.location.name = 'EXAMPLE bounded pages ' + randomUUID();
  ctx.requestedFields = ['buyer'];
  ctx.search = {
    search: async () => [
      { url: 'https://bounded-page.example/contact', title: 'EXAMPLE public contact', snippet: '' },
      { url: 'https://bounded-page.example/team', title: 'EXAMPLE public team', snippet: '' },
    ],
  };
  let pages = 0;
  ctx.website = async (options) => {
    if (++pages > 1) throw new AppError('BUDGET_LIMIT', 'EXAMPLE public page cap reached', 422);
    return {
      pages: [
        extractResearch(
          `<body>${ctx.location.name} ${ctx.location.address} ${ctx.location.city} ${ctx.location.state} ${ctx.location.phone}<a href="mailto:kept@bounded-page.example">Contact</a></body>`,
          options.website,
        ),
      ],
      requests: 0,
      limited: false,
      remaining: [],
    };
  };
  await processResearchStages(['search'], ctx);
  expect(pages).toBe(2);
  const emails = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT e.email FROM contact_emails e JOIN contacts c ON c.workspace_id=e.workspace_id AND c.id=e.contact_id WHERE e.workspace_id='dizzle' AND c.location_id=${ctx.location.id} AND e.email='kept@bounded-page.example'`,
    ),
  );
  expect(emails).toHaveLength(1);
  const runs = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT state,result FROM research_provider_runs WHERE workspace_id='dizzle' AND job_id=${ctx.jobId} AND provider='search'`,
    ),
  );
  expect(runs[0]).toMatchObject({ state: 'limited', result: { limitReason: 'BUDGET_LIMIT' } });
});

it('keeps a location-matched search listing in review instead of replacing the official URL', async () => {
  const [target] = await scoped(db, 'dizzle', (tx) =>
    rows<StageContext['location']>(
      tx,
      sql`SELECT * FROM store_locations WHERE workspace_id='dizzle' AND is_example=true AND id<>${location.id} ORDER BY id LIMIT 1`,
    ),
  );
  const ctx = await context(target);
  ctx.location.website ||= 'https://unavailable-official.example/';
  await scoped(db, 'dizzle', (tx) =>
    tx.execute(
      sql`UPDATE store_locations SET website=${ctx.location.website} WHERE workspace_id='dizzle' AND id=${ctx.location.id}`,
    ),
  );
  const directory = 'https://directory.example/nevada/las-vegas/example-store';
  ctx.search = {
    search: async () => [{ url: directory, title: 'EXAMPLE directory listing', snippet: '' }],
  };
  const failed = (url: string) => ({
    url,
    title: '',
    status: 'failed' as const,
    error: 'ENOTFOUND',
    retrievedAt: new Date().toISOString(),
    hash: '',
    claims: [],
    links: [],
    depth: 0,
    bytes: 0,
    failureCategory: 'dns_failure' as const,
    retryEligible: false,
  });
  ctx.website = async (options) => ({
    pages: [
      options.website === directory
        ? extractResearch(
            `<body>${ctx.location.name} ${ctx.location.address} ${ctx.location.city} ${ctx.location.state} ${ctx.location.phone}</body>`,
            directory,
          )
        : failed(options.website),
    ],
    requests: 0,
    limited: false,
    remaining: [],
  });
  const result = await resolveBusinessWebsite(
    ctx,
    { pages: [failed(ctx.location.website)], requests: 0, limited: false, remaining: [] },
    'failed',
  );
  expect(result.corrected).toBe(0);
  const [stored] = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT website FROM store_locations WHERE workspace_id='dizzle' AND id=${ctx.location.id}`,
    ),
  );
  expect(stored.website).toBe(ctx.location.website);
  const reviews = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT state,evidence FROM lead_review_items WHERE workspace_id='dizzle' AND location_id=${ctx.location.id} AND proposal=${directory}`,
    ),
  );
  expect(reviews[0]).toMatchObject({
    state: 'pending',
    evidence: { requiresOfficialWebsiteReview: true },
  });
});

it('does not promote a third-party publisher inbox into a supported store email', async () => {
  const ctx = await context();
  ctx.location.name = 'EXAMPLE publisher inbox ' + randomUUID();
  ctx.location.website = 'https://official-store.example/';
  ctx.requestedFields = ['buyer'];
  const url = 'https://listings.publisher-directory.example/store';
  ctx.search = { search: async () => [{ url, title: 'EXAMPLE directory', snippet: '' }] };
  ctx.website = async () => ({
    pages: [
      extractResearch(
        `<body>${ctx.location.name} ${ctx.location.address} ${ctx.location.city} ${ctx.location.state} ${ctx.location.phone}<a href="mailto:support@publisher-directory.example">Directory support</a></body>`,
        url,
      ),
    ],
    requests: 0,
    limited: false,
    remaining: [],
  });
  await processResearchStages(['search'], ctx);
  const emails = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT e.association,e.email_business_confidence FROM contact_emails e JOIN contacts c ON c.workspace_id=e.workspace_id AND c.id=e.contact_id WHERE e.workspace_id='dizzle' AND c.location_id=${ctx.location.id} AND e.email='support@publisher-directory.example'`,
    ),
  );
  expect(emails[0]).toMatchObject({ association: 'unconfirmed' });
  expect(Number(emails[0].email_business_confidence)).toBeLessThanOrEqual(55);
});

it('removes reverted website corrections from metered contribution metrics', async () => {
  const { service } = await ready();
  const ctx = await context();
  await service.search(ctx)!.search('EXAMPLE website metric ' + randomUUID(), ctx.signal);
  const original = 'https://original-metrics.example/';
  const replacement = 'https://replacement-metrics.example/';
  await scoped(db, 'dizzle', async (tx) => {
    await tx.execute(
      sql`DELETE FROM lead_corrections WHERE workspace_id='dizzle' AND location_id=${ctx.location.id} AND field='website'`,
    );
    await tx.execute(
      sql`UPDATE store_locations SET website=${original} WHERE workspace_id='dizzle' AND id=${ctx.location.id}`,
    );
    await tx.execute(
      sql`INSERT INTO website_candidates(id,workspace_id,location_id,url,origin,source_url,input_hash,state) VALUES(${randomUUID()},'dizzle',${ctx.location.id},${replacement},'search-index',${replacement},${randomUUID()},'approved')`,
    );
    await correctLocation(
      tx,
      'dizzle',
      { id: ctx.location.id, website: original },
      'website',
      replacement,
      {
        authority: 'supported',
        sourceUrl: replacement,
        note: 'EXAMPLE supported correction fixture.',
      },
    );
  });
  const supported = await service.status('local-admin', 'dizzle');
  expect(supported.metrics).toHaveLength(1);
  expect(supported.metrics[0].new_websites).toBe(1);
  await scoped(db, 'dizzle', (tx) =>
    correctLocation(
      tx,
      'dizzle',
      { id: ctx.location.id, website: replacement },
      'website',
      original,
      {
        authority: 'human',
        actor: 'local-admin',
        sourceUrl: original,
        note: 'EXAMPLE rollback preserves the original URL.',
      },
    ),
  );
  const reverted = await service.status('local-admin', 'dizzle');
  expect(reverted.metrics[0].new_websites).toBe(0);
});
