import { describe, it, expect } from 'vitest';
import {
  ResearchSettings,
  fieldCoverage,
  matchBusiness,
  classifyResearchFailure,
} from '@businessos/core';
import {
  parseResearchDataset,
  providerDefinitions,
  publicSourceRegistry,
  researchQueries,
  corroborateSearchPage,
  SerpApiSearch,
  MockContactProvider,
  DisabledContactProvider,
  researchWebsite,
  accessChallenge,
  extractResearch,
  evaluateWebsiteClaims,
  type ResearchTransport,
} from '@businessos/providers';
const store = {
  name: 'EXAMPLE Cedar Store',
  address: '10 Main Street',
  city: 'San Diego',
  state: 'CA',
  website: 'https://store.example/',
  phone: '+16195550123',
};
const record = {
  id: 'one',
  legalName: 'EXAMPLE Legal LLC',
  tradeNames: [store.name],
  address: store.address,
  city: store.city,
  state: store.state,
  website: store.website,
  phone: store.phone,
  email: 'shop@store.example',
  sourceUrl: 'https://registry.example/one',
  observedAt: '2026-11-21T00:00:00Z',
  isExample: true,
  people: [
    {
      name: 'Sam Example',
      role: 'registered_agent',
      email: null,
      evidence: 'Registered agent explicitly documented; no ownership assertion.',
    },
  ],
};
const imported = (content = JSON.stringify([record]), format = 'json') => ({
  provider: 'identity',
  sourceName: 'EXAMPLE official export',
  sourceUrl: 'https://registry.example/',
  license: 'EXAMPLE controlled fixture',
  accessReviewed: true,
  format,
  content,
});
const input = {
  workspaceId: 'dizzle',
  locationId: 'one',
  name: store.name,
  city: store.city,
  state: store.state,
  website: store.website,
  phone: store.phone,
  missingFields: ['owner'],
  inputHash: 'hash',
  budgetCents: 0,
  address: store.address,
};
describe('Phase 4 source contracts, matching and field completion', () => {
  it('keeps public Gmail and marks cross-domain corporate inboxes for association review', () => {
    const claims = extractResearch(
      '<body><a href="mailto:contactshop@gmail.com">Contact store</a><a href="mailto:marketing@parent-company.com">Corporate contact</a></body>',
      'https://official-store.com/',
    ).claims;
    const evaluated = evaluateWebsiteClaims(claims, false);
    expect(evaluated.find((c) => c.value === 'contactshop@gmail.com')?.association).toBe(
      'business',
    );
    expect(evaluated.find((c) => c.value === 'marketing@parent-company.com')).toMatchObject({
      association: 'unconfirmed',
      emailBusinessConfidence: 35,
    });
  });
  it('declares all fifty states without inventing source availability', () => {
    expect(
      new Set(
        publicSourceRegistry
          .filter((r) => r.id.endsWith('secretary_of_state'))
          .flatMap((r) => r.coverage),
      ).size,
    ).toBe(50);
    expect(
      publicSourceRegistry.find((r) => r.id === 'CA-secretary_of_state')?.apiAvailable,
    ).toBeNull();
    expect(providerDefinitions).toHaveLength(15);
  });
  it('parses permitted JSON and quoted CSV while retaining legal roles and provenance', () => {
    expect(parseResearchDataset(imported()).records[0]).toMatchObject({
      legalName: record.legalName,
      people: [expect.objectContaining({ role: 'registered_agent' })],
    });
    const csv =
      'id,legalName,state,city,address,sourceUrl,observedAt,isExample\nrow,"EXAMPLE Legal, LLC",CA,San Diego,10 Main Street,https://registry.example/row,2026-11-21T00:00:00Z,true';
    expect(parseResearchDataset(imported(csv, 'csv')).records[0].legalName).toBe(
      'EXAMPLE Legal, LLC',
    );
  });
  it('rejects missing permission and unsafe or falsely labeled sources', () => {
    expect(() => parseResearchDataset({ ...imported(), accessReviewed: false })).toThrow();
    expect(() =>
      parseResearchDataset(imported(JSON.stringify([{ ...record, isExample: false }]))),
    ).toThrow();
    expect(() =>
      parseResearchDataset({ ...imported(), sourceUrl: 'https://127.0.0.1/internal' }),
    ).toThrow();
    expect(() => parseResearchDataset(imported('not json'))).toThrow();
  });
  it('uses documented DBA with address/state and keeps chain branches distinct', () => {
    expect(matchBusiness(store, record)).toMatchObject({ matched: true, confidence: 95 });
    expect(matchBusiness(store, { ...record, address: '20 Other Street' }).matched).toBe(false);
    expect(matchBusiness(store, { ...record, state: 'NC' }).matched).toBe(false);
    expect(
      matchBusiness(store, {
        ...record,
        tradeNames: [],
        legalName: 'Other Shop',
        phone: null,
        address: '',
        website: store.website,
      }).matched,
    ).toBe(false);
  });
  it('builds deduplicated owner, buyer, email and known-person strategies', () => {
    const owner = researchQueries(input);
    expect(owner.slice(0, 3).join(' ')).toContain('owner');
    const all = researchQueries({
      ...input,
      missingFields: ['owner', 'buyer', 'business_email'],
      personName: 'Sam Example',
      role: 'owner',
    });
    expect(new Set(all).size).toBe(all.length);
    for (const text of [
      'Gmail',
      'purchasing manager',
      'legal entity',
      'supplier contact',
      'vendor inquiries',
      'Sam Example',
    ])
      expect(all.join(' ')).toContain(text);
  });
  it('requires supporting page identity and rejects wrong-location search false positives', () => {
    expect(
      corroborateSearchPage(
        store,
        'Sam Example is an owner',
        'https://announcements.example/one',
        true,
      ).matched,
    ).toBe(false);
    expect(
      corroborateSearchPage(
        store,
        `${store.name} ${store.address} San Diego CA (619) 555-0123`,
        'https://announcements.example/one',
        true,
      ).matched,
    ).toBe(true);
    expect(
      corroborateSearchPage(
        store,
        `${store.name} Raleigh NC (704) 555-9999`,
        'https://announcements.example/other',
        true,
      ).matched,
    ).toBe(false);
  });
  it('never calls unconfigured paid searches even with credentials and an apparent budget', async () => {
    const adapter = new SerpApiSearch('EXAMPLE-credential', {
      enabled: true,
      approvedCents: 100,
      spentCents: 0,
      requests: 0,
      maxRequests: 10,
    });
    await expect(adapter.search('EXAMPLE', AbortSignal.timeout(1000))).rejects.toThrow('disabled');
  });
  it.each([
    'openmart',
    'data-axle',
    'clay',
    'fullenrich',
    'apollo',
    'people-data-labs',
    'hunter',
    'rocketreach',
  ])('keeps %s mock-only and refuses live paid requests', async (id) => {
    expect(
      (await new MockContactProvider(id).research(input, AbortSignal.timeout(1000))).costCents,
    ).toBe(0);
    await expect(
      new DisabledContactProvider(id).research(input, AbortSignal.timeout(1000)),
    ).rejects.toThrow('require');
  });
  it('does not label unconfigured or blocked sources as exhausted', () => {
    const base = {
      found: false,
      attempted: ['website'],
      blocked: [],
      unavailable: [],
      unconfigured: ['search'],
      remaining: [],
      budgetExhausted: false,
    };
    expect(fieldCoverage(base).state).toBe('awaiting_provider_configuration');
    expect(fieldCoverage({ ...base, unconfigured: [], blocked: ['website'] }).state).toBe(
      'source_access_blocked',
    );
    expect(fieldCoverage({ ...base, budgetExhausted: true }).state).toBe('budget_exhausted');
    expect(fieldCoverage({ ...base, unconfigured: [], remaining: ['identity'] }).state).toBe(
      'additional_sources_available',
    );
    expect(fieldCoverage({ ...base, unconfigured: [] }).state).toBe('research_exhausted');
    expect(fieldCoverage({ ...base, found: true }).state).toBe('research_complete');
    expect(fieldCoverage({ ...base, conflict: true }).state).toBe('human_review_required');
    expect(ResearchSettings.safeParse({ maxRetries: 3 }).success).toBe(false);
  });
  it('classifies source failures without turning permanent failures into retries', () => {
    for (const [code, category] of [
      ['ENOTFOUND', 'dns_failure'],
      ['ETIMEDOUT', 'connection_timeout'],
      ['CERT_HAS_EXPIRED', 'tls_failure'],
      ['HTTP_ERROR', 'http_error'],
      ['DOMAIN_RESTRICTED', 'redirect_failure'],
      ['ROBOTS_RESTRICTED', 'robots_restriction'],
      ['ACCESS_RESTRICTED', 'access_challenge'],
      ['INSUFFICIENT_HTML', 'javascript_rendering_issue'],
      ['RESPONSE_LIMIT', 'response_size_limit'],
      ['UNSAFE_URL', 'invalid_or_stale_website'],
      ['NO_CONTACT', 'no_useful_contact_content'],
    ])
      expect(classifyResearchFailure({ code, message: code }).category).toBe(category);
    expect(
      classifyResearchFailure({ code: 'HTTP_ERROR', status: 503, message: 'upstream' }).retryable,
    ).toBe(true);
    expect(
      classifyResearchFailure({ code: 'HTTP_ERROR', status: 403, message: 'denied' }).retryable,
    ).toBe(false);
  });
  it('distinguishes a public form reCAPTCHA notice from an access challenge and extracts explicit owner statements', () => {
    expect(
      accessChallenge(
        '<title>EXAMPLE contact</title><body>Contact us. This site is protected by reCAPTCHA.</body>',
      ),
    ).toBe(false);
    expect(
      accessChallenge('<title>Just a moment...</title><body>Verify you are human.</body>'),
    ).toBe(true);
    expect(
      extractResearch(
        '<body>Sam Example is the owner of this EXAMPLE store.</body>',
        'https://store.example/',
      ).claims,
    ).toEqual(
      expect.arrayContaining([expect.objectContaining({ person: 'Sam Example', role: 'owner' })]),
    );
  });
});
describe('permitted rendering and retries with controlled public responses', () => {
  const url = 'https://fixture-store.com/',
    res = (body: string, status = 200, type = 'text/html') => ({
      url,
      status,
      type,
      body: Buffer.from(body),
    });
  it('renders sparse HTML using intercepted requests and extracts the resulting public contact', async () => {
    const calls: string[] = [];
    const transport: ResearchTransport = {
      get: async (target) => {
        calls.push(target);
        return target.endsWith('robots.txt')
          ? res('', 404)
          : res(
              `<html><body><script>document.body.textContent='EXAMPLE public store contact';const link=document.createElement('a');link.href='mailto:rendered@fixture.example';link.textContent='Email';document.body.append(link);</script></body></html>`,
            );
      },
    };
    const result = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(20000),
      allowRendering: true,
      transport,
    });
    expect(result.pages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          rendered: true,
          claims: expect.arrayContaining([
            expect.objectContaining({ value: 'rendered@fixture.example' }),
          ]),
        }),
      ]),
    );
    expect(calls).toEqual([url + 'robots.txt', url]);
  }, 25000);
  it('blocks rendered private targets and never renders a real access challenge', async () => {
    const calls: string[] = [];
    const transport: ResearchTransport = {
      get: async (target) => {
        calls.push(target);
        return target.endsWith('robots.txt')
          ? res('', 404)
          : res(
              '<html><body><script>fetch("http://127.0.0.1/secret");document.body.innerHTML="EXAMPLE public text that is sufficiently long for the fixture.";</script></body></html>',
            );
      },
    };
    const result = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(20000),
      allowRendering: true,
      transport,
    });
    expect(calls.some((s) => s.includes('127.0.0.1'))).toBe(false);
    expect(result.pages.some((p) => p.status === 'failed')).toBe(true);
    const challenged = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(10000),
      allowRendering: true,
      transport: {
        get: async (target) =>
          target.endsWith('robots.txt')
            ? res('', 404)
            : res('<body>Verify you are human. CAPTCHA challenge.</body>'),
      },
    });
    expect(challenged.pages.some((p) => p.status === 'restricted')).toBe(true);
    expect(challenged.pages.some((p) => p.rendered)).toBe(false);
  }, 25000);
  it('retries a transient HTTP failure with counted requests and preserves HTTP diagnostics', async () => {
    let count = 0;
    const result = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(10000),
      maxRetries: 1,
      transport: {
        get: async (target) =>
          target.endsWith('robots.txt')
            ? res('', 404)
            : ++count === 1
              ? res('', 503)
              : res('<body>EXAMPLE public contacts: info@fixture.example</body>'),
      },
    });
    expect(count).toBe(2);
    expect(result.requests).toBe(3);
    expect(result.pages.some((p) => p.httpStatus === 200 && p.finalUrl === url)).toBe(true);
  });
  it('blocks public widget resources without turning them into business website candidates', async () => {
    const calls: string[] = [];
    const result = await researchWebsite({
      website: url,
      maxPages: 2,
      allowRendering: true,
      signal: AbortSignal.timeout(20000),
      transport: {
        get: async (target) => {
          calls.push(target);
          return target.endsWith('robots.txt')
            ? res('', 404)
            : res(
                '<body><script src="https://cdn.fixture-widget.com/widget.js"></script><script>document.body.textContent="EXAMPLE official public store contact information is available here.";</script></body>',
              );
        },
      },
    });
    expect(calls.some((target) => target.includes('cdn.fixture-widget.com'))).toBe(false);
    expect(result.pages.some((p) => p.proposedUrl?.endsWith('widget.js'))).toBe(false);
    expect(result.pages.some((p) => p.status === 'success' && p.rendered)).toBe(true);
  }, 25000);
});
