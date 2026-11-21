import { describe, it, expect } from 'vitest';
import {
  extractResearch,
  researchWebsite,
  researchUrl,
  publicAddress,
  termsRestricted,
  verifyEmail,
  verifyPhone,
  DisabledContactProvider,
  MockContactProvider,
  assertProviderBudget,
  searchQueries,
  SourceError,
  stateResearchCapabilities,
  type ResearchTransport,
} from '@businessos/providers';
import { EnrichmentRequest, contactClassification } from '@businessos/core';
const url = 'https://fixture-store.com/';
const response = (body: string, status = 200, type = 'text/html') => ({
  url,
  status,
  type,
  body: Buffer.from(body),
});
describe('contact extraction and independent verification', () => {
  it('keeps every state explicit and never equates delivery with owner association', () => {
    expect(new Set(stateResearchCapabilities.map((s) => s.state)).size).toBe(50);
    expect(stateResearchCapabilities.every((s) => !s.registry.enabled)).toBe(true);
    expect(
      contactClassification(
        [],
        [
          {
            kind: 'store',
            role: 'store',
            association: 'business',
            review_status: 'confirmed',
            deliverability: 'deliverable',
          },
        ],
        'completed',
      ),
    ).toBe('Verified generic business email');
    expect(
      contactClassification(
        [{ name: 'Sam Example', role: 'manager', review_status: 'confirmed' }],
        [
          {
            kind: 'person',
            role: 'manager',
            association: 'person',
            review_status: 'confirmed',
            deliverability: 'deliverable',
            person_name: 'Sam Example',
          },
        ],
        'completed',
      ),
    ).not.toContain('owner');
  });
  it('retains public Gmail, domain, mailto original text and de-duplicates repeated emails', () => {
    const page = extractResearch(
      '<title>EXAMPLE contact</title><body><p>EXAMPLE store email: shopname@gmail.com</p><a href="mailto:Info@fixture.example?subject=Hello">Email</a><p>Info@fixture.example</p></body>',
      url,
    );
    expect(page.claims.filter((c) => c.kind === 'email').map((c) => c.value)).toEqual(
      expect.arrayContaining(['shopname@gmail.com', 'info@fixture.example']),
    );
    expect(page.claims.filter((c) => c.value === 'info@fixture.example')).toHaveLength(1);
    expect(page.claims.every((c) => c.sourceUrl === url && !!c.retrievedAt)).toBe(true);
  });
  it('extracts JSON-LD named roles without turning generic emails into owners', () => {
    const page = extractResearch(
      '<title>EXAMPLE team</title><script type="application/ld+json">{"@type":"Person","name":"Alex Example","jobTitle":"Purchasing Manager","email":"alex@fixture.example"}</script><a href="mailto:info@fixture.example">Store</a>',
      url,
    );
    expect(page.claims.find((c) => c.kind === 'person')).toMatchObject({
      person: 'Alex Example',
      role: 'buyer',
      method: 'json-ld',
    });
    expect(page.claims.find((c) => c.value === 'info@fixture.example')).toMatchObject({
      person: null,
      role: 'unknown',
      association: 'business',
      personConfidence: 0,
    });
  });
  it('retains excluded third-party evidence and discovers relevant pages, forms and social links', () => {
    const page = extractResearch(
      '<body><div>Website design by <a href="mailto:dev@agency.example">Agency</a></div><a href="/contact">Contact</a><a href="/team">Team</a><a href="https://instagram.com/example">Social</a><form id="contact"><label>Message</label></form></body>',
      url,
    );
    expect(page.claims.find((c) => c.value === 'dev@agency.example')?.association).toBe(
      'third_party',
    );
    expect(page.links).toContain(url + 'contact');
    expect(page.claims.map((c) => c.kind)).toEqual(
      expect.arrayContaining(['social', 'contact_form']),
    );
  });
  it('keeps registered agents distinct from owners and retains conflicting explicit owners', () => {
    const page = extractResearch(
      '<body>Alex Example - Registered Agent. Sam Example - Owner. Jane Example - Owner.</body>',
      url,
    );
    expect(page.claims.filter((c) => c.kind === 'person').map((c) => c.role)).toEqual([
      'registered_agent',
      'owner',
      'owner',
    ]);
  });
  it('detects restrictive access terms', () => {
    expect(termsRestricted('<p>You may not use automated tools to scrape this site.</p>')).toBe(
      true,
    );
    expect(termsRestricted('<p>Contact us for business inquiries.</p>')).toBe(false);
  });
  it('blocks private, credentialed, cross-domain, reserved and previously restricted URLs', () => {
    for (const target of [
      'http://127.0.0.1',
      'https://192.168.1.1',
      'https://localhost/',
      'https://x.internal/',
      'https://x.example/',
      'https://user:pass@fixture-store.com',
      'https://fixture-store.com:8443',
      'file:///etc/passwd',
      'https://smokeshops.com/',
    ])
      expect(() => researchUrl(target)).toThrow();
    expect(() => researchUrl('https://other.com/', new URL(url).hostname)).toThrow();
    expect(publicAddress('::ffff:127.0.0.1')).toBe(false);
  });
  it('does not treat MX as mailbox deliverability or person ownership', async () => {
    const result = await verifyEmail('shop@gmail.com', AbortSignal.timeout(1000), async () => [
      { exchange: 'mx.fixture.example', priority: 10 },
    ]);
    expect(result).toMatchObject({
      syntax: 'valid',
      domain: 'mx_present',
      deliverability: 'unknown',
    });
    const nullmx = await verifyEmail('shop@fixture.com', AbortSignal.timeout(1000), async () => [
      { exchange: '.', priority: 0 },
    ]);
    expect(nullmx.deliverability).toBe('invalid');
  });
  it('handles syntax failures, DNS failures and phone normalization without consent inference', async () => {
    expect((await verifyEmail('not-email', AbortSignal.timeout(1000))).syntax).toBe('invalid');
    expect(
      (
        await verifyEmail('test@fixture.com', AbortSignal.timeout(1000), async () => {
          throw new Error('DNS timeout');
        })
      ).domain,
    ).toBe('dns_error');
    expect(verifyPhone('(704) 555-0123')).toMatchObject({
      normalized: '+17045550123',
      classification: 'unknown',
    });
  });
  it('blocks paid providers regardless of environment flags and validates spending gates', async () => {
    const input = {
      workspaceId: 'dizzle',
      locationId: 'one',
      name: 'EXAMPLE',
      city: 'Charlotte',
      state: 'NC',
      website: null,
      phone: null,
      missingFields: ['owner'],
      inputHash: 'hash',
      budgetCents: 0,
    };
    await expect(
      new DisabledContactProvider('hunter').research(input, AbortSignal.timeout(1000)),
    ).rejects.toThrow('require');
    expect(() =>
      assertProviderBudget({
        enabled: true,
        credentials: true,
        approvedCents: 0,
        spentCents: 0,
        requestCostCents: 1,
        requests: 0,
        maxRequests: 1,
      }),
    ).toThrow();
    expect(EnrichmentRequest.safeParse({ budgetCents: 1 }).success).toBe(false);
    expect(searchQueries(input)[0]).toContain('Charlotte NC');
    await expect(
      new MockContactProvider('mock').research(
        { ...input, name: 'Real business' },
        AbortSignal.timeout(1000),
      ),
    ).rejects.toThrow('EXAMPLE');
  });
});
describe('bounded crawler using controlled transport', () => {
  it('counts policy requests against budgets and validates every robots redirect', async () => {
    let reservations = 0;
    const result = await researchWebsite({
      website: url,
      maxPages: 3,
      signal: AbortSignal.timeout(10000),
      beforeRequest: async () => {
        if (++reservations > 2) throw new SourceError('BUDGET_LIMIT', 'Controlled request cap');
      },
      transport: {
        get: async (target) =>
          target.endsWith('robots.txt')
            ? response('', 404)
            : response('<a href="/contact">Contact</a>'),
      },
    });
    expect(reservations).toBe(3);
    expect(result.requests).toBe(2);
    expect(result.limited).toBe(true);
    expect(result.pages.some((p) => p.error?.includes('BUDGET_LIMIT'))).toBe(true);
    const redirected = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(10000),
      transport: {
        get: async () => ({ ...response('', 301), location: 'http://127.0.0.1/robots.txt' }),
      },
    });
    expect(redirected.requests).toBe(1);
    expect(redirected.pages.some((p) => p.status === 'failed')).toBe(true);
  });
  it('prioritizes contact pages, checks robots and records provenance', async () => {
    const calls: string[] = [];
    const transport: ResearchTransport = {
      get: async (target) => {
        calls.push(target);
        return response(
          target.endsWith('robots.txt')
            ? 'User-agent: *\nAllow: /'
            : target.endsWith('/contact')
              ? '<title>Contact EXAMPLE</title><body>info@fixture.example</body>'
              : '<a href="/contact">Contact</a><a href="/about">About</a>',
          200,
          target.endsWith('robots.txt') ? 'text/plain' : 'text/html',
        );
      },
    };
    const saved: string[] = [];
    const result = await researchWebsite({
      website: url,
      maxPages: 3,
      signal: AbortSignal.timeout(15000),
      transport,
      onPage: async (p) => {
        saved.push(p.url);
      },
    });
    expect(calls[0]).toBe(url + 'robots.txt');
    expect(
      result.pages.flatMap((p) => p.claims).some((c) => c.value === 'info@fixture.example'),
    ).toBe(true);
    expect(saved).toContain(url + 'contact');
  });
  it('honors named GPTBot restrictions even when wildcard permits', async () => {
    const calls: string[] = [];
    const result = await researchWebsite({
      website: url,
      maxPages: 3,
      signal: AbortSignal.timeout(10000),
      transport: {
        get: async (target) => {
          calls.push(target);
          return response(
            'User-agent: *\nAllow: /\nUser-agent: GPTBot\nDisallow: /',
            200,
            'text/plain',
          );
        },
      },
    });
    expect(calls).toEqual([url + 'robots.txt']);
    expect(result.pages.some((p) => p.status === 'restricted')).toBe(true);
  });
  it('validates redirected destinations and refuses restricted terms', async () => {
    const result = await researchWebsite({
      website: url,
      maxPages: 4,
      signal: AbortSignal.timeout(10000),
      transport: {
        get: async (target) =>
          target.endsWith('robots.txt')
            ? response('', 404)
            : response(
                target.endsWith('/terms')
                  ? '<p>Automated scraping is prohibited.</p>'
                  : '<a href="/terms">Terms</a><p>secret@fixture.example</p>',
              ),
      },
    });
    expect(result.pages.flatMap((p) => p.claims)).toHaveLength(0);
    expect(result.pages.some((p) => p.error?.includes('TERMS_RESTRICTED'))).toBe(true);
    const redirect = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(10000),
      transport: {
        get: async (target) =>
          target.endsWith('robots.txt')
            ? response('', 404)
            : { ...response('', 302), location: 'https://169.254.169.254/latest/meta-data' },
      },
    });
    expect(redirect.pages.some((p) => p.status === 'failed')).toBe(true);
  });
  it('records timeouts and stops on job budget or cancellation', async () => {
    const result = await researchWebsite({
      website: url,
      maxPages: 2,
      signal: AbortSignal.timeout(10000),
      transport: {
        get: async () => {
          throw new Error('controlled timeout');
        },
      },
    });
    expect(result.pages.some((p) => p.error?.includes('timeout'))).toBe(true);
    const control = new AbortController();
    control.abort();
    await expect(
      researchWebsite({ website: url, maxPages: 2, signal: control.signal }),
    ).rejects.toThrow();
  });
});
