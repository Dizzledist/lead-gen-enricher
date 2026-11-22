import { beforeAll, afterAll, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, rows, scoped, sql, type Database } from '@businessos/db';
import { DEFAULT_SEARCH, DatasetRecord, websiteAssociation, ResearchClaim } from '@businessos/core';
import {
  extractResearch,
  SourceError,
  FixtureSerpApiSearch,
  SerpApiSearch,
  serpApiRequest,
  fetchPublicRecords,
  publicRecordUrl,
  PreparedEnrichmentAdapter,
  subdivideOsmPartition,
  type WebsiteOptions,
  type JsonTransport,
} from '@businessos/providers';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { fixtureDiscoveryRuntime, fixtureRecord } from '../apps/server/src/discovery/test-fixtures';
import { fixtureEnrichmentRuntime } from '../apps/server/src/enrichment/test-fixtures';
import {
  runEnrichmentBatch,
  pendingEnrichment,
  type EnrichmentRuntime,
} from '../apps/server/src/enrichment/engine';
import { PipelineService, reconcilePipelines } from '../apps/server/src/pipeline/service';
import { RecoveryService } from '../apps/server/src/enrichment/recovery-service';
import { CoverageService } from '../apps/server/src/enrichment/coverage-service';
let db: Database,
  seq = 0;
