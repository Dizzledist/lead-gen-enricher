import { z } from 'zod';
import { PipelineOptions } from './pipeline';
export * from './pipeline';
export * from './recovery';

export const STATES = [
  ['AL', 'Alabama'],
  ['AK', 'Alaska'],
  ['AZ', 'Arizona'],
  ['AR', 'Arkansas'],
  ['CA', 'California'],
  ['CO', 'Colorado'],
  ['CT', 'Connecticut'],
  ['DE', 'Delaware'],
  ['FL', 'Florida'],
  ['GA', 'Georgia'],
  ['HI', 'Hawaii'],
  ['ID', 'Idaho'],
  ['IL', 'Illinois'],
  ['IN', 'Indiana'],
  ['IA', 'Iowa'],
  ['KS', 'Kansas'],
  ['KY', 'Kentucky'],
  ['LA', 'Louisiana'],
  ['ME', 'Maine'],
  ['MD', 'Maryland'],
  ['MA', 'Massachusetts'],
  ['MI', 'Michigan'],
  ['MN', 'Minnesota'],
  ['MS', 'Mississippi'],
  ['MO', 'Missouri'],
  ['MT', 'Montana'],
  ['NE', 'Nebraska'],
  ['NV', 'Nevada'],
  ['NH', 'New Hampshire'],
  ['NJ', 'New Jersey'],
  ['NM', 'New Mexico'],
  ['NY', 'New York'],
  ['NC', 'North Carolina'],
  ['ND', 'North Dakota'],
  ['OH', 'Ohio'],
  ['OK', 'Oklahoma'],
  ['OR', 'Oregon'],
  ['PA', 'Pennsylvania'],
  ['RI', 'Rhode Island'],
  ['SC', 'South Carolina'],
  ['SD', 'South Dakota'],
  ['TN', 'Tennessee'],
  ['TX', 'Texas'],
  ['UT', 'Utah'],
  ['VT', 'Vermont'],
  ['VA', 'Virginia'],
  ['WA', 'Washington'],
  ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'],
  ['WY', 'Wyoming'],
] as const;
export const CATEGORIES = [
  'Smoke shops',
  'Vape shops',
  'Tobacco shops',
  'Head shops',
  'CBD stores',
] as const;
export const RESEARCH_OPTIONS = [
  ['businessInfo', 'Collect business information'],
  ['website', 'Find business website'],
  ['email', 'Find business email'],
  ['owner', 'Find owner'],
  ['generalManager', 'Find general manager'],
  ['purchasingManager', 'Find purchasing manager'],
  ['enrich', 'Enrich missing contacts'],
  ['verifyEmail', 'Verify email addresses'],
  ['classifyPhone', 'Classify phone numbers'],
  ['deduplicate', 'Remove duplicates'],
  ['excludeCustomers', 'Exclude existing customers'],
] as const;
export const SearchSchema = z
  .object({
    name: z.string().trim().min(1).max(120).default('Retail discovery'),
    scope: z.enum(['nationwide', 'states', 'state', 'county', 'city', 'zip', 'radius']),
    states: z
      .array(
        z.string().refine((s) => STATES.some(([code]) => code === s), 'Select a valid US state'),
      )
      .max(50)
      .default([]),
    city: z.string().trim().max(100).default(''),
    county: z.string().trim().max(100).default(''),
    zip: z.string().trim().default(''),
    radiusMiles: z.number().min(1).max(250).default(25),
    categories: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
    sources: z.array(z.enum(['mock', 'smokeshops', 'overture', 'osm'])).min(1),
    options: z.record(z.string(), z.boolean()).default({}),
    mode: z.enum(['research', 'prepare_outreach']).default('research'),
    workflowMode: z
      .enum(['discovery_only', 'discovery_enrichment', 'outreach_preparation'])
      .default('discovery_enrichment'),
    enrichment: PipelineOptions.default(() => PipelineOptions.parse({})),
    budgetCents: z.number().int().min(0).max(100000).default(0),
    maxRequests: z.number().int().min(1).max(1000).optional(),
    maxRecords: z.number().int().min(1).max(10000).optional(),
  })
  .superRefine((s, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (s.scope !== 'nationwide' && s.scope !== 'zip' && !s.states.length)
      issue('states', 'Select at least one state.');
    if (['state', 'county', 'city', 'radius'].includes(s.scope) && s.states.length !== 1)
      issue('states', 'Select exactly one state for this scope.');
    if (['city', 'radius'].includes(s.scope) && !s.city) issue('city', 'Enter a city.');
    if (s.scope === 'county' && !s.county) issue('county', 'Enter a county.');
    if (s.scope === 'zip' && !/^\d{5}$/.test(s.zip)) issue('zip', 'Enter a five-digit ZIP code.');
    if (s.sources.includes('mock') && s.sources.length > 1)
      issue('sources', 'Choose real discovery sources or mock fixtures separately.');
  });
