import { z } from 'zod';
import { STATES, normalize, canonicalDomain } from './index';
export const RESEARCH_PROVIDERS = [
  'website',
  'search',
  'identity',
  'licensing',
  'directory',
  'profile',
  'openmart',
  'data-axle',
  'clay',
  'fullenrich',
  'apollo',
  'people-data-labs',
  'hunter',
  'rocketreach',
  'verification',
] as const;
export const ProviderId = z.enum(RESEARCH_PROVIDERS);
export type ProviderId = z.infer<typeof ProviderId>;
export const PAID_RESEARCH = new Set<ProviderId>([
  'search',
  'openmart',
  'data-axle',
  'clay',
  'fullenrich',
  'apollo',
  'people-data-labs',
  'hunter',
  'rocketreach',
]);
export const ResearchSettings = z.object({
  enabled: z
    .array(ProviderId)
    .max(15)
    .refine((v) => new Set(v).size === v.length, 'Provider selections must be unique.')
    .default(['website', 'identity', 'licensing', 'directory', 'verification']),
  order: z
    .array(ProviderId)
    .length(15)
    .refine((v) => new Set(v).size === 15, 'Each provider must appear once.')
    .refine((v) => v.at(-1) === 'verification', 'Verification follows contact research.')
    .default([...RESEARCH_PROVIDERS]),
  maxSearches: z.number().int().min(1).max(10).default(3),
  maxResults: z.number().int().min(1).max(20).default(5),
  maxRequestsPerBusiness: z.number().int().min(2).max(100).default(32),
  maxRequestsPerJob: z.number().int().min(2).max(2000).default(400),
  maxRequestsPerProvider: z.number().int().min(1).max(100).default(30),
  maxRetries: z.number().int().min(0).max(2).default(1),
  perBusinessBudgetCents: z.literal(0).default(0),
  jobBudgetCents: z.literal(0).default(0),
  providerBudgetCents: z.literal(0).default(0),
  allowRendering: z.boolean().default(true),
  thresholds: z
    .object({
      business_email: z.number().int().min(65).max(100).default(80),
      owner: z.number().int().min(75).max(100).default(85),
      buyer: z.number().int().min(75).max(100).default(85),
      owner_email: z.number().int().min(75).max(100).default(85),
    })
    .default({ business_email: 80, owner: 85, buyer: 85, owner_email: 85 }),
});
export type ResearchSettings = z.infer<typeof ResearchSettings>;
export const FailureCategory = z.enum([
  'none',
  'dns_failure',
  'connection_timeout',
  'tls_failure',
  'http_error',
  'redirect_failure',
  'robots_restriction',
  'access_challenge',
  'javascript_rendering_issue',
  'response_size_limit',
  'invalid_or_stale_website',
  'no_useful_contact_content',
  'other',
]);
export type FailureCategory = z.infer<typeof FailureCategory>;
export function classifyResearchFailure(error: unknown): {
  category: FailureCategory;
  retryable: boolean;
  code: string;
  status: number | null;
  message: string;
} {
  const e = error as { code?: string; status?: number; message?: string; name?: string },
    code = e?.code ?? e?.name ?? 'UNKNOWN',
    message = e?.message ?? String(error),
    text = code + ' ' + message,
    status = e?.status ?? null;
  const category: FailureCategory = /ENOTFOUND|EAI_AGAIN|DNS/i.test(text)
    ? 'dns_failure'
    : /TIMEOUT|ETIMEDOUT|aborted|AbortError/i.test(text)
      ? 'connection_timeout'
      : /CERT|TLS|SSL/i.test(text)
        ? 'tls_failure'
        : /ROBOTS/i.test(text)
          ? 'robots_restriction'
          : /ACCESS_RESTRICTED|CAPTCHA|TERMS_|SOURCE_BLOCKED|LOGIN_REQUIRED/i.test(text)
            ? 'access_challenge'
            : /REDIRECT|DOMAIN_RESTRICTED/i.test(text)
              ? 'redirect_failure'
              : /RESPONSE_LIMIT|PDF_LIMIT/i.test(text)
                ? 'response_size_limit'
                : /INSUFFICIENT_HTML|RENDER/i.test(text)
                  ? 'javascript_rendering_issue'
                  : /UNSAFE_URL|INVALID_URL|CONTENT_TYPE/i.test(text)
                    ? 'invalid_or_stale_website'
                    : /NO_CONTACT/i.test(text)
                      ? 'no_useful_contact_content'
                      : /HTTP/i.test(text)
                        ? 'http_error'
                        : 'other';
  return {
    category,
    code,
    status,
    message,
    retryable:
      /EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|TIMEOUT|aborted|AbortError/i.test(text) ||
      [429, 500, 502, 503, 504].includes(status ?? 0),
  };
}
export const DatasetRecord = z.object({
  id: z.string().min(1).max(150),
  legalName: z.string().min(2).max(300),
  tradeNames: z.array(z.string().min(2).max(300)).max(10).default([]),
  entityId: z.string().max(150).optional(),
  address: z.string().max(300).default(''),
  city: z.string().max(100).default(''),
  state: z.string().refine((s) => STATES.some(([code]) => code === s), 'Use a U.S. state code.'),
  zip: z.string().max(15).default(''),
  website: z.string().url().nullable().default(null),
  phone: z.string().max(40).nullable().default(null),
  email: z.email().nullable().default(null),
  people: z
    .array(
      z.object({
        name: z.string().min(3).max(150),
        role: z.enum(['owner', 'buyer', 'manager', 'officer', 'registered_agent', 'unknown']),
        email: z.email().nullable().default(null),
        evidence: z.string().min(5).max(600),
      }),
    )
    .max(20)
    .default([]),
  sourceUrl: z.string().url(),
  observedAt: z.string().datetime(),
  isExample: z.boolean().default(false),
  sourceDetails: z.record(z.string(), z.unknown()).optional(),
});
export type DatasetRecord = z.infer<typeof DatasetRecord>;
export const DatasetImport = z.object({
  provider: z.enum(['identity', 'licensing', 'directory', 'profile']),
  sourceName: z.string().min(3).max(150),
  sourceUrl: z.string().url(),
  license: z.string().min(3).max(500),
  accessReviewed: z.literal(true),
  format: z.enum(['json', 'csv']),
  content: z.string().min(2).max(450000),
});
export type BusinessMatchInput = {
  name: string;
  address: string;
  city: string;
  state: string;
  website: string | null;
  phone: string | null;
};
export function matchBusiness(
  store: BusinessMatchInput,
  record: Pick<
    DatasetRecord,
    'legalName' | 'tradeNames' | 'address' | 'city' | 'state' | 'website' | 'phone'
  >,
) {
  const identity = (value: string) =>
    normalize(value.replace(/\b(llc|inc|corp|corporation|company)\b/gi, ''));
  const name = [record.legalName, ...record.tradeNames].some(
    (n) => identity(n) === identity(store.name),
  );
  const state = store.state === record.state,
    city = normalize(store.city) === normalize(record.city),
    address =
      !!store.address && !!record.address && normalize(store.address) === normalize(record.address),
    phone =
      !!store.phone &&
      !!record.phone &&
      store.phone.replace(/\D/g, '').slice(-10) === record.phone.replace(/\D/g, '').slice(-10),
    domain =
      !!store.website &&
      !!record.website &&
      canonicalDomain(store.website) === canonicalDomain(record.website);
  const reasons = [
    name ? 'Exact legal/trade name' : 'Name mismatch',
    state ? 'Same state' : 'State mismatch',
    ...(city ? ['Same city'] : []),
    ...(address ? ['Same street address'] : []),
    ...(phone ? ['Same phone'] : []),
    ...(domain ? ['Same domain'] : []),
  ];
  const addressConflict = !!store.address && !!record.address && !address;
  const matched =
    state &&
    name &&
    city &&
    !addressConflict &&
    (address || phone) &&
    (address ? 1 : 0) + (phone ? 1 : 0) + (domain ? 1 : 0) >= 1;
  return {
    matched,
    review: !matched && state && (name || address || phone),
    confidence: matched ? (address && (phone || domain) ? 95 : 85) : state && name ? 55 : 10,
    reasons,
  };
}
export type CoverageField = ReturnType<typeof fieldCoverage> & {
  reason: string;
  providers: string[];
  lastChecked: string;
  budgetRemainingCents: number;
};
export type SourcePanelData = {
  settings: ResearchSettings;
  revision: number;
  providers: {
    id: ProviderId;
    name: string;
    category: string;
    coverage: string[];
    fields: string[];
    requiredInputs: string[];
    access: string;
    availability: string;
    restrictions: string;
    enabled: boolean;
    configured: boolean;
    meteredReady?: boolean;
    credentialsConfigured: boolean;
    records: number;
    estimatedCostCents: number;
  }[];
  registry: {
    id: string;
    name: string;
    coverage: string[];
    fields: string[];
    access: string;
    apiAvailable: boolean | null;
    downloadAvailable: boolean | null;
    enabled: boolean;
    restrictions: string;
    updateFrequency: string;
    sourceUrl: string | null;
  }[];
};
export type CoverageReport = {
  metrics: Record<string, number>;
  performance: {
    provider: string;
    attempts: number;
    successes: number;
    failures: number;
    last_attempt: string | null;
    cost_cents: number;
    unique_contacts: number;
  }[];
  sites: {
    id: string;
    location_id: string;
    name: string;
    original_url: string;
    final_url: string | null;
    failure_category: string;
    http_status: number | null;
    retry_eligible: boolean;
    observed_at: string;
    pages_processed: number;
    contacts_discovered: number;
  }[];
  fields: {
    location_id: string;
    name: string;
    state: string;
    is_example: boolean;
    fields: Record<string, CoverageField>;
  }[];
  entities: {
    id: string;
    location_id: string;
    decision: string;
    confidence: number;
    reasons: string[];
    record: DatasetRecord;
    source_name: string;
    source_url: string;
    license: string;
  }[];
  contributions: {
    id: string;
    location_id: string;
    name: string;
    kind: string;
    normalized_value: string;
    first_provider: string;
    is_example: boolean;
  }[];
};
export type FieldResearchStatus =
  | 'research_complete'
  | 'partially_researched'
  | 'additional_sources_available'
  | 'awaiting_provider_configuration'
  | 'source_access_blocked'
  | 'budget_exhausted'
  | 'research_exhausted'
  | 'human_review_required';