beforeAll(async () => {
  db = await connectDatabase({ mode: 'portable', memory: true });
  await migrate(db);
  await seed(db);
});
afterAll(async () => {
  await db.close();
});
function record() {
  const n = ++seq;
  return {
    ...fixtureRecord('overture', 'recovery-' + n),
    name: 'EXAMPLE Recovery ' + n,
    address: n + ' Example Avenue',
    phone: '+17045550101',
    website: 'https://old' + n + '.example/',
    latitude: 35.2,
  };
}
async function create(r = record()) {
  const runtime = fixtureDiscoveryRuntime();
  runtime.adapters.overture = {
    id: 'overture',
    discoverPage: async () => ({
      records: [r],
      cursor: null,
      done: true,
      requests: 1,
      scanned: 1,
      rejected: 0,
      warnings: [],
    }),
  };
  const b = new BusinessService(db, runtime),
    job = await b.createJob(
      'local-admin',
      'dizzle',
      {
        ...DEFAULT_SEARCH,
        name: r.name,
        sources: ['overture'],
        workflowMode: 'discovery_enrichment',
        enrichment: { includeExamples: true, maxPages: 4, maxRequests: 40, batchSize: 1 },
      },
      randomUUID(),
    );
  await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
  await reconcilePipelines(db);
  const parent = (await new PipelineService(db).list('local-admin', 'dizzle')).find(
      (p) => p.discovery_job_id === job.id,
    )!,
    leads = await b.results('local-admin', 'dizzle', job.id);
  return { r, job, parent, locationId: leads[0].id };
}
async function drain(runtime = fixtureEnrichmentRuntime()) {
  for (let i = 0; i < 5; i++) {
    await reconcilePipelines(db);
    const pending = await pendingEnrichment(db);
    if (!pending.length) return;
    for (const b of pending) await runEnrichmentBatch(db, b.workspaceId, b.id, runtime);
    await reconcilePipelines(db);
  }
}
function recoveredRuntime(
  r: ReturnType<typeof record>,
  url: string,
  weak = false,
): EnrichmentRuntime {
  return {
    ...fixtureEnrichmentRuntime(),
    website: async (options: WebsiteOptions) => {
      if (options.website !== url)
        return {
          pages: [
            {
              url: options.website,
              title: '',
              status: 'failed',
              error: 'ENOTFOUND: fixture old URL',
              retrievedAt: new Date().toISOString(),
              hash: '',
              claims: [],
              links: [],
              depth: 0,
              bytes: 0,
              failureCategory: 'dns_failure',
              retryEligible: false,
            },
          ],
          requests: 0,
          limited: false,
          remaining: [],
        };
      const p = extractResearch(
        `<title>${r.name}</title><body>${r.name} ${weak ? '' : r.address} ${r.city} ${r.state} ${weak ? '' : r.phone}<p>Grace Example - Owner</p><a href="mailto:hello@recovered.example">Business contact</a></body>`,
        url,
      );
      await options.onPage?.(p);
      return { pages: [p], requests: 0, limited: false, remaining: [] };
    },
  };
}
async function importWebsite(r: ReturnType<typeof record>, url: string) {
  return new CoverageService(db).import('local-admin', 'dizzle', {
    provider: 'identity',
    sourceName: 'EXAMPLE permitted website record',
    sourceUrl: 'https://registry.example/',
    license: 'EXAMPLE licensed fixture',
    accessReviewed: true,
    format: 'json',
    content: JSON.stringify([
      DatasetRecord.parse({
        id: randomUUID(),
        legalName: r.name,
        address: r.address,
        city: r.city,
        state: r.state,
        phone: r.phone,
        website: url,
        sourceUrl: 'https://registry.example/record',
        observedAt: new Date().toISOString(),
        isExample: true,
      }),
    ]),
  });
}
it('requires location evidence beyond a name, email or shared chain phone', () => {
  const s = {
    name: 'Sample Store',
    address: '12 Oak Street',
    city: 'Charlotte',
    state: 'NC',
    phone: '+17045550101',
  };
  expect(websiteAssociation(s, 'Sample Store hello@store.test').supported).toBe(false);
  expect(websiteAssociation(s, 'Sample Store 7045550101 Denver').supported).toBe(false);
  expect(websiteAssociation(s, 'Sample Store 12 Oak Street Charlotte NC').supported).toBe(true);
});
it('extracts explicit current ownership and purchasing statements without promoting a founder or historical owner', () => {
  const page = extractResearch(
    '<body>This shop is owned and operated by Ada Example. Our purchasing manager is Lee Example. It was formerly owned by Pat Former. Jo Founder - Founder</body>',
    'https://roles.example/',
  );
  expect(page.claims.some((c) => c.person === 'Ada Example' && c.role === 'owner')).toBe(true);
  expect(page.claims.some((c) => c.person === 'Lee Example' && c.role === 'buyer')).toBe(true);
  expect(page.claims.some((c) => c.person === 'Pat Former')).toBe(false);
  expect(page.claims.find((c) => c.person === 'Jo Founder')?.roleConfidence).toBeLessThan(85);
});
it('does not promote embedded customer reviews into business owner claims', () => {
  const page = extractResearch(
    '<body><div class="ti-widget">Fictional Reviewer says Pat Example is the owner. Email private@review.example</div><p>Our general manager is Ada Example.</p></body>',
    'https://business.example/',
  );
  expect(page.claims.some((c) => c.person === 'Pat Example')).toBe(false);
  expect(page.claims.some((c) => c.person === 'Ada Example' && c.role === 'manager')).toBe(true);
});
it('recovers a supported alternative automatically and preserves original source evidence', async () => {
  const p = await create(),
    url = 'https://recovered' + seq + '.example/';
  await importWebsite(p.r, url);
  await drain(recoveredRuntime(p.r, url));
  const [location] = await scoped(db, 'dizzle', (tx) =>
    rows<{ website: string }>(
      tx,
      sql`SELECT website FROM store_locations WHERE workspace_id='dizzle' AND id=${p.locationId}`,
    ),
  );
  expect(location.website).toBe(url);
  const evidence = await scoped(db, 'dizzle', (tx) =>
    rows<{ normalized: { website: string } }>(
      tx,
      sql`SELECT o.normalized FROM source_observations o JOIN source_records s ON s.id=o.source_record_id AND s.workspace_id=o.workspace_id WHERE o.workspace_id='dizzle' AND s.location_id=${p.locationId}`,
    ),
  );
  expect(evidence[0].normalized.website).toBe(p.r.website);
  const recovery = await new RecoveryService(db).list('local-admin', 'dizzle', p.locationId);
  expect(recovery.corrections).toHaveLength(1);
  expect(recovery.candidates.some((c) => c.state === 'approved')).toBe(true);
  expect(
    (
      await scoped(db, 'dizzle', (tx) =>
        rows(
          tx,
          sql`SELECT e.id FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id='dizzle' AND c.location_id=${p.locationId} AND e.email='hello@recovered.example'`,
        ),
      )
    ).length,
  ).toBe(1);
});
it('keeps uncertain alternatives pending and queues research atomically after human approval', async () => {
  const p = await create(),
    url = 'https://uncertain' + seq + '.example/';
  await importWebsite(p.r, url);
  await drain(recoveredRuntime(p.r, url, true));
  const service = new RecoveryService(db),
    list = await service.list('local-admin', 'dizzle', p.locationId),
    review = list.reviews.find((r) => r.proposal === url)!;
  expect(review.state).toBe('pending');
  const [before] = await scoped(db, 'dizzle', (tx) =>
    rows<{ website: string }>(
      tx,
      sql`SELECT website FROM store_locations WHERE workspace_id='dizzle' AND id=${p.locationId}`,
    ),
  );
  expect(before.website).toBe(p.r.website);
  await expect(
    service.decide('local-admin', 'dizzle', {
      id: review.id,
      revision: 0,
      decision: 'approve',
      note: 'EXAMPLE association checked against independent evidence.',
    }),
  ).rejects.toThrow('access terms');
  const result = await service.decide('local-admin', 'dizzle', {
    id: review.id,
    revision: 0,
    decision: 'approve',
    note: 'EXAMPLE association and public access reviewed.',
    accessReviewed: true,
  });
  expect(result.parentId).toBeTruthy();
  await expect(
    service.decide('local-admin', 'dizzle', {
      id: review.id,
      revision: 0,
      decision: 'approve',
      note: 'EXAMPLE duplicate approval attempt.',
      accessReviewed: true,
    }),
  ).rejects.toThrow('changed');
  await drain(recoveredRuntime(p.r, url, true));
  const correction = (await service.list('local-admin', 'dizzle', p.locationId)).corrections[0];
  expect(correction.authority).toBe('human');
});
it('never follows an alternative to route around a published source restriction', async () => {
  const p = await create(),
    url = 'https://restricted-alternative' + seq + '.example/';
  await importWebsite(p.r, url);
  const runtime = recoveredRuntime(p.r, url);
  let calls = 0;
  runtime.website = async (options) => {
    calls++;
    return {
      pages: [
        {
          url: options.website,
          title: '',
          status: 'restricted',
          error: 'ROBOTS_RESTRICTED: EXAMPLE exclusion',
          retrievedAt: new Date().toISOString(),
          hash: '',
          claims: [],
          links: [],
          depth: 0,
          bytes: 0,
        },
      ],
      requests: 0,
      limited: false,
      remaining: [],
    };
  };
  await drain(runtime);
  expect(calls).toBe(1);
  const list = await new RecoveryService(db).list('local-admin', 'dizzle', p.locationId);
  expect(list.candidates.some((c) => c.url === url && c.state === 'blocked')).toBe(true);
});
it('checks a published domain move as a separate website and applies only independently supported evidence', async () => {
  const p = await create(),
    url = 'https://moved' + seq + '.example/',
    runtime = recoveredRuntime(p.r, url),
    original = runtime.website;
  runtime.website = async (options) =>
    options.website === p.r.website
      ? {
          pages: [
            {
              url: options.website,
              title: '',
              status: 'restricted',
              error: 'DOMAIN_RESTRICTED: EXAMPLE domain move requires independent access checks',
              proposedUrl: url,
              retrievedAt: new Date().toISOString(),
              hash: '',
              claims: [],
              links: [],
              depth: 0,
              bytes: 0,
            },
          ],
          requests: 0,
          limited: false,
          remaining: [],
        }
      : original(options);
  await drain(runtime);
  const [saved] = await scoped(db, 'dizzle', (tx) =>
    rows<{ website: string }>(
      tx,
      sql`SELECT website FROM store_locations WHERE workspace_id='dizzle' AND id=${p.locationId}`,
    ),
  );
  expect(saved.website).toBe(url);
});
it('retains approved website/category corrections during repeated discovery and exports provenance', async () => {
  const p = await create();
  await drain();
  const service = new RecoveryService(db),
    url = 'https://manual' + seq + '.example/';
  const proposal = await service.propose('local-admin', 'dizzle', {
    locationId: p.locationId,
    kind: 'website',
    proposal: url,
    sourceUrl: 'https://registry.example/proof',
    note: 'EXAMPLE human website correction.',
  });
  await service.decide('local-admin', 'dizzle', {
    id: proposal.id,
    revision: 0,
    decision: 'approve',
    note: 'EXAMPLE manually confirmed association and access.',
    accessReviewed: true,
  });
  const category = await service.propose('local-admin', 'dizzle', {
    locationId: p.locationId,
    kind: 'category',
    proposal: 'CBD stores',
    sourceUrl: 'https://registry.example/category',
    note: 'EXAMPLE store category reviewed.',
  });
  await service.decide('local-admin', 'dizzle', {
    id: category.id,
    revision: 0,
    decision: 'approve',
    note: 'EXAMPLE published category evidence checked.',
  });
  const duplicate = await create(p.r),
    lead = (await new BusinessService(db).results('local-admin', 'dizzle', duplicate.job.id))[0];
  expect(lead.website).toBe(url);
  expect(lead.categoryReviewed).toBe(true);
  expect(
    lead.corrections?.some((c) => c.field === 'website' && c.originalValue === p.r.website),
  ).toBe(true);
  await drain();
});
it('rejects cross-workspace proposals and stale reviews without changing records', async () => {
  const p = await create();
  await drain();
  const service = new RecoveryService(db);
  await expect(
    service.propose('nobody', 'dizzle', {
      locationId: p.locationId,
      kind: 'evidence',
      note: 'EXAMPLE inaccessible evidence.',
    }),
  ).rejects.toThrow('permission');
  await expect(
    service.propose('local-admin', 'cheddr', {
      locationId: p.locationId,
      kind: 'website',
      proposal: 'https://wrong.example/',
      sourceUrl: 'https://registry.example/',
      note: 'EXAMPLE foreign location.',
    }),
  ).rejects.toThrow('not found');
  await expect(
    service.propose('local-admin', 'dizzle', {
      locationId: p.locationId,
      kind: 'website',
      proposal: 'https://127.0.0.1/',
      sourceUrl: 'https://registry.example/',
      note: 'EXAMPLE unsafe destination.',
    }),
  ).rejects.toThrow('public HTTPS');
});
it('resolving an email review does not claim verification or change its association', async () => {
  const p = await create();
  await drain();
  const service = new RecoveryService(db),
    review = (await service.list('local-admin', 'dizzle', p.locationId)).reviews.find(
      (r) => r.kind === 'email',
    )!;
  expect(review).toBeTruthy();
  await service.decide('local-admin', 'dizzle', {
    id: review.id,
    revision: 0,
    decision: 'resolve',
    note: 'EXAMPLE still missing a permitted verification source.',
  });
  const [email] = await scoped(db, 'dizzle', (tx) =>
    rows<{ deliverability: string; review_status: string }>(
      tx,
      sql`SELECT * FROM contact_emails WHERE workspace_id='dizzle' AND id=${review.related_id}`,
    ),
  );
  expect(email.deliverability).toBe('unknown');
  expect(email.review_status).toBe('unreviewed');
});
it('uses one bounded parent for retrying selected unresolved leads and preserves idempotence', async () => {
  const first = await create(),
    second = await create();
  await drain();
  const service = new RecoveryService(db),
    key = randomUUID(),
    input = { locationIds: [first.locationId, second.locationId], maxRequests: 12, maxPages: 3 },
    a = await service.retry('local-admin', 'dizzle', input, key),
    b = await service.retry('local-admin', 'dizzle', input, key);
  expect(a.parentIds).toHaveLength(1);
  expect(b.parentIds).toEqual(a.parentIds);
  const parent = (await new PipelineService(db).list('local-admin', 'dizzle')).find(
    (p) => p.id === a.parentIds[0],
  )!;
  expect(parent.config.enrichment.maxRequests).toBe(12);
  expect(parent.config.enrichment.retryMissing).toBe(true);
  await expect(
    service.retry('local-admin', 'dizzle', { ...input, maxRequests: 14 }, key),
  ).rejects.toThrow('different');
  await drain();
});
it('fences an in-flight website result when a human correction supersedes its input', async () => {
  const p = await create(),
    runtime = fixtureEnrichmentRuntime();
  let entered!: () => void, release!: () => void;
  const started = new Promise<void>((r) => (entered = r)),
    finish = new Promise<void>((r) => (release = r));
  runtime.website = async (options) => {
    entered();
    await finish;
    return {
      pages: [
        extractResearch(
          '<body><a href="mailto:stale@old.example">Old wrong website</a></body>',
          options.website,
        ),
      ],
      requests: 0,
      limited: false,
      remaining: [],
    };
  };
  const [batch] = await pendingEnrichment(db),
    worker = runEnrichmentBatch(db, batch.workspaceId, batch.id, runtime);
  await started;
  const service = new RecoveryService(db),
    r = await service.propose('local-admin', 'dizzle', {
      locationId: p.locationId,
      kind: 'website',
      proposal: 'https://new-approved.example/',
      sourceUrl: 'https://registry.example/proof',
      note: 'EXAMPLE correction during active work.',
    });
  await service.decide('local-admin', 'dizzle', {
    id: r.id,
    revision: 0,
    decision: 'approve',
    note: 'EXAMPLE identity and access confirmed.',
    accessReviewed: true,
  });
  release();
  await worker;
  const stale = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT e.id FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id='dizzle' AND c.location_id=${p.locationId} AND e.email='stale@old.example'`,
    ),
  );
  expect(stale).toHaveLength(0);
  await drain();
});
it('parses and caches fixture search evidence while snippets cannot create claims', async () => {
  const client = new FixtureSerpApiSearch(async () => ({
    organic_results: [
      {
        title: 'EXAMPLE business',
        link: 'https://official.example/',
        snippet: 'An uncorroborated owner claim',
      },
    ],
  }));
  const hits = await client.search('EXAMPLE business official site', new AbortController().signal);
  expect(hits[0]).not.toHaveProperty('claims');
  expect(serpApiRequest('EXAMPLE query', 'EXAMPLE_KEY').searchParams.get('engine')).toBe('google');
  await expect(client.search('Real Business', new AbortController().signal)).rejects.toThrow(
    'EXAMPLE',
  );
  await expect(
    new SerpApiSearch('configured-but-unapproved', {
      enabled: true,
      approvedCents: 100,
      spentCents: 0,
      requests: 0,
      maxRequests: 10,
    }).search('EXAMPLE business', new AbortController().signal),
  ).rejects.toThrow('disabled');
});
it('imports a practical licensed dataset with provenance, a cursor and preserved legal roles', async () => {
  const http: JsonTransport = {
    json: async <T>(url: string) =>
      (url.includes('/api/views/')
        ? { licenseId: 'PUBLIC_DOMAIN', rowsUpdatedAt: 1700000000 }
        : [
            {
              licensee_name: 'EXAMPLE License LLC',
              doing_business_as: 'EXAMPLE Tobacco',
              license_no: 'EXAMPLE-1',
              expires: '2020-01-01T00:00:00.000',
              street_address: '1 Example Avenue',
              city: 'Denver',
              state: 'CO',
              zip: '00000',
            },
            {
              licensee_name: 'EXAMPLE Second LLC',
              license_no: 'EXAMPLE-2',
              street_address: '2 Example Avenue',
              city: 'Denver',
              state: 'CO',
            },
          ]) as T,
  };
  const request = { sourceId: 'co-tobacco', city: 'Denver', limit: 1, accessReviewed: true },
    result = await fetchPublicRecords(request, new AbortController().signal, http, true);
  expect(result.hasMore).toBe(true);
  expect(result.records[0].isExample).toBe(true);
  expect(result.records[0].people).toHaveLength(0);
  expect(result.records[0].email).toBeNull();
  expect(result.nextCursor).toBeTruthy();
  expect(publicRecordUrl({ ...request, after: result.nextCursor })).toContain('license_no');
  const service = new RecoveryService(db),
    first = await service.importPublic('local-admin', 'dizzle', request, http, true),
    second = await service.importPublic('local-admin', 'dizzle', request, http, true);
  expect(second.cached).toBe(true);
  expect(second.id).toBe(first.id);
  expect(second.publisherUpdatedAt).toBe(first.publisherUpdatedAt);
  expect(second.expiredPublishedTerms).toBe(1);
  expect(second.nextCursor).toBe(first.nextCursor);
});
it('stops public-source ingestion when publisher licensing is unreviewed', async () => {
  for (const metadata of [
    { licenseId: 'UNKNOWN' },
    { licenseId: 'NOT_PUBLIC_DOMAIN' },
    { licenseId: 'UNKNOWN', license: { name: 'Public Domain' } },
  ]) {
    const http: JsonTransport = { json: async <T>() => metadata as T };
    await expect(
      fetchPublicRecords(
        { sourceId: 'co-tobacco', limit: 1, accessReviewed: true },
        new AbortController().signal,
        http,
      ),
    ).rejects.toThrow('license');
  }
});
it('prepares every requested paid adapter and still denies actual execution', async () => {
  const service = new RecoveryService(db);
  for (const provider of [
    'openmart',
    'data-axle',
    'clay',
    'fullenrich',
    'email-verification',
    'phone-verification',
  ] as const) {
    const adapter = new PreparedEnrichmentAdapter({
      provider,
      jobBudgetCents: 200,
      perContactBudgetCents: 20,
      quotedRequestCents: 1,
    });
    const input = {
      workspaceId: 'dizzle',
      locationId: 'EXAMPLE',
      name: 'EXAMPLE Contact',
      city: 'Charlotte',
      state: 'NC',
      website: 'https://contact.example/',
      phone: null,
      missingFields: ['owner'],
      inputHash: 'EXAMPLE',
      budgetCents: 200,
    };
    const value = adapter.fixture(input, {
      sourceUrl: 'https://provider.example/',
      claims: [
        ResearchClaim.parse({
          kind: 'person',
          value: 'Pat Example',
          original: 'Pat Example',
          person: 'Pat Example',
          role: 'registered_agent',
          association: 'person',
          businessConfidence: 80,
          sourceUrl: 'https://provider.example/',
          title: 'EXAMPLE role record',
          method: 'EXAMPLE provider',
          excerpt: 'EXAMPLE registered agent; not owner.',
          retrievedAt: new Date().toISOString(),
        }),
      ],
    });
    expect(value.claims[0].role).toBe('registered_agent');
    expect(value.isExample).toBe(true);
    await expect(adapter.research(input, new AbortController().signal)).rejects.toThrow('require');
    await service.providers('local-admin', 'dizzle', { provider, jobBudgetCents: 200 });
  }
  expect((await service.providers('local-admin', 'dizzle')).liveExecution).toBe(false);
});
it('subdivides dense OSM work only within bounded depth and preserves physical geography', () => {
  const p = {
      id: 'cell',
      boundaryId: 'EXAMPLE',
      state: 'NC',
      bbox: [-81, 35, -80.75, 35.25] as [number, number, number, number],
    },
    children = subdivideOsmPartition(p);
  expect(children).toHaveLength(4);
  expect(children[0].bbox).toEqual([-81, 35, -80.875, 35.125]);
  expect(subdivideOsmPartition({ ...p, id: 'cell~0~0~0' })).toHaveLength(0);
});
it('persists bounded OSM subdivisions and ingests results without duplicating a store', async () => {
  const runtime = fixtureDiscoveryRuntime(),
    source = fixtureRecord('osm', 'dense-recovery');
  let coarse = 0,
    children = 0;
  runtime.adapters.osm = {
    id: 'osm',
    discoverPage: async (context) => {
      if (!context.partition.id.includes('~')) {
        coarse++;
        throw new SourceError('PARTITION_TOO_DENSE', 'EXAMPLE dense source partition');
      }
      children++;
      return {
        records: [source],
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
      { ...DEFAULT_SEARCH, sources: ['osm'], maxRequests: 8, maxRecords: 20 },
      randomUUID(),
    );
  await runDiscoveryJob(db, 'dizzle', job.id, 0, runtime);
  expect(coarse).toBe(1);
  expect(children).toBe(4);
  expect(await service.results('local-admin', 'dizzle', job.id)).toHaveLength(1);
  const parts = await scoped(db, 'dizzle', (tx) =>
    rows<{ state: string }>(
      tx,
      sql`SELECT state FROM discovery_partitions WHERE workspace_id='dizzle' AND job_id=${job.id}`,
    ),
  );
  expect(parts).toHaveLength(5);
  expect(parts.every((p) => p.state === 'completed')).toBe(true);
});
it('retains a human rejection of an incorrect saved website across later discovery', async () => {
  const p = await create();
  await drain();
  const service = new RecoveryService(db),
    review = (await service.list('local-admin', 'dizzle', p.locationId)).reviews.find(
      (r) => r.kind === 'website' && r.proposal === p.r.website,
    )!;
  await service.decide('local-admin', 'dizzle', {
    id: review.id,
    revision: 0,
    decision: 'reject',
    note: 'EXAMPLE saved website belongs to a different business.',
  });
  await drain();
  const repeat = await create(p.r),
    lead = (await new BusinessService(db).results('local-admin', 'dizzle', repeat.job.id))[0];
  expect(lead.website).toBeNull();
  await drain();
});
