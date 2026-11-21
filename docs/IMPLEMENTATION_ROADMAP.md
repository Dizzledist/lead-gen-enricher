# Implementation roadmap

Current status: Phase 1 is preserved and Phase 2 public discovery is implemented. Overture's bounded Charlotte live sample collected 27 real locations; OSM's public endpoint returned HTTP 502; SmokeShops.com remains blocked. No nationwide crawl was initiated. See PHASE_STATUS.md and LIVE_VALIDATION.md for verification boundaries.

## Phase 1 — Foundation and mock discovery

Multi-workspace platform, traditional SaaS interface, deterministic agent/tool harness, durable checkpointed jobs, SQL schema/migrations, mock discovery, conservative deduplication, score explanations, job/result pages, CSV export, and automated tests. Cheddr/HITT exist as isolated workspaces without operational modules. See PHASE_STATUS.md for verification and remaining limits.

## Phase 1 hardening — Before a hosted production release

Run the PostgreSQL/PostGIS/Redis infrastructure suite in CI, validate backup/restore, add deployment health/readiness checks and telemetry, separate migration/runtime roles, adopt multiuser identity/session management, add distributed rate limits, server-side pagination and lifecycle/retention policies. Exercise queue outage/stall recovery and concurrency against real infrastructure. Expand typed Drizzle mappings as more tables become operational.

## Phase 2 — Permitted business discovery

1. Inspect SmokeShops.com terms, robots directives, listing access, and public fields; document permission decisions. Do not bypass controls. Remain disabled if access is not permitted.
2. Build Overture Places geographically bounded extraction against a pinned release with license metadata and DuckDB resource controls.
3. Build an attributed OSM adapter using appropriate regional data or permitted rate-limited APIs.
4. Add source rate limits, crawl-safe URL resolution/egress validation, fetch/content limits, robots handling, cursor checkpoints, source failure isolation, and accurate county/ZIP/radius geography.
5. Retain source observations, evidence, duplicate ambiguity and distinct locations. Validate nationwide operation with multiple test regions; keep mock mode separate.

## Phase 3 — Contact research and verification

Business-site public-page research first, then configured search and business identity adapters. Add role/evidence evaluation without treating registered agents as purchasing contacts. Optional commercial waterfall requires explicit activation, per-provider price quotes, budget reservation, field-level resolution/confidence thresholds, and stop conditions. Never synthesize confirmed emails. Add verification adapters, research-exhausted semantics, review queues, and separate store/person channels.

## Phase 4 — Approved outreach simulation

Build configurable five-touch timing (day 0 email; day 3 live rep call/eligible text; day 8 postcard; post-mail follow-up email; final live call 4–5 business days later). Simulate scheduling, suppression, existing customers, duplicate enrollments, jurisdiction/product eligibility, provider policies, consent where required, time zones/business hours, address validation, budget limits, and approval evidence. Approval must bind an exact action and expire.

## Phase 5 — Authorized live operations

Enable only explicitly approved channels and product/jurisdiction/provider combinations after real eligibility reviews. SMS and AI voice remain disabled unless their specific use is legally and contractually authorized. Add delivery webhooks, replies/opt-outs, spend tracking, CRM synchronization, sales outcomes, and human escalation.

## Later business modules

Reusable projects/tasks, visual workflow authoring, scheduling, knowledge retrieval, SEO research/reporting, content/social/video, commerce and revenue analytics, Cheddr/HITT department tools, and additional workspaces. Avoid separate codebases or independent AI systems.

## Phase 3 status

Implemented public website research, contact evidence/verification, persistent enrichment jobs and Dizzle review UI. Optional paid/search/registry transports remain disabled interfaces. Next: provision real infrastructure tests, harden large-scale execution and review cross-domain/JavaScript cases before approving a single optional provider. No outreach phase is implied.