export function fieldCoverage(input: {
  found: boolean;
  conflict?: boolean;
  attempted: string[];
  blocked: string[];
  unavailable: string[];
  unconfigured: string[];
  remaining: string[];
  budgetExhausted: boolean;
}) {
  const state: FieldResearchStatus = input.conflict
    ? 'human_review_required'
    : input.found
      ? 'research_complete'
      : input.budgetExhausted
        ? 'budget_exhausted'
        : input.remaining.length
          ? 'additional_sources_available'
          : input.unconfigured.length
            ? 'awaiting_provider_configuration'
            : input.blocked.length
              ? 'source_access_blocked'
              : input.unavailable.length
                ? 'partially_researched'
                : 'research_exhausted';
  const action: Record<FieldResearchStatus, string> = {
    research_complete: 'Review the evidence and independent verification.',
    human_review_required: 'Review conflicting or ambiguous evidence.',
    budget_exhausted: 'Create a job with an appropriate higher request limit.',
    additional_sources_available: 'Run the remaining permitted sources.',
    awaiting_provider_configuration:
      'Configure or import a permitted source; metered providers need checked quota and bounded administrator approval.',
    source_access_blocked:
      'Use independent permitted sources or human research; do not retry the block.',
    partially_researched: 'Retry eligible transient failures after cooldown.',
    research_exhausted: 'No applicable configured source remains; queue human research.',
  };
  return { state, ...input, nextAction: action[state] };
}
