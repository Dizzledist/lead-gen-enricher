import { pgTable, text, jsonb, integer, boolean, timestamp, primaryKey } from 'drizzle-orm/pg-core';
// SQL migrations are authoritative for constraints and tenant foreign keys.
export const leadResearchJobs = pgTable('lead_research_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  executionId: text('execution_id'),
  discoveryJobId: text('discovery_job_id'),
  requestedBy: text('requested_by'),
  name: text('name'),
  kind: text('kind'),
  state: text('state'),
  config: jsonb('config'),
  idempotencyKey: text('idempotency_key'),
  planned: boolean('planned'),
  counts: jsonb('counts'),
  stages: jsonb('stages'),
  warnings: jsonb('warnings'),
  requests: integer('requests'),
  costCents: integer('cost_cents'),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }),
});
export const leadResearchTargets = pgTable(
  'lead_research_targets',
  {
    workspaceId: text('workspace_id'),
    parentId: text('parent_id'),
    locationId: text('location_id'),
    inputHash: text('input_hash'),
    enrichmentJobId: text('enrichment_job_id'),
    batchId: text('batch_id'),
    reused: boolean('reused'),
    state: text('state'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.parentId, t.locationId] })],
);
