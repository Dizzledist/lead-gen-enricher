import { z } from 'zod';
import { normalize } from './index';
export const ReviewKind = z.enum([
  'website',
  'category',
  'duplicate',
  'contact',
  'owner_conflict',
  'email',
  'decision_maker',
  'evidence',
]);
export const ReviewProposal = z
  .object({
    locationId: z.string().min(1).max(150),
    kind: ReviewKind,
    proposal: z.string().trim().max(2000).optional(),
    sourceUrl: z.string().url().optional(),
    note: z.string().trim().min(8).max(1000),
    relatedId: z.string().min(1).max(150).optional(),
    accessReviewed: z.boolean().default(false),
  })
  .strict();
export const ReviewDecision = z
  .object({
    id: z.string().min(1).max(150),
    revision: z.number().int().min(0),
    decision: z.enum(['approve', 'reject', 'resolve']),
    note: z.string().trim().min(8).max(1000),
    accessReviewed: z.boolean().default(false),
  })
  .strict();
export const RetryMissing = z
  .object({
    locationIds: z.array(z.string().min(1).max(150)).min(1).max(100),
    maxRequests: z.number().int().min(2).max(2000).default(200),
    maxPages: z.number().int().min(2).max(15).default(8),
  })
  .strict();
export const PreparedProvider = z.enum([
  'search',
  'openmart',
  'data-axle',
  'clay',
  'fullenrich',
  'email-verification',
  'phone-verification',
]);
export const ProviderPreparation = z
  .object({
    provider: PreparedProvider,
    mode: z.literal('disabled').default('disabled'),
    requestLimit: z.number().int().min(1).max(1000).default(30),
    jobBudgetCents: z.number().int().min(0).max(100000).default(0),
    perContactBudgetCents: z.number().int().min(0).max(10000).default(0),
    quotedRequestCents: z.number().int().min(0).max(10000).default(0),
  })
  .strict();
export type WebsiteIdentity = {
  name: string;
  address: string;
  city: string;
  state: string;
  phone: string | null;
};
export function websiteAssociation(store: WebsiteIdentity, text: string) {
  const flat = (v: string) => normalize(v).replace(/[^a-z0-9]/g, ''),
    hay = flat(text),
    contains = (v: string) => !!flat(v) && hay.includes(flat(v));
  const cleanName = store.name.replace(/\b(llc|inc|corp|corporation)\b/gi, '').trim();
  const name = cleanName.length >= 3 && contains(cleanName),
    address = store.address.length >= 4 && contains(store.address),
    city = contains(store.city),
    phone =
      !!store.phone && text.replace(/\D/g, '').includes(store.phone.replace(/\D/g, '').slice(-10));
  const signals = [
    ...(name ? ['business_name'] : []),
    ...(address ? ['street_address'] : []),
    ...(phone ? ['phone'] : []),
    ...(city ? ['city'] : []),
  ];
  const supported = name && city && (address || phone),
    confidence = supported
      ? address && phone
        ? 98
        : 90
      : name && city
        ? 60
        : phone && city
          ? 55
          : 10;
  return {
    supported,
    confidence,
    signals,
    independentSignals: Number(name) + Number(address) + Number(phone),
    reason: supported
      ? 'Business name and independent street-address/phone evidence.'
      : 'Insufficient independent location evidence; human review required.',
  };
}
export type LeadReview = {
  id: string;
  location_id: string;
  name: string;
  is_example: boolean;
  kind: z.infer<typeof ReviewKind>;
  state: string;
  revision: number;
  proposal: string | null;
  source_url: string | null;
  related_id: string | null;
  evidence: Record<string, unknown>;
  note: string | null;
  decided_by: string | null;
  created_at: string;
};
export type ResearchConfidence = {
  location_id: string;
  business_identity: number;
  owner_association: number;
  manager_association: number;
  purchasing_authority: number;
  person_email_association: number;
  email_deliverability: 'deliverable' | 'unknown';
};
