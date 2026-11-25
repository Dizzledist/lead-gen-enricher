> Current schema includes the Phase 4 additions below (59 common tables). Earlier phase sections describe their additive baseline.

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

## Phase 3 implemented entities

Migration `0007_contact_research.sql` extends the existing contacts, contact_emails, contact_phones and enrichment_jobs rather than creating a disconnected contact system. `0008_research_indexes.sql` adds workspace/location lookup indexes. All applied Phase 1/2 migrations remain unchanged.

- `enrichment_batches`: workspace/execution FK, validated request snapshot, action/mode, idempotency key, total, request/cost accounting and lifecycle state.
- `enrichment_jobs`: existing per-location jobs gain batch FK, token/lease, attempts, requests, structured errors and checkpoint. Batch/location uniqueness prevents duplicate items.
- `research_profiles`: one workspace/location profile with independent field states, classifications, retry reasons and last research time.
- `research_attempts`: unique location/provider/input fingerprint, result, status, cooldown, useful-evidence count and zero cost.
- `research_pages`: unique job/URL checkpoints with page title/hash, policy text where applicable, extracted claims, discovered links, bytes, retrieval time and structured access/failure history.
- `research_evidence`: append-retained claim snapshots, raw/normalized contact values, URL/title/method/excerpt/time and independent confidence. Hashes omit retrieval time for repeat idempotence. Human decisions are retained.
- `enrichment_outbox`: durable batch notifications, tenant FK and dispatch timestamps.
- `contacts`: identity key, explicit role, identity confidence, evidence and review status. Generic inboxes have no person name.
- `contact_emails`: original text, normalized email, generic/person kind, association, three confidence dimensions, verification status, deliverability, last DNS check and human review. MX presence never sets deliverable.
- `contact_phones`: normalized E.164 where valid, numbering-plan status, unknown line type and source evidence.

New tenant tables force workspace RLS. Every operational contact/location query has a workspace predicate and transaction-local RLS context. Composite foreign keys enforce tenant ownership of batches, jobs, contacts and evidence. Drizzle mappings cover the implemented entities; migrations remain authoritative for constraints.

## Phase 4 additions

Migrations `0009_research_coverage.sql` and `0010_contact_contribution_identity.sql` are additive. Migrations 0001-0008 were not edited. Fresh migration/seed/replay contains **59 common tables**. New tenant tables force RLS and composite workspace foreign keys; all runtime operations also apply workspace predicates and transaction-local RLS context.

| Entity                           | Purpose                                                                                                                                                                                                                |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `research_settings`              | Workspace settings JSON, revision and updater; ordered sources, zero spend limits, request caps and thresholds. Optimistic revision rejects stale edits.                                                               |
| `research_datasets`              | Idempotent content hash, provider, source URL/name, license and reviewed-access import metadata.                                                                                                                       |
| `research_dataset_records`       | Raw/normalized public-data record, state, legal/DBA identity and source observation; legal entity is not a store location.                                                                                             |
| `research_entity_links`          | Candidate location association, confidence, reasons and matched/review/rejected decision with review provenance.                                                                                                       |
| `research_provider_runs`         | Source/job/input-fingerprint state, error/result, operation count, zero cost, new-contact count and timestamps.                                                                                                        |
| `research_contact_contributions` | First source, evidence and unique contribution key. Email uniqueness is workspace-wide; person keys include location plus name. Existing Phase 3 evidence is backfilled as baseline, never as new Phase 4 attribution. |
| `research_site_attempts`         | Original/final URL, HTTP status when known, failure category, retry eligibility, timestamp, pages/contacts and diagnostic detail per logical website attempt.                                                          |

`contacts.role_confidence` and `contact_emails.email_business_confidence` complete the six-dimensional resolver alongside existing identity, person/business association, person/email association and deliverability fields. Registered-agent and officer roles stay explicit. The original evidence remains append-retained; derived association can be downgraded without rewriting source history. Human review decisions remain authoritative on re-ingestion.

`enrichment_profiles.fields` stores rich field-level coverage states and source lists. Batch/job state uses the existing workflow state machine, so partial source coverage never implies all fields were resolved. Request reservations, source checkpoints, contact writes and attribution remain fenced under the active job/location lease. Database constraints retain zero monetary cost and paid adapters remain inaccessible. Actual external RLS/distributed concurrency still requires provisioned infrastructure verification.

CBD matching adds no tables or migrations. Source-observation `evidence.categoryMatch` records requested category, matching basis (`source_category` or `business_name`), matched published values and a review-required flag. The API exposes the latest tenant-scoped observation through each lead's source evidence, including CSV source-evidence export. This is category evidence, not product inventory or owner/contact verification. Existing canonical categories remain intact when another discovery job matches the same source ID.

## Unified pipeline additions

