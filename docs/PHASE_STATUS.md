# Phase status — Phase 2

Phase 2 adds real source-backed discovery to the preserved Phase 1 foundation. This remains a local application foundation, not a complete production-ready BusinessOS deployment.

## Implemented

- npm-workspaces TypeScript monorepo, feature branch, dependency lockfile, env template, local launcher, and PostgreSQL/PostGIS + Redis Docker Compose configuration.
- Next.js App Router, light responsive dashboard, collapsible/mobile navigation, business selector, three seeded workspaces, Dizzle overview and structured Lead Engine form.
- All 50 state choices, multi-state/city/county/ZIP/radius scope validation, retail categories/custom category, research preferences, preview/start, browser-local saved configuration.
- Persistent discovery jobs, workflow/task/run records, progress, retries, fenced pause/resume/cancel, failure reporting, audit events, and crash-lease recovery.
- Workspace-scoped lead results, per-job result associations, TanStack sorting/filtering/pagination, lead evidence drawer, formula-safe CSV export.
- Conservative exact duplicate merging, ambiguous shared-address review records, independent scores with explanations, raw fixture provenance, source catalog.
- Agent hierarchy registry, tool contracts/input-output validation, registry/workspace/workflow permission intersection, database tool grants, mock model adapter, configurable model interfaces.
- Service membership/role checks, explicit tenant predicates, composite tenant FKs, forced RLS, signed bootstrap-admin sessions and same-origin write checks outside local demo.
- Agent/activity/jobs/analytics/integration/approval/settings pages; unimplemented modules clearly labeled.
- SQL migration ledger/checksums, idempotent seed, operational Drizzle types, automated unit/database/E2E tests.
- Paged Overture Places and OSM adapters; STAC release pinning, current v2 taxonomy, bounded native DuckDB extraction, and published-field normalization.
- Census polygon/radius/ZCTA resolution, all fifty state/FIPS mappings, antimeridian normalization, durable unique geographic partitions, cached boundaries and source cursors.
- Real/mock/imported/manual origin labels, contributing-source filters, source evidence, raw/normalized observation history, source-run statistics and partial-coverage warnings.
- Conservative cross-source matching, separate chain locations, human duplicate review/merge decisions, and evidence-preserving canonical aliases.
- Administrator source enablement/limits/status controls, safe HTTPS destinations, public-DNS validation/pinning, request pacing/retries/deadlines, renewing provider/job leases, and isolated DuckDB execution.
- Portable database ownership lock and startup port checks. Tests use a separate Next.js build directory so an already running user app is preserved.

## Current source and live-validation status

- **Overture: working and live validated.** The bounded Charlotte 3-mile sample collected 27 real businesses from release 2026-11-18.0, stopped at four queries, and correctly marked partial coverage. Repeating it matched all 27 and inserted zero new locations.
- **OSM: implemented and fixture tested; live endpoint unavailable.** The bounded public Overpass run returned HTTP 502 and collected zero records. Production/state/nationwide jobs require a dedicated approved endpoint.
- **SmokeShops.com: blocked.** Canonical robots excludes ChatGPT-User/GPTBot; reuse terms, navigation and profile fields remain unverified. No Playwright/Crawlee collector or paid contact database is activated.
- **Geography: live validated in two states.** Charlotte, NC and San Diego, CA Census boundaries were resolved. All fifty state identifiers and geographic partition behavior are unit tested. No nationwide source crawl occurred.

See LIVE_VALIDATION.md and SOURCE_ACCESS_AUDIT.md for exact results and public-field completeness.

## Simulated

- Explicit mock mode still yields ten synthetic source records and eight distinct example locations. Names contain EXAMPLE, domains are `.example`, coordinates are not real coverage, contacts are unverified. Real discovery uses separate adapters and origin flags.
- Owner/manager research, website research, email verification, phone classification, existing-customer research, and outreach preparation do not call external systems. Research options are saved preferences for future adapters.
- Contact confidence reflects source completeness only; no person is asserted to be an owner or buyer. Research status is `simulated`, never falsely `verified` or `research_exhausted`.
- Model providers are not contacted. Token usage and spend remain zero.

## Infrastructure paths requiring external verification

- PostgreSQL/PostGIS migrations, Redis/BullMQ dispatcher/worker, and Docker Compose configuration are implemented. The original machine has no Docker, PostgreSQL, or Redis; the full infrastructure suite must run on a provisioned machine/CI.
- Portable mode uses real embedded PostgreSQL semantics with file persistence, but excludes PostGIS and Redis. It is single-process and not a production queue substitute.

## Planned / incomplete

- Authorized SmokeShops.com headless collection, production OSM endpoint provisioning, larger-scale extract operations, search/identity/enrichment/verification providers, and a measured nationwide operational validation.
- Multiuser OIDC, invitations, role administration, distributed login throttling, internet deployment hardening, backup/restore monitoring, generalized pagination APIs, complete Drizzle mapping of planned entities.
- Autonomous orchestrator planning, general delegation execution, retrieval, actual AI usage/cost accounting, source research budgets, scheduling/event automation UI, visual workflow builders, escalation/performance metrics.
- Full person/contact operations, customer import/exclusion, confidence-driven research waterfall, and real Research Exhausted semantics. Current fuzzy/proximity signals assist conservative location matching and human review only.
- Approval decisions and authorization-bound execution, campaign enrollment/scheduling, CRM, SEO, projects beyond discovery tasks, and Cheddr/HITT operational modules.
- Every live communications channel. Runtime flags cannot enable outreach.
- Source request/record caps intentionally produce partial coverage; expanding a cap requires a new search. Retry reopens failed pages and preserves successful cursors. Large nationwide operation and true transport byte/request telemetry remain unvalidated.
- The preserved UI/API loads bounded windows (up to 500 locations, 200 jobs, and 100 audit events); exports include the full bounded job. General server-side cursor pagination and all-time aggregate dashboards remain future hardening work.

## Verification

Final consolidated verification: **50 tests passed, 1 external infrastructure test skipped**. Type checking, lint, formatting, and the production Next.js build passed. Phase 1 tests are preserved. Phase 2 covers normalization/geography/SSRF, native v2 DuckDB SQL, multi-source ingestion, partial-source failures, cursor retry, real-path pause/resume, ownership isolation, and human merge/evidence preservation.

Browser tests: **5 passed**, including the preserved four scenarios plus a public-source workflow and Sources settings flow with controlled fixtures. Fresh additive migrations + seed + replay: **passed**, 46 common tables. The optional real PostgreSQL/PostGIS + Redis/BullMQ test remains **skipped locally** because the services are not installed. No skipped infrastructure check is reported as passing.

Test categories include schema validation across geography scopes; conservative dedup and fixture labels; independent scores; CSV formula defenses; tool permission denial/cancellation/output validation; disabled model/outreach paths; waterfall stop conditions; migration/RLS behavior; idempotent creation; concurrency; checkpoints; pause/resume/cancel; expired leases; failure/retry; approval simulation; scope-safe export; and file persistence across restart.

Additional tests verify signed-session tampering/expiry, exact write-origin checks, production rejection of local demo identity, and a fourth business executing the shared workflow after adding only workspace/membership/workflow/agent/grant records. A GitHub Actions workflow is supplied to run all checks, including the infrastructure test, against real PostgreSQL/PostGIS and Redis; it has not been executed remotely in this session.
