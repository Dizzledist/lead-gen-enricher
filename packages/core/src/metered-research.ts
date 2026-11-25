import { z } from 'zod';
export const MeteredProvider = z.enum(['search', 'openmart']);
export type MeteredProvider = z.infer<typeof MeteredProvider>;
export const MeteredSettingsInput = z
  .object({
    provider: MeteredProvider,
    revision: z.number().int().min(0),
    enabled: z.boolean(),
    maxRequests: z.number().int().min(1).max(2000),
    budgetCents: z.number().int().min(0).max(100000),
    quotedRequestCents: z.number().int().min(0).max(10000),
    quotaUnitsPerRequest: z.number().int().min(1).max(10000),
    minIntervalMs: z.number().int().min(1500).max(60000).default(2000),
    accessReviewed: z.literal(true),
  })
  .strict();
export const MeteredApprovalInput = z
  .object({
    provider: MeteredProvider,
    maxRequests: z.number().int().min(1).max(500),
    budgetCents: z.number().int().min(0).max(50000),
    locationIds: z.array(z.string().min(1).max(150)).max(100).default([]),
    hours: z.number().int().min(1).max(168).default(24),
    note: z.string().trim().min(12).max(1000),
    approveMeteredUse: z.literal(true),
  })
  .strict();
export const MeteredCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('configure'), ...MeteredSettingsInput.shape }).strict(),
  z.object({ action: z.literal('test'), provider: MeteredProvider }).strict(),
  z.object({ action: z.literal('approve'), ...MeteredApprovalInput.shape }).strict(),
  z
    .object({
      action: z.literal('revoke'),
      provider: MeteredProvider,
      approvalId: z.string().uuid(),
    })
    .strict(),
]);
