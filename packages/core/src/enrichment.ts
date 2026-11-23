import { z } from 'zod';
import { ProviderId, ResearchSettings, FailureCategory } from './research-coverage';
import { ResearchGoals } from './pipeline';
export const EnrichmentRequest = z.object({
  locationIds: z.array(z.string().min(1)).max(500).optional(),
  searchId: z.string().optional(),
  mode: z
    .enum(['all', 'missing', 'owners', 'verify', 'retry', 'buyers', 'unresolved'])
    .default('missing'),
  maxLeads: z.number().int().min(1).max(500).default(50),
  maxPages: z.number().int().min(2).max(15).default(8),
  maxRequests: z.number().int().min(2).max(2000).default(400),
  budgetCents: z.literal(0).default(0),
  providers: z.array(ProviderId).max(15).default(['website', 'verification']),
  researchSettings: ResearchSettings.optional(),
  fullResearch: z.boolean().default(false),
  sourceSelection: z.array(ProviderId).max(15).optional(),
  requestedFields: z
    .array(ResearchGoals)
    .min(1)
    .max(5)
    .default(['business_email', 'owner', 'manager', 'buyer', 'owner_email']),
  phoneChecks: z.boolean().default(true),
  retryMissing: z.boolean().default(false),
});
export type EnrichmentConfig = z.infer<typeof EnrichmentRequest>;
export const ResearchClaim = z.object({
  kind: z.enum(['email', 'phone', 'person', 'social', 'contact_form', 'website']),
  value: z.string().min(1).max(2000),
  original: z.string().max(2000),
  person: z.string().max(150).nullable().default(null),
  role: z
    .enum(['owner', 'buyer', 'manager', 'officer', 'registered_agent', 'unknown'])
    .default('unknown'),
  association: z.enum(['business', 'person', 'unconfirmed', 'third_party']),
  businessConfidence: z.number().int().min(0).max(100),
  personConfidence: z.number().int().min(0).max(100).default(0),
  contactConfidence: z.number().int().min(0).max(100).default(0),
  roleConfidence: z.number().int().min(0).max(100).default(0),
  emailBusinessConfidence: z.number().int().min(0).max(100).default(0),
  provider: z.string().max(80).optional(),
  classificationReason: z.string().max(500).optional(),
  roleDetail: z
    .enum([
      'owner',
      'co_owner',
      'general_manager',
      'store_manager',
      'purchasing_manager',
      'buyer',
      'business_officer',
      'registered_agent',
      'unknown',
    ])
    .optional(),
  sourceUrl: z.string().url(),
  title: z.string().max(300),
  method: z.string().max(100),
  excerpt: z.string().max(600),
  retrievedAt: z.string(),
});
export type ResearchClaim = z.infer<typeof ResearchClaim>;
export const ResearchPage = z.object({
  url: z.string().url(),
  title: z.string(),
  status: z.string(),
  error: z.string().nullable(),
  retrievedAt: z.string(),
  hash: z.string(),
  claims: z.array(ResearchClaim).max(500),
  links: z.array(z.string()).max(100),
  depth: z.number().int(),
  bytes: z.number().int(),
  policyText: z.string().max(100000).optional(),
  originalUrl: z.string().optional(),
  finalUrl: z.string().nullable().optional(),
  httpStatus: z.number().int().nullable().optional(),
  failureCategory: FailureCategory.optional(),
  retryEligible: z.boolean().optional(),
  rendered: z.boolean().optional(),
  identityText: z.string().max(12000).optional(),
  proposedUrl: z.string().url().optional(),
});
export type ResearchPage = z.infer<typeof ResearchPage>;
export const WebsiteResult = z.object({
  pages: z.array(ResearchPage).max(30),
  requests: z.number().int(),
  limited: z.boolean(),
  remaining: z.array(z.string()).max(100),
});
export type WebsiteResult = z.infer<typeof WebsiteResult>;
export type ContactEmail = {
  id: string;
  email: string;
  kind: string;
  association: string;
  verification_status: string;
  verified_at: string | null;
  source_url: string;
  person_name: string | null;
  role: string;
  business_confidence: number;
  person_confidence: number;
  contact_confidence: number;
  deliverability: string;
  review_status: string;
};
export type EnrichmentLead = {
  id: string;
  name: string;
  city: string;
  state: string;
  address: string;
  category: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  is_example: boolean;
  emails: ContactEmail[];
  people: {
    id: string;
    name: string | null;
    role: string;
    identity_confidence: number;
    evidence: unknown;
    review_status: string;
  }[];
  phones: { number: string; classification: string; verification_status: string }[];
  sources: string[];
  status: string;
  last_researched: string | null;
  fields: Record<string, { state: string; reason: string; providers: string[] }>;
  cost_cents: number;
  metered_reserved_cents?: number;
  metered_billing_status?: string;
  classification: string;
};
export type EnrichmentBatch = {
  parent_id?: string | null;
  id: string;
  state: string;
  mode: string;
  total: number;
  done: number;
  requests: number;
  cost_cents: number;
  error: string | null;
  created_at: string;
};
export type EnrichmentSnapshot = {
  leads: EnrichmentLead[];
  jobs: EnrichmentBatch[];
  summary: Record<string, number>;
  providers: { id: string; name: string; status: string; reason: string }[];
  total: number;
  page: number;
  pageSize: number;
};
export function contactClassification(
  people: { name: string | null; role: string; review_status: string }[],
  emails: {
    kind: string;
    role: string;
    association: string;
    review_status: string;
    deliverability: string;
    person_name?: string | null;
  }[],
  status: string,
) {
  const active = people.filter((p) => p.name && p.review_status !== 'rejected'),
    owners = active.filter((p) => p.role === 'owner'),
    contacts = emails.filter(
      (e) => e.review_status !== 'rejected' && e.association !== 'third_party',
    );
  const decision = contacts.filter(
    (e) => e.kind === 'person' && e.association === 'person' && ['owner', 'buyer'].includes(e.role),
  );
  if (owners.length > 1) return 'Conflicting evidence';
  if (
    decision.some(
      (e) =>
        e.review_status === 'confirmed' &&
        active.some(
          (p) => p.role === e.role && p.name === e.person_name && p.review_status === 'confirmed',
        ),
    )
  )
    return 'Confirmed owner/buyer business email';
  if (decision.length) return 'Likely owner/buyer business email';
  if (owners.length) return 'Owner identified, email missing';
  if (
    contacts.some(
      (e) =>
        e.kind === 'store' && e.association === 'business' && e.deliverability === 'deliverable',
    )
  )
    return 'Verified generic business email';
  return contacts.length
    ? 'Unverified business email'
    : status === 'research_exhausted'
      ? 'Research exhausted'
      : 'Unverified business email';
}
