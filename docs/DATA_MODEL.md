# Data model

SQL migrations are authoritative. UUID-like identifiers are generated in TypeScript and stored as text. Timestamps use `timestamptz`; JSONB holds structured configuration, evidence, contracts, and explanations. Foreign keys and uniqueness constraints enforce relationships, while Drizzle types the currently implemented operational tables.

| Domain              | Tables                                                                                         | Purpose                                                                                                   |
| ------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Accounts            | organizations, users, workspaces, roles, memberships                                           | Organization ownership, workspace configuration, explicit membership and permissions                      |
| Agent configuration | departments, agent_definitions, agents, agent_tools, tool_grants                               | Reusable definitions, scoped instances, approved tools per workflow                                       |
| Execution           | workflows, workflow_executions, tasks, agent_runs, scheduled_jobs                              | Versioned workflow definitions, inputs/outputs, assignments and execution history                         |
| Oversight           | approvals, audit_events, ai_usage                                                              | Human review records, append-only application audit events, model usage/cost foundation                   |
| Sources             | data_sources, source_records                                                                   | Provider status, raw observation, external ID, URL, license, observed time                                |
| Discovery           | discovery_jobs, discovery_job_leads, outbox_events                                             | Persistent search configuration, state/checkpoint/lease, location membership, reliable queue notification |
| Prospect data       | companies, store_locations                                                                     | Business identity separate from each physical location; customer/example flags                            |
| Contacts            | contacts, contact_emails, contact_phones                                                       | Person/store role, contact method, evidence and independent verification state                            |
| Research            | enrichment_jobs, verification_results, duplicate_candidates, lead_scores                       | Research waterfall, verification evidence, ambiguous matches, versioned independent scores                |
| Outreach foundation | campaigns, campaign_steps, outreach_activities, communication_permissions, suppression_records | Five-touch definitions, eligibility/consent evidence, opt-outs; no live execution                         |

There are 37 foundation tables plus `schema_migrations` (38 total before PostGIS extension tables). Seed records initialize one organization, administrator, role, three memberships/workspaces, agent definitions/instances, one Dizzle workflow, tool grant, and source catalog. Seeds do not create invented operating history or leads.

Phase 2 adds eight operational tables (46 total including the migration ledger in portable mode): `workspace_sources`, `geography_cache`, `job_geographies`, `discovery_source_runs`, `discovery_partitions`, `source_observations`, `provider_leases`, and `merge_decisions`. Drizzle mappings for these tables are in `packages/db/src/discovery-schema.ts`.

## Key relationships

```mermaid
erDiagram
  organizations ||--o{ workspaces : contains
  users ||--o{ memberships : has
  workspaces ||--o{ memberships : grants
  workspaces ||--o{ discovery_jobs : owns
  workflows ||--o{ workflow_executions : executes
  workflow_executions ||--o{ discovery_jobs : tracks
  discovery_jobs ||--o{ discovery_job_leads : discovers
  companies ||--o{ store_locations : operates
  store_locations ||--o{ discovery_job_leads : appears
  store_locations ||--o{ source_records : evidences
  companies ||--o{ contacts : associates
  contacts ||--o{ contact_emails : publishes
  contacts ||--o{ contact_phones : publishes
  store_locations ||--o{ lead_scores : scores
  workspaces ||--o{ audit_events : audits
```

## Tenant ownership

Business-private records carry `workspace_id`. Cross-record relationships generally reference `(id, workspace_id)` to prevent linking one tenant’s location, contact, execution, or agent to another tenant’s records. Memberships govern scope selection. Global source/agent-definition catalogs contain shared configuration only. RLS is forced on tables with workspace ownership except memberships, whose reads are restricted to trusted service authorization code. Transaction-local workspace configuration avoids leaking scope across pooled connections.

## Discovery state and idempotence

