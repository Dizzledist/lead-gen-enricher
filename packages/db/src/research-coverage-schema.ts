import { pgTable, text, jsonb, integer, timestamp, boolean } from 'drizzle-orm/pg-core';
// SQL migrations define authoritative tenant foreign keys and constraints.
export const researchSettings = pgTable('research_settings', {
  workspaceId: text('workspace_id').primaryKey(),
  settings: jsonb('settings'),
  revision: integer('revision'),
  updatedBy: text('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }),
});
export const researchDatasets = pgTable('research_datasets', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  provider: text('provider'),
  sourceName: text('source_name'),
  sourceUrl: text('source_url'),
  license: text('license'),
  contentHash: text('content_hash'),
  recordCount: integer('record_count'),
  importedBy: text('imported_by'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
});
export const researchDatasetRecords = pgTable('research_dataset_records', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  datasetId: text('dataset_id'),
  externalId: text('external_id'),
  state: text('state'),
  record: jsonb('record'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
});
export const researchEntityLinks = pgTable('research_entity_links', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  locationId: text('location_id'),
  recordId: text('record_id'),
  confidence: integer('confidence'),
  decision: text('decision'),
  reasons: jsonb('reasons'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
});
export const researchProviderRuns = pgTable('research_provider_runs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  jobId: text('job_id'),
  locationId: text('location_id'),
  provider: text('provider'),
  inputHash: text('input_hash'),
  state: text('state'),
  requests: integer('requests'),
  newContacts: integer('new_contacts'),
  costCents: integer('cost_cents'),
  result: jsonb('result'),
  error: jsonb('error'),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }),
  finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'string' }),
});
export const researchContactContributions = pgTable('research_contact_contributions', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  locationId: text('location_id'),
  kind: text('kind'),
  normalizedValue: text('normalized_value'),
  dedupeKey: text('dedupe_key'),
  firstProvider: text('first_provider'),
  evidenceId: text('evidence_id'),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }),
});
export const researchSiteAttempts = pgTable('research_site_attempts', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  jobId: text('job_id'),
  locationId: text('location_id'),
  originalUrl: text('original_url'),
  finalUrl: text('final_url'),
  httpStatus: integer('http_status'),
  failureCategory: text('failure_category'),
  retryEligible: boolean('retry_eligible'),
  pagesProcessed: integer('pages_processed'),
  contactsDiscovered: integer('contacts_discovered'),
  observedAt: timestamp('observed_at', { withTimezone: true, mode: 'string' }),
  details: jsonb('details'),
});
