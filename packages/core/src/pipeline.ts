import { z } from 'zod';
import { ProviderId } from './research-coverage';
export const ResearchGoals = z.enum(['business_email', 'owner', 'manager', 'buyer', 'owner_email']);
export const PipelineOptions = z
  .object({
    providers: z.array(ProviderId).max(15).optional(),
    requestedFields: z
      .array(ResearchGoals)
      .min(1)
      .max(5)
      .default(['business_email', 'owner', 'manager', 'buyer', 'owner_email']),
    maxLeads: z.number().int().min(1).max(10000).default(1000),
    batchSize: z.number().int().min(1).max(100).default(25),
    maxPages: z.number().int().min(2).max(15).default(8),
    maxRequests: z.number().int().min(2).max(2000).default(400),
    budgetCents: z.literal(0).default(0),
    website: z.boolean().default(true),
    verifyEmail: z.boolean().default(true),
    phoneChecks: z.boolean().default(true),
    excludeCustomers: z.boolean().default(true),
    includeExamples: z.boolean().default(false),
    retryMissing: z.boolean().default(false),
  })
  .strict();
export type PipelineOptions = z.infer<typeof PipelineOptions>;
export const BackfillRequest = z
  .object({
    name: z.string().trim().min(1).max(120).default('Enrich existing leads'),
    scope: z
      .enum(['all', 'selected', 'missing_email', 'missing_owner', 'missing_buyer', 'verification'])
      .default('all'),
    locationIds: z.array(z.string().min(1).max(150)).min(1).max(10000).optional(),
    searchId: z.string().max(150).optional(),
    enrichment: PipelineOptions.default(() => PipelineOptions.parse({})),
  })
  .strict()
  .refine((v) => v.scope !== 'selected' || !!v.locationIds?.length, 'Select at least one lead.');
export const PIPELINE_ACTIVE = [
  'created',
  'discovering',
  'deduplicating',
  'enriching',
  'verifying',
  'scoring',
] as const;
export type PipelineJob = {
  id: string;
  discovery_job_id: string | null;
  name: string;
  kind: string;
  state: string;
  error: string | null;
  config: { enrichment: PipelineOptions; [key: string]: unknown };
  counts: Record<string, number>;
  warnings: string[];
  stages: Record<string, { state: string; done: number; total: number }>;
  cost_cents: number;
  requests: number;
  created_at: string;
  updated_at: string;
};
