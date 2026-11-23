import { z } from 'zod';
import {
  AppError,
  matchBusiness,
  STATES,
  type BusinessMatchInput,
  type DatasetRecord,
} from '@businessos/core';
import {
  assertProviderBudget,
  type ProviderInput,
  type SearchResearchProvider,
} from './research-providers';
import { researchUrl } from './research-http';
import { MeteredHttp, type MeteredTransport } from './metered-http';
export const SearchHit = z.object({
  url: z
    .string()
    .url()
    .refine(
      (url) => ['http:', 'https:'].includes(new URL(url).protocol),
      'Search results must link to HTTP(S) public pages.',
    ),
  title: z.string().max(500),
  snippet: z.string().max(3000).default(''),
});
export type SearchHit = z.infer<typeof SearchHit>;
export function researchQueries(input: ProviderInput & { address?: string; role?: string }) {
  const name = '"' + input.name.replaceAll('"', '') + '"',
    place = [input.city, input.state].filter(Boolean).join(' ');
  let domain: string | null = null;
  try {
    domain = input.website ? new URL(input.website).hostname : null;
  } catch {
    /* Invalid stored URL is a recovery gap. */
  }
  const has = (field: string) => input.missingFields.includes(field),
    groups: string[][] = [];
  if (has('website'))
    groups.push([
      `${name} ${place} official website`,
      ...(input.address ? [`${name} "${input.address}" ${place}`] : []),
      ...(input.phone ? [`${name} "${input.phone}"`] : []),
      `${name} website`,
    ]);
  if (has('business_email'))
    groups.push([
      `${name} ${place} email`,
      `${name} ${place} contact`,
      `${name} ${place} Gmail`,
      ...(domain ? [`site:${domain} email`] : []),
      `${name} ${place} wholesale contact`,
    ]);
  if (has('owner'))
    groups.push([
      `${name} ${place} owner`,
      `${name} ${place} legal entity`,
      `${name} ${place} founder`,
    ]);
  if (has('buyer'))
    groups.push([
      `${name} ${place} purchasing manager`,
      `${name} ${place} buyer`,
      `${name} ${place} supplier contact`,
      `${name} ${place} vendor inquiries`,
    ]);
  if (has('manager'))
    groups.push([
      `${name} ${place} manager`,
      `${name} ${place} general manager`,
      `${name} ${place} store manager`,
    ]);
  if (input.personName)
    groups.push([
      `"${input.personName}" ${name} email`,
      `"${input.personName}" ${place}`,
      `"${input.personName}" ${domain ?? ''} ${input.role ?? ''}`,
    ]);
  if (has('legal_identity')) groups.push([`${name} ${place} legal business registered entity`]);
  if (has('profile')) groups.push([`${name} ${place} official business profile`]);
  const queries: string[] = [];
  for (let round = 0; round < Math.max(0, ...groups.map((g) => g.length)); round++)
    for (const group of groups) if (group[round]) queries.push(group[round]);
  queries.push(
    `${name} ${place}`,
    ...(input.phone ? [`${name} "${input.phone}"`] : []),
    ...(input.address ? [`${name} "${input.address}"`] : []),
  );
  return [...new Set(queries.map((q) => q.replace(/\s+/g, ' ').trim()))];
}
export interface SearchApi {
  readonly metered?: boolean;
  search(query: string, signal: AbortSignal): Promise<SearchHit[]>;
}
export function serpApiRequest(query: string, credential: string) {
  const url = new URL('https://serpapi.com/search.json');
  url.search = new URLSearchParams({
    engine: 'google',
    q: query,
    api_key: credential,
    num: '10',
    gl: 'us',
    hl: 'en',
  }).toString();
  return url;
}
export class FixtureSerpApiSearch implements SearchApi {
  constructor(
    private response: (request: {
      query: string;
      engine: 'google';
      country: 'us';
    }) => Promise<unknown>,
  ) {}
  async search(query: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!query.includes('EXAMPLE'))
      throw new AppError('FIXTURE_REQUIRED', 'Search fixtures require an EXAMPLE business.');
    const hits = parseSerpApiResults(
      await this.response({ query, engine: 'google', country: 'us' }),
    );
    if (hits.some((h) => !new URL(h.url).hostname.endsWith('.example')))
      throw new AppError('FIXTURE_REQUIRED', 'Search fixture pages must use reserved domains.');
    return hits;
  }
}
export class SerpApiSearch implements SearchApi {
  constructor(
    private credential: string | undefined,
    private gate: {
      enabled: boolean;
      approvedCents: number;
      spentCents: number;
      requests: number;
      maxRequests: number;
    },
    private http: MeteredTransport = new MeteredHttp(),
    private authorize?: (operation: () => Promise<SearchHit[]>) => Promise<SearchHit[]>,
  ) {}
  async search(query: string, signal: AbortSignal) {
    assertProviderBudget({
      enabled: this.gate.enabled,
      credentials: !!this.credential,
      approvedCents: this.gate.approvedCents,
      spentCents: this.gate.spentCents,
      requestCostCents: 1,
      requests: this.gate.requests,
      maxRequests: this.gate.maxRequests,
    });
    // Legacy/injected callers cannot activate paid execution with a key or gate object.
    // The server supplies this callback only inside the durable reservation boundary.
    if (!this.authorize)
      throw new AppError(
        'PAID_EXECUTION_DISABLED',
        'Live paid searches remain disabled for this phase.',
        403,
      );
    return this.authorize(() => this.configuredTransport(query, signal));
  }
  private async configuredTransport(query: string, signal: AbortSignal) {
    const response = await this.http.json('search', '/search.json', {
      credential: this.credential ?? '',
      signal,
      query: { engine: 'google', q: query, num: '10', gl: 'us', hl: 'en' },
    });
    return parseSerpApiResults(response);
  }
}
export function corroborateSearchPage(
  store: BusinessMatchInput,
  text: string,
  url: string,
  fixtures = false,
) {
  if (!(fixtures && store.name.includes('EXAMPLE') && new URL(url).hostname.endsWith('.example')))
    researchUrl(url);
  const norm = text.toLowerCase().replace(/[^a-z0-9]/g, ''),
    contains = (value: string) =>
      !!value && norm.includes(value.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const record: Pick<
    DatasetRecord,
    'legalName' | 'tradeNames' | 'address' | 'city' | 'state' | 'website' | 'phone'
  > = {
    legalName: contains(store.name) ? store.name : '',
    tradeNames: [],
    address: contains(store.address) ? store.address : '',
    city: contains(store.city) ? store.city : '',
    state:
      new RegExp('\\b' + store.state + '\\b', 'i').test(text) ||
      contains(STATES.find(([code]) => code === store.state)?.[1] ?? '')
        ? store.state
        : '',
    website: url,
    phone: store.phone && contains(store.phone.replace(/\D/g, '').slice(-10)) ? store.phone : null,
  };
  return matchBusiness(store, record);
}
// Preserve the existing provider abstraction for future configured API-backed research.
export type ConfiguredSearchProvider = SearchResearchProvider;

export function parseSerpApiResults(input: unknown) {
  if (input && typeof input === 'object' && 'error' in input)
    throw new AppError(
      'SEARCH_PROVIDER_ERROR',
      'Search provider reported an error; no result was accepted.',
      502,
    );
  const body = z
    .object({
      organic_results: z
        .array(
          z.object({
            link: z.string(),
            title: z.string().default(''),
            snippet: z.string().default(''),
          }),
        )
        .default([]),
    })
    .parse(input);
  return body.organic_results.map((r) =>
    SearchHit.parse({ url: r.link, title: r.title, snippet: r.snippet }),
  );
}
