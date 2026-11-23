import {
  pgTable,
  text,
  timestamp,
  jsonb,
  integer,
  boolean,
  primaryKey,
  uniqueIndex,
  doublePrecision,
} from 'drizzle-orm/pg-core';
import type { SearchConfig, JobState } from '@businessos/core';
const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();
export const organizations = pgTable('organizations', {
  id: text().primaryKey(),
  name: text().notNull(),
  createdAt: createdAt(),
});
export const users = pgTable('users', {
  id: text().primaryKey(),
  email: text().notNull().unique(),
  displayName: text('display_name').notNull(),
  createdAt: createdAt(),
});
export const workspaces = pgTable('workspaces', {
  id: text().primaryKey(),
  organizationId: text('organization_id')
    .notNull()
    .references(() => organizations.id),
  slug: text().notNull().unique(),
  name: text().notNull(),
  industry: text().notNull(),
  enabledModules: jsonb('enabled_modules').$type<string[]>().notNull(),
  createdAt: createdAt(),
});
export const roles = pgTable('roles', {
  id: text().primaryKey(),
  name: text().notNull(),
  permissions: jsonb().$type<string[]>().notNull(),
});
export const memberships = pgTable(
  'memberships',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    roleId: text('role_id')
      .notNull()
      .references(() => roles.id),
  },
  (t) => [primaryKey({ columns: [t.userId, t.workspaceId] })],
);
export const discoveryJobs = pgTable(
  'discovery_jobs',
  {
    id: text().primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    executionId: text('execution_id').notNull(),
    name: text().notNull(),
    state: text().$type<JobState>().notNull(),
    config: jsonb().$type<SearchConfig>().notNull(),
    checkpoint: integer().notNull().default(0),
    progress: integer().notNull().default(0),
    attempts: integer().notNull().default(0),
    recordsFound: integer('records_found').notNull().default(0),
    duplicates: integer().notNull().default(0),
    error: text(),
    coveragePartial: boolean('coverage_partial').notNull().default(false),
    warnings: jsonb().$type<string[]>().notNull().default([]),
    idempotencyKey: text('idempotency_key').notNull(),
    leaseToken: text('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'string' }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
  },
  (t) => [uniqueIndex('discovery_idempotency_idx').on(t.workspaceId, t.idempotencyKey)],
);
export const storeLocations = pgTable('store_locations', {
  id: text().primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  companyId: text('company_id').notNull(),
  name: text().notNull(),
  address: text().notNull(),
  city: text().notNull(),
  state: text().notNull(),
  zip: text().notNull(),
  latitude: doublePrecision(),
  longitude: doublePrecision(),
  locationKey: text('location_key').notNull(),
  normalizedName: text('normalized_name').notNull(),
  category: text().notNull(),
  website: text(),
  phone: text(),
  email: text(),
  isExample: boolean('is_example').notNull(),
  dataOrigin: text('data_origin').$type<'real' | 'mock' | 'imported' | 'manual'>().notNull(),
  socials: jsonb().$type<string[]>().notNull(),
  operatingStatus: text('operating_status'),
  mergedIntoId: text('merged_into_id'),
  researchStatus: text('research_status').notNull(),
  storeFit: integer('store_fit').notNull(),
  contactConfidence: integer('contact_confidence').notNull(),
  scoreReasons: jsonb('score_reasons').$type<string[]>().notNull(),
  sourceUrl: text('source_url').notNull(),
  sourcesChecked: jsonb('sources_checked').$type<string[]>().notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
});
export const auditEvents = pgTable('audit_events', {
  id: text().primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  actorId: text('actor_id').notNull(),
  action: text().notNull(),
  entityId: text('entity_id').notNull(),
  details: jsonb().$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
});
// SQL migrations are authoritative for the full future-facing schema and composite
// tenant foreign keys. Typed operational tables are expanded with each module.
export * from './discovery-schema';

export * from './enrichment-schema';

export * from './research-coverage-schema';

export * from './pipeline-schema';
export * from './recovery-schema';
export * from './metered-schema';