Additive migration `0011_unified_lead_research.sql` adds two tables and the per-location `enrichment_jobs.stage` checkpoint. Fresh migration/seed/replay now validates **61 common tables**. Migrations 0001-0010 are unchanged. SQL remains authoritative; `pipeline-schema.ts` and enrichment mappings cover implemented entities.

Migration 0011 was applied with CRLF line endings. Its path has a specific `-text` Git attribute to preserve those exact bytes and its recorded checksum across checkouts. Do not normalize or edit the applied migration; future changes require a new migration.

- `lead_research_jobs`: tenant/execution/discovery links, trusted initiating actor, discovery/backfill kind, state, request/settings snapshot, idempotency key, planned flag, counts, stage progress, warnings, request accounting, zero provider cost and timestamps. Discovery-parent uniqueness prevents duplicate handoff roots.
- `lead_research_targets`: composite workspace/parent/location key, input fingerprint, optional enrichment-job/batch links, reuse flag and pending/linked/skipped-budget state. Recent workspace/location/fingerprint lookup supports durable work reuse. Evidence stays in existing contact, page, observation and research tables.

Both tables force RLS and use composite tenant foreign keys. Service queries also require workspace predicates and transaction-local RLS context. Membership and permission checks guard creation, reads and commands; coordination rechecks the initiating actor. Parent locks and child links recover after API restart without duplicate batches. Portable persistence/race tests pass; external non-superuser RLS and distributed lock/queue recovery remain unexecuted.

## Contact recovery additions

Migration `0012_contact_recovery.sql` adds four tenant tables, bringing common validation to **65 tables**. `recovery-schema.ts` aligns implemented Drizzle types. Every table forces tenant RLS and uses composite tenant foreign keys.

- `website_candidates`: proposed URL, originating evidence/source, input hash, identity signals/confidence, access review and proposed/approved/rejected/failed state.
- `lead_review_items`: eight issue kinds, dedupe key, proposal/related evidence, optimistic revision, decision note/actor and history timestamps. Repeated research preserves existing decisions.
- `lead_corrections`: website/category authoritative value, original value, revision, human/supported authority and source/decision provenance. A human null website intentionally prevents rediscovery from refilling a rejected URL.
- `provider_preparations`: disabled-only configuration, planning request/job/per-contact budgets and quoted prices. These records cannot authorize live calls.

Migration `0013_existing_lead_reviews.sql` is a data-only historical review backfill. It establishes each workspace's transaction-local RLS context, creates missing real website/category/email issues without rewriting existing decisions, and resets the context. It creates no contacts or provider usage. Both migrations are additive and must not be edited after application.

Six recovery confidence values are derived independently: business identity, owner association, manager association, purchasing authority, person-email association and email deliverability. They do not collapse into store fit or imply mailbox verification. Candidate/source caches and correction fingerprints participate in existing fenced jobs; source observations remain immutable.

## Live research additions

Additive `0016_included_credit_fee_budgets.sql` permits zero fee budgets, quotes and reservation estimates for included credits. Request/quota units remain positive, and all tenant FKs, RLS, approval, expiry, pacing and counter checks remain. No table/column types changed; common table count stays 69. Applied 0014/0015 bytes are unchanged.

Immutable additive migrations `0014_metered_research.sql` and `0015_state_source_snapshots.sql` add four forced-RLS tenant tables, bringing common validation to **69 tables**. Drizzle mappings are in `metered-schema.ts`. Existing public-provider zero-cost constraints remain; estimates and actual-billing uncertainty have a separate authoritative ledger. Earlier applied migrations are unchanged.

- `metered_provider_settings`: disabled-by-default per-workspace source enablement, optimistic revision, cumulative lookup/money limits, reviewed quote/credit units, pacing, checked quota/usage, private credential fingerprint, safe last error and trusted updater. No key is stored here.
- `metered_authorizations`: administrator, provider, selected-location or explicit workspace scope, quoted ceiling, request/money limits, expiry, revocation and approval note. Composite provider/workspace FK.
- `metered_requests`: each durable reservation links authorization, job and location with composite tenant FKs; normalized cache/request keys, submitted/read-attempt provenance, safe query/result/external batch checkpoint, estimated ceiling, optional actual receipt cost, quota reservation, state and timestamps. In-flight/uncertain outcomes are not silently retried.
- `public_record_snapshots`: original official URL, publication date, retrieval/cache times, SHA-256, source count, raw rows and source metadata. Normalized bounded datasets continue in the existing research dataset tables; identical source pages/files are idempotent.

Pending Openmart polling uses the existing enrichment job `checkpoint.retryAfter` and queued state, with existing leases/outboxes and stage fences. Role detail remains source-backed claim evidence, while compatible contact role categories and independent confidence values remain. Contact timestamps and person/email verification stay separate. CSV retains `costCents` as public fees and adds its scope, metered reservations and billing state.