export type SearchConfig = z.infer<typeof SearchSchema>;
export const DEFAULT_SEARCH: SearchConfig = {
  name: 'Charlotte retail discovery',
  scope: 'city',
  states: ['NC'],
  city: 'Charlotte',
  county: '',
  zip: '',
  radiusMiles: 25,
  categories: ['Smoke shops', 'Vape shops'],
  sources: ['mock'],
  options: Object.fromEntries(RESEARCH_OPTIONS.map(([key]) => [key, true])),
  mode: 'research',
  workflowMode: 'discovery_only',
  enrichment: PipelineOptions.parse({}),
  budgetCents: 0,
};
export type JobState = 'queued' | 'running' | 'paused' | 'completed' | 'cancelled' | 'failed';
const TRANSITIONS: Record<JobState, JobState[]> = {
  queued: ['running', 'paused', 'cancelled'],
  running: ['paused', 'completed', 'cancelled', 'failed'],
  paused: ['queued', 'cancelled'],
  failed: ['queued', 'cancelled'],
  completed: [],
  cancelled: [],
};
export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
export function assertTransition(from: JobState, to: JobState) {
  if (!TRANSITIONS[from].includes(to))
    throw new AppError('INVALID_TRANSITION', `Cannot change a ${from} job to ${to}.`, 409);
}
export function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '');
}
export function canonicalDomain(website?: string | null) {
  try {
    return new URL(website || '').hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
export type Candidate = {
  externalId: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  category: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  latitude: number;
  longitude: number;
  sourceUrl: string;
  isExample: boolean;
};
export function locationKey(c: Pick<Candidate, 'address' | 'city' | 'state'>) {
  return [normalize(c.address), normalize(c.city), c.state].join('|');
}
export function matchCandidate(a: Candidate, b: Candidate): 'exact' | 'review' | 'distinct' {
  if (locationKey(a) === locationKey(b) && normalize(a.name) === normalize(b.name)) return 'exact';
  // Shared domain or phone alone cannot collapse distinct physical locations.
  if (locationKey(a) === locationKey(b)) return 'review';
  if (a.address && b.address && locationKey(a) !== locationKey(b)) return 'distinct';
  if (
    (canonicalDomain(a.website) && canonicalDomain(a.website) === canonicalDomain(b.website)) ||
    (a.phone && a.phone === b.phone)
  )
    return 'review';
  return 'distinct';
}
export function scoreLead(c: Candidate) {
  const fit = Math.min(
    100,
    45 +
      (CATEGORIES.includes(c.category as (typeof CATEGORIES)[number]) ? 25 : 10) +
      (c.address ? 15 : 0) +
      (c.website ? 10 : 0),
  );
  return {
    storeFit: fit,
    contactConfidence: c.email ? 25 : c.phone ? 10 : 0,
    reasons: [
      'Retail category match',
      c.address
        ? 'Physical address supplied by source'
        : 'Street address missing; no postal address inferred',
      c.website ? 'Website supplied by source' : 'Website unavailable',
      'Decision-maker identity not verified',
      c.isExample
        ? 'Synthetic fixture; no deliverability or identity verification performed'
        : 'Published contact is not a verified purchasing contact',
    ],
  };
}
export function csvCell(value: unknown) {
  let safe = String(value ?? '');
  // Prevent spreadsheet formula execution, including leading whitespace/control characters.
  // eslint-disable-next-line no-control-regex -- CSV formula prefixes can hide behind control characters.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(safe)) safe = "'" + safe;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function geographyLabel(s: SearchConfig) {
  if (s.scope === 'nationwide') return 'United States · all 50 states';
  if (s.scope === 'zip') return `ZIP ${s.zip}`;
  if (s.scope === 'county') return `${s.county} County, ${s.states.join(', ')}`;
  if (s.scope === 'city') return `${s.city}, ${s.states[0]}`;
  if (s.scope === 'radius') return `${s.city}, ${s.states[0]} · ${s.radiusMiles} mi`;
  return s.states.join(', ');
}
export const WORKFLOW_STEPS = [
  'Discover example businesses',
  'Merge and deduplicate',
  'Research contacts (simulation)',
  'Record verification limitations',
  'Score leads',
  'Prepare results',
] as const;
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonicalJson(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export type Workspace = {
  id: string;
  name: string;
  slug: string;
  industry: string;
  enabledModules: string[];
};
export type DiscoveryJob = {
  id: string;
  workspaceId: string;
  name: string;
  state: JobState;
  config: SearchConfig;
  checkpoint: number;
  progress: number;
  attempts: number;
  recordsFound: number;
  duplicates: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  coveragePartial?: boolean;
  warnings?: string[];
  sourceStats?: SourceRunStats[];
};
export type SourceRunStats = {
  sourceId: string;
  state: string;
  requests: number;
  listings: number;
  inserted: number;
  matched: number;
  reviewCount: number;
  errorCount: number;
  rejected: number;
  elapsedMs: number;
  coveragePartial: boolean;
  lastError: string | null;
  release: string | null;
  costCents: number;
};
export type SourceSetting = {
  id: string;
  name: string;
  enabled: boolean;
  configured: boolean;
  availability: string;
  description: string;
  attribution: string;
  maxRequests: number;
  pageSize: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  collected: number;
};
export type DiscoveryCategoryMatch = {
  category: string;
  basis: 'source_category' | 'business_name';
  reviewRequired: boolean;
  matchedValues: string[];
};
export type Lead = {
  id: string;
  workspaceId: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  category: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  isExample: boolean;
  storeFit: number;
  contactConfidence: number;
  researchStatus: string;
  reasons: string[];
  sourceUrl: string;
  sourcesChecked: string[];
  createdAt: string;
  dataOrigin?: 'real' | 'mock' | 'imported' | 'manual';
  categoryReviewed?: boolean;
  corrections?: {
    field: string;
    originalValue: string | null;
    value: string | null;
    authority: string;
    sourceUrl: string;
    note: string;
  }[];
  sourceEvidence?: {
    sourceId: string;
    externalId: string;
    sourceUrl: string;
    license: string;
    observedAt: string;
    categoryMatch?: DiscoveryCategoryMatch | null;
  }[];
};
export type AuditEvent = {
  id: string;
  workspaceId: string | null;
  action: string;
  actorId: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
};
export type Snapshot = {
  pipelines?: import('./pipeline').PipelineJob[];
  workspaces: Workspace[];
  jobs: DiscoveryJob[];
  leads: Lead[];
  events: AuditEvent[];
  runtimeMode: string;
};
export * from './enrichment';
export * from './research-coverage';
export * from './metered-research';
