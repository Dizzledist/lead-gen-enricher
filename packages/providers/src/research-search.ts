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
import { ResearchHttp, researchUrl } from './research-http';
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
    place = [input.city, input.state].filter(Boolean).join(' '),
    domain = input.website ? new URL(input.website).hostname : null;
  return [
    ...new Set(
      [
        `${name} ${place}`,
        ...(input.missingFields.includes('website')
          ? [
              `${name} ${place} official website`,
              ...(input.address ? [`${name} "${input.address}" ${place}`] : []),
            ]
          : []),
        ...(input.missingFields.includes('legal_identity')
          ? [`${name} ${place} legal business registered entity`]
          : []),
        ...(input.missingFields.includes('profile')
          ? [`${name} ${place} official business profile`]
          : []),
        ...[
          ...(input.missingFields.includes('owner') ? ['owner', 'founder', 'legal entity'] : []),
          ...(input.missingFields.includes('buyer')
            ? ['purchasing manager', 'supplier contact', 'vendor inquiries']
            : []),
          ...(input.missingFields.includes('business_email') ? ['email', 'contact', 'Gmail'] : []),
          'manager',
        ].map((q) => `${name} ${place} ${q}`),
        ...(domain ? [`site:${domain} email`] : []),
        ...(input.phone ? [`${name} "${input.phone}"`] : []),
        ...(input.address ? [`${name} "${input.address}"`] : []),
        ...(input.personName
          ? [
              `"${input.personName}" ${name}`,
              `"${input.personName}" ${place}`,
              `"${input.personName}" ${domain ?? ''} ${input.role ?? ''}`,
            ]
          : []),
      ].map((q) => q.replace(/\s+/g, ' ').trim()),
    ),
  ];
}
export interface SearchApi {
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
    private http = new ResearchHttp(),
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
    // BusinessOS Phase 4 authorizes no live paid searches, even if credentials are supplied.
    const livePaidExecution = false;
    if (!livePaidExecution)
      throw new AppError(
        'PAID_EXECUTION_DISABLED',
        'Live paid searches remain disabled for this phase.',
        403,
      );
    return this.configuredTransport(query, signal);
  }
  private async configuredTransport(query: string, signal: AbortSignal) {
    // The activation route is deliberately absent. Never log this credential-bearing URL.
    const url = serpApiRequest(query, this.credential ?? '');
    const response = await this.http.get(url.href, signal);
    if (response.status !== 200)
      throw new AppError(
        'SEARCH_HTTP_ERROR',
        `Search provider returned HTTP ${response.status}.`,
        502,
      );
    return parseSerpApiResults(JSON.parse(response.body.toString('utf8')));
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
