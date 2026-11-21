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

Migration files are checksummed and recorded in `schema_migrations`; changes to applied files fail validation. Each migration commits with its ledger entry. Infrastructure migration application uses an advisory lock. Run production migrations with a privileged migration identity; runtime services should use a constrained non-superuser identity. Drizzle typed definitions currently cover operational tables; SQL fully defines planned tables. Do not use schema push to replace these migrations.