`discovery_jobs.state` is checked against queued/running/paused/completed/cancelled/failed. Checkpoint is 0–6; progress is 0–100. A unique `(workspace_id, idempotency_key)` handles request retries. Lease token/time fences stale workers. `discovery_job_leads` tracks each job’s results, independent of the workspace’s accumulated prospect list. Duplicate source observations are constrained by workspace/source/external-ID/location. Unique normalized name + location key prevents repeated jobs inserting the same physical location.

Jobs and every checkpoint update corresponding task/execution/run state and audit records. Outbox entries make a committed job eventually available to BullMQ even if Redis is down. In portable mode the DB poller finds jobs directly.

## Scoring and contacts

Store fit and contact confidence are independent 0–100 integers. Score explanations/version/history are persisted. The mock workflow keeps synthetic store contacts on location records; normalized person contacts, email/phone verification tables, and enrichment tables are prepared but are not populated with fictional verified people. `research_status=simulated` is distinct from future `research_exhausted`, which must only be set after all configured permitted sources have actually been attempted within budget.

## Indexes and geography

Indexes support workspace/category, workspace/state/city/ZIP, job state/time, audit time, and undispatched outbox entries. PostgreSQL mode adds `geography(Point,4326)` and a GiST index for future `ST_DWithin` radius queries. Synthetic locations have no real coordinates; the mock never claims to satisfy actual radius/county/geographic coverage. Portable mode skips the PostGIS migration explicitly.

## Migrations

- `0001_foundation.sql`: all platform and Lead Engine foundation tables, constraints, and indexes.
- `0002_workspace_policies.sql`: tenant RLS with forced workspace-isolation policies.
- `0003_postgis.sql`: infrastructure-only PostGIS extension, geography column, and GiST index.
- `0004_real_discovery.sql`: additive source controls, source runs, geographic/cursor checkpoints, observation/merge history, data-origin labels, partial-coverage fields, and tenant policies.
- `0005_provenance_integrity.sql`: composite workspace foreign keys for observation/decision source ownership.
- `0006_boundary_postgis.sql`: infrastructure-only per-job MultiPolygon geometry and GiST index. Real store coordinates also populate the existing PostGIS geography column during ingestion.

Migration files are checksummed and recorded in `schema_migrations`; changes to applied files fail validation. Each migration commits with its ledger entry. Infrastructure migration application uses an advisory lock. Run production migrations with a privileged migration identity; runtime services should use a constrained non-superuser identity. Drizzle typed definitions currently cover operational tables; SQL fully defines planned tables. Do not use schema push to replace these migrations.

## Phase 2 provenance, geography, and source state

`workspace_sources` stores enablement, administrator-set limits, last successful operation, and last error. Permissions `sources:manage` and `duplicates:review` guard changes. Blocked sources cannot be enabled by UI or API. `provider_leases` contains shared coordination tokens only; `geography_cache` contains public Census boundaries only. All job-specific geometry, partitions, runs, observations, and merge decisions are tenant-scoped with forced RLS.

`discovery_source_runs` records logical adapter requests, returned listings, inserted locations, matches, review/error/rejection counts, elapsed processing time, release, provider fees, and partial coverage. One DuckDB query may issue several HTTP range requests; transport-level request counts/bytes are not claimed. Zero provider fees do not mean zero infrastructure cost.

`source_records` preserves source identity and the first raw snapshot; real identities are unique per workspace/source/external-ID. Its canonical URL and last-seen time may be updated, while append-only `source_observations` retain raw input, normalized values, evidence and retrieval time. A content hash excluding observation time prevents identical replay from adding duplicate observations; changed normalization or evidence produces a new observation. Mock identities retain Phase 1's location-scoped uniqueness.

`store_locations.data_origin` distinguishes real, mock, imported, and manual records. `is_example` remains authoritative for fixture labeling and merge isolation. Merged rows remain as aliases via a composite-tenant `merged_into_id`; source evidence is never deleted. Human merge/keep-separate decisions are persisted with actor and reasons. Historical job counts describe what was processed at that time, while result associations point to the surviving canonical records.

PostGIS schema compatibility is implemented but has not been verified against external PostgreSQL here. Portable geographic filtering uses the same Census geometry through Turf; it does not emulate PostGIS.
