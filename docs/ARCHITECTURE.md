> Current behavior includes the Phase 4 research coverage section below; earlier phase sections describe their original implementation boundary.

# Architecture

BusinessOS is a TypeScript modular monolith with a Next.js frontend and a durable workflow service. Infrastructure mode adds a separate queue worker. Business workspaces, permissions, agent definitions, and module configuration are database records; adding a workspace does not create a new application.

```mermaid
flowchart LR
  User[Forms / tables / controls] --> Web[Next.js App Router]
  Web -->|Signed session + internal credential| API[Workspace API]
  API -->|Membership / role / scope checks| DB[(PostgreSQL)]
  API --> Outbox[Transactional outbox]
  Outbox --> Redis[(Redis / BullMQ)]
  Redis --> Worker[Workflow worker]
  Worker --> Harness[Agent harness]
  Harness --> Tools[Validated permission-checked tools]
  Tools --> Adapters[Mock / Overture / OSM discovery adapters]
  Worker -->|Checkpoints / leases / audit / provenance| DB
  Harness -. future .-> Models[OpenAI / Anthropic adapter contracts]
```

The global master orchestrator delegates workflow definitions to business agents; business agents coordinate department tasks. It is a registry/configuration hierarchy in Phase 1, not autonomous model-to-model conversation. A deterministic `lead-discovery-v1` runner assigns work to Dizzle discovery and calls the approved mock tool. The enrichment agent is configured but has no live tools. No LLM is required for this predictable workflow.

The runner resolves the workspace’s assigned agent instance and database grants at execution time. A new business can reuse the discovery definition and workflow key by adding workspace, membership, workflow, agent-instance, and tool-grant records. An integration test executes exactly that configuration-only expansion without a business-specific code path.

## Responsibilities and boundaries

- **Web:** traditional controls, workspace navigation, state display, search validation, source/evidence inspection, and same-origin CSV delivery. Never receives service secrets or model credentials.
- **API:** authenticates a trusted session actor, checks membership/role permissions, validates input, creates jobs and outbox entries transactionally, enforces state transitions, scopes every query, and records audit events.
- **Workflow runner:** claims a job using an expiring token, advances six atomic steps, stores checkpoints and output, and rejects work from stale tokens after pause/cancel/recovery. The runner uses the same DB grants and tool registry as the harness.
- **Provider layer:** source-specific contracts. Phase 1 never makes an external discovery/enrichment/model call.
- **Data layer:** PostgreSQL constraints, composite workspace foreign keys, forced RLS, checksum-validated migrations, Drizzle operational types, and explicit SQL for transaction/lease operations.

## Persistence and recovery

Creation commits the workflow execution, task, discovery job, audit event, and outbox notification in one transaction. Idempotency keys are workspace-scoped and serialized with an advisory lock; reuse with another configuration returns a conflict. An outbox dispatcher publishes using the outbox ID as BullMQ job ID, then marks delivery. If delivery is uncertain, replay is safe. A reconciliation pass restores missing queue notifications. BullMQ retries transport failures; the domain runner caps its own attempts at three and records failures. Explicit retry resets the attempt count while preserving committed progress.

Each step commits data changes, its audit event, and checkpoint together under a row lock and lease-token check. Pause/cancel clears the token; a previously running worker cannot commit further steps. Resume requeues from the stored checkpoint. Lease expiration permits a fresh worker to recover. Adapter calls use a 15-second AbortSignal timeout; the current mock honors cancellation. Future providers must honor the same contract and support bounded page-level checkpoints. Long-running live steps will require lease heartbeats before enabling them.

Portable mode runs file-backed PGlite and a database-polling runner in the **same API process** because PGlite’s data directory must have one owner. It retains actual PostgreSQL constraints and transactions while avoiding required external services. It omits PostGIS, Redis, and multi-instance execution. Browser closure has no effect. This is an explicit development convenience, not a silent production fallback.

## Isolation and authentication

Next.js uses an HttpOnly, SameSite=Strict signed session (8-hour expiry) when local demo is off. A same-origin check protects writes. The loopback API requires an internal bearer credential and trusted actor header; arbitrary browser actor headers are never forwarded. Local demo impersonates a seeded administrator only in development. The bootstrap token login is a single-administrator foundation; production identity management is incomplete.

Each service query first checks workspace membership and a role permission, then opens a transaction with `set_config('app.workspace_id', ..., true)` and explicit workspace predicates. Forced RLS supplies defense in depth for non-superuser roles. Global configuration catalogs contain no private lead data. Tenant relationships use composite foreign keys to prevent cross-workspace links. Superuser connections bypass RLS and are for local/migration administration only.

## Scale path

Scale stateless Next/API replicas and BullMQ workers against PostgreSQL/Redis once production identity and operational hardening are completed. Add cursor-based API pagination, worker heartbeats, per-provider rate limiting, budget reservation, centralized telemetry, and source-safe egress for real data. Scheduled jobs and event schemas exist, but a scheduling UI/dispatcher and arbitrary workflow builder are not yet implemented.

References: [PGlite persistence](https://pglite.dev/docs/filesystems), [BullMQ idempotence](https://docs.bullmq.io/patterns/idempotent-jobs), [BullMQ production requirements](https://docs.bullmq.io/guide/going-to-production), [BullMQ shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown).

## Phase 2 discovery execution

The Phase 1 runner and mock path are preserved. Real searches use `PagedDiscoveryAdapter.discoverPage` behind the same agent/workspace/workflow permission intersection. Census TIGERweb resolves an actual polygon and GEOID/FIPS identity; no postal address or business state is inferred from the search selector. ISO subdivision codes such as US-NC are normalized from published source values. Radius searches use a Census place internal point; ZIP searches use Census ZCTAs, which are not USPS delivery boundaries.

Geographies are cached for seven days and snapshotted per job. Longitude-contiguous components, including antimeridian polygons, are split into unique quarter-degree partitions. Points are filtered by the selected polygon/radius and half-open partition bounds. Nationwide configuration expands into the fifty state boundaries; no nationwide live extraction was initiated. The plan caps at 50,000 partitions and each job is bounded by request/record limits. A limit produces explicit partial coverage, not a claim that the selected area was exhaustively searched.

Each source/partition has a durable state, cursor, operation count, and error. A page's ingestion, provenance, counters, audit event, and cursor commit under the job's lease-token fence. Job heartbeats keep long network steps alive; pause/cancel invalidates the token and aborts active requests. Global provider leases enforce one active operation per source, renew during execution, and apply pacing before another operation. HTTP retries use exponential backoff and absolute deadlines. A failed source does not discard another source's results. Partial jobs expose their errors and can retry failed cursors.

Overture resolves the latest dated STAC release once per source run and pins it. The adapter selects intersecting STAC asset bounds, queries GeoParquet using the v2 taxonomy and native geometry-to-WKB conversion, and uses an ID cursor rather than OFFSET. Native DuckDB is isolated in a scrubbed child process with bounded memory, threads, spill, output, and wall time. Only validated public Overture assets are allowed. Its official signed HTTP extension is downloaded over HTTPS and signature-checked by DuckDB; unsigned extensions are not enabled.

OSM queries bounded Overpass partitions and preserves node/way/relation identity and actual contact/address tags. The public instance is restricted to local evaluation and cannot serve production, state, or nationwide jobs. A dedicated approved public endpoint is needed for larger operational use; private-network destinations remain prohibited. SmokeShops.com remains blocked following the access audit, so no Playwright/Crawlee collector runs against it.

Real imports retain immutable original/normalized observations, source URLs, release/asset metadata, and license evidence. Exact source IDs and strong independent location signals merge into one canonical location. Shared phone/domain signals alone never merge chain branches. Ambiguous candidates enter an authenticated review queue. Human merges retain source observations and the old canonical row as an alias, while recording the decision and audit trail. Fixture/real origins cannot be merged.

The UI defaults to Overture and adds source controls, source/origin filters, source-level statistics, and duplicate review. The legacy `sources_checked` location column represents contributing sources; attempted provider coverage is recorded on the discovery source run. Operational sales/conversion data and verified owners are not fabricated.

## Phase 3 contact research

The existing API authenticates the actor and applies workspace membership/permission checks before creating a research batch. `EnrichmentService` resolves canonical location IDs inside a transaction-local RLS scope. The same workflow/execution/task/agent-run model coordinates batches; the portable polling loop and existing BullMQ queue accept enrichment work. A separate transactional enrichment outbox preserves notification recovery without changing discovery job foreign keys.

`runEnrichmentBatch` claims per-lead jobs with a renewable token and a global location lease. Every checkpoint/contact write rechecks the batch state, job token, lease expiry and location lease. A page is committed before downstream claim ingestion; an interrupted job can reuse its successful page checkpoint. Same-location jobs serialize; evidence/contact uniqueness and transactional writes prevent duplicate records. Host leases pace requests across workers. The distributed path is implemented but unverified against real PostgreSQL/Redis here.

The Enrichment Orchestrator and website/verification/evidence specialists use the existing agent registry and `executeTool` grant intersection under `contact-enrichment-v1`. Search and identity specialists have no live tools. Explicit named-role parsing supports owner research; there is no hidden model call. Network data is untrusted content, never instructions. The deterministic database layer accepts validated claims only.

Crawlee BasicCrawler provides bounded execution around a custom HTTPS transport; it never owns an unrestricted browser/network session. Cheerio handles HTML and PDF.js handles bounded public PDFs. Each redirect and DNS resolution is validated and pinned. Robots apply to BusinessOSResearch, ChatGPT-User and GPTBot; linked terms are checked before contact claims are ingested. A terms restriction stops further research. There are no cookies, credentials, form submissions, CAPTCHA solvers, proxy rotations or search-engine scraping. JavaScript-only pages remain incomplete.

Research stages are existing evidence - selected website stage - selected syntax/DNS stage. Optional search/identity/commercial capabilities remain disabled interfaces. Field completion is independent: a generic inbox cannot satisfy owner/buyer research. Separate business identity, person-to-business, contact-to-person and email deliverability values are stored and displayed. Human review is authenticated, note-required and audited; source observations are preserved.

## Phase 4 research coverage

This section supersedes Phase 3's deferred search, imports and rendering statements above. `CoverageService` owns workspace source settings, reviewed imports, identity association decisions and reports. Every business query requires service-boundary membership/permission checks, a transaction-local workspace RLS context and explicit workspace predicates. The authenticated import endpoint has a 512 KB body allowance; other API routes retain the existing 32 KB limit. Browser actors and workspace claims are never authoritative.

`runEnrichmentBatch` snapshots the saved ordered settings and uses the existing fenced per-location worker. `processResearchStages` executes enabled search/identity/licensing/directory/profile stages around the website stage; verification is always last. Each source records its input fingerprint, state, request count, result/error and checkpoint. Unconfigured sources are visible without fabricated results. A failed website tool can leave a diagnostic and continue independent sources; authorization, invalid tool data, cancellation and lost-fence errors retain their stop behavior. Successful source inputs and durable page checkpoints avoid duplicate work on retry. Transient website failures cool down for one hour; successful, restricted, limited and permanent failures cache seven days. Explicit retry does not reopen permanent restrictions. Raising a coverage limit requires a new job.

Search/identity/directory specialists have validated, grant-checked tools in the existing harness. No master/orchestrator bypass exists. Search planning uses missing fields, exact identity/location and role queries; fixtures exercise cached search hits and supporting-page corroboration. Public hits are treated as untrusted observations. Snippets cannot create identities. Production SerpApi calls are hard denied before execution; changing credentials or flags cannot unlock spending. Commercial adapters remain disabled/EXAMPLE-only.

Public-data imports preserve raw record, source/observation/license and reviewed-access attestation. Legal entities remain separate from physical locations; conservative matching uses legal/DBA aliases plus independent location evidence. Address conflicts and weak matches enter review. Registered-agent and officer roles remain distinct from owner and buyer. Rejecting a candidate preserves evidence and invalidates the relevant input cache for future research.

Sparse permitted HTML can use an isolated Playwright Chromium context. Browser environment variables are scrubbed; service workers, WebSockets, workers, popups, downloads, non-GET requests and nonessential resources are denied. Every document/script/XHR/fetch route is fulfilled only from the DNS-pinned HTTPS transport after same-host/robots/redirect checks; no unrestricted `continue` or browser `fetch` path exists. Redirects resolve in that transport and never pass as a fulfilled 3xx. Limits are 12 subrequests, 12 seconds and 2 MB rendered HTML, within existing per-business/job/provider reservations. Challenges/authentication/paywalls/age gates stop collection. Forms are never submitted; a passive reCAPTCHA privacy notice alone is not a challenge. The live pilot recovered pages through ordinary HTML parsing, not successful rendering.

The resolver independently evaluates business identity, person-to-business, person-to-role, email-to-business, email-to-person and deliverability. Cross-domain email claims remain unconfirmed absent supporting association. Finding a business inbox does not end owner/buyer research. Eight field states distinguish completion, partial work, available sources, missing configuration, access blocks, budget exhaustion, genuine exhaustion and human review. Every unresolved field includes source categories and the next permissible action. Applicable unconfigured sources prevent exhaustion.

First-source contributions deduplicate an email across workspace sources. Person attribution includes location identity because equal names do not prove one person across stores. Metrics exclude rejected/invalid/unconfirmed email associations from usable source contributions while retaining candidate evidence. Reports expose bounded 200/500-row windows. The 500-row scoped dataset scan is a local implementation limit, not a national indexing design. Existing real PostgreSQL/Redis paths are still unverified; see LIVE_VALIDATION.md.

## CBD discovery correction

Overture CBD discovery now includes explicit whole-word CBD/cannabidiol/hemp business names in the bounded native SQL query and the normalization stage. Other category queries retain their existing taxonomy filtering. Broad cannabis/tobacco categories alone do not establish CBD retail. Name-based matches are candidates requiring category review, with original taxonomy/raw records and matching reason retained in source observations. OSM retains its existing name matching and now records whether the match came from source tags or a business name. Snapshot/results/export return the latest scoped category evidence; canonical existing location categories and distinct branches remain intact. No schema migration is needed.

The UI distinguishes workflow completion from coverage: partial completed jobs have an amber status and source failures remain visible on the results page. Zero matches are described as the selected sources/filter/scope outcome, not proof of absence. City scope explicitly means city limits; the radius setting only applies to radius scope.

Browser QA now uses a fresh per-run portable data directory and waits for the authenticated snapshot endpoint, so Windows teardown locks and partially initialized APIs cannot contaminate the next run. Source-order interactions also tolerate previously saved ordering.

## Unified discovery and enrichment

`pipeline/store.ts` creates a parent workflow, execution and task inside the original discovery transaction for `workflowMode=discovery_enrichment`. The UI defaults to this mode; the compatibility `DEFAULT_SEARCH` fixture explicitly retains discovery-only behavior. `pipeline/service.ts` is a deterministic database coordinator around the existing provider workers. A 500 ms API timer reconciles up to ten active parents per workspace per tick independently of long-running portable provider work. Existing discovery/enrichment workers retain their outboxes, grants, renewable leases, checkpoints, cancellation fences and persistent evidence.

Parent states are created, discovering, deduplicating, enriching, verifying, scoring, paused, awaiting_review, research_completed, partially_completed, failed and cancelled. Source partition completion and per-location stage checkpoints drive counts. Short stages may pass between UI polls. A terminal parent never means every requested identity or email was found; field-level coverage and warnings remain authoritative. Category-review evidence also places results in awaiting-review status.

Creation snapshots saved source settings and thresholds. Available providers must be enabled, nonpaid and configured for the selected real/EXAMPLE origin; dataset matching additionally checks state. Website and syntax/DNS tools need no purchased credentials. Unconfigured sources remain gaps, never mocks substituted as real research. Goals select business email, owner, manager, buyer and person-associated email independently. Optional phone checks establish numbering-plan validity only. Customer/origin exclusion applies before child creation.

A workspace advisory transaction lock and parent row lock serialize planning, handoff and commands. Target rows link each canonical location to durable child work; batch creation, tasks, outbox and target links commit atomically. The coordinator rechecks the initiating member's permission before handoff. Batch locks precede child updates, matching worker lock order. Revoked permission fails the parent and fences its unshared child work. Pause/cancel preserve work still required by another active parent; resume queues only applicable paused items. Provider writes still require the worker's current token and location lease.

Targets reuse matching workspace/location/identity/options/settings/dataset fingerprints for seven days, including in-flight work. Failed/cancelled children are excluded from automatic reuse. Reused requests are not charged again to the new parent. Sequential bounded batches share one parent request cap, further limited by workspace settings. Remaining targets become explicit budget skips when fewer than two operations remain. Explicit retry uses existing failed/partial child jobs and page/source caches; it cannot override access restrictions. Provider/model fees remain constrained to zero.

Backfill uses the same coordinator and child workers. All/selected/missing-email/missing-owner/missing-buyer/verification scopes support optional discovery-search restriction. Real leads and customer exclusion are defaults; EXAMPLE research requires the explicit separate simulation selection. Manual contact decisions and existing deliverable results survive ingestion/verification. The dashboard counts canonical real records only; email candidates, supported business emails, named roles and deliverable person-associated emails remain separate measures.

Limits: 10,001-row ordered selection scan, at most 10,000 selected targets, 100 locations per batch, 2-15 website pages, at most 2,000 configured research operations and the saved workspace cap. `selection_limited` describes the scanned window, not a national total. Workflow lists return at most 200 rows and detail returns 500 targets; existing field reports retain 200/500-row limits. Parent reconciliation uses database polling; external PostgreSQL/Redis execution remains unverified. No paid search, autonomous model planning or outreach is enabled.

## Contact recovery extension

`RecoveryService` applies trusted membership/permission checks, scoped transactions and explicit tenant predicates to review, correction, provider preparation and public imports. `website-resolution.ts` runs inside the existing fenced enrichment worker and uses only `research.website` and `research.evaluate` (plus the existing grant-checked fixture search path). It checks original source URLs, matched reviewed datasets, proposals, DNS aliases and actual main-document domain moves. No master/tool bypass or unrestricted network capability is added.

Website association requires business-name evidence plus city and exact street address or published phone; domain/name similarity alone never authorizes a replacement. Ambiguous pages/claims remain review evidence. A human correction outranks automatic work; correction writes lock location before correction, compare the current value and preserve the original. Approval fences obsolete in-flight location work, invalidates input reuse through candidate/correction fingerprints and atomically queues existing research. New website proposals also queue validation automatically. Rejecting a saved website clears it under a durable human correction, so discovery cannot refill the rejected value. Original observations remain unchanged.

General review decisions use revisions and notes. Queue resolution does not establish ownership, email deliverability or consent. Contact edits retain the existing evidence drawer and scoped service. Duplicate approval routes to the existing evidence-preserving merge controls; locations with researched contacts still require reconciliation. Historical migration 0013 surfaces existing real website/category/email issues without provider calls. Retry Missing Fields calculates remaining goals, bypasses completed parent-work reuse, shares one total request cap and retains permitted source/page caches and restrictions.

Rendering distinguishes main-document moves from widget/iframe/assets. Public external widgets are aborted without collection; unsafe/private destinations remain fatal. Candidate resolution excludes asset URLs, and each permitted new root has independent robots/terms/HTTPS checks. OSM full pages split into four persisted children up to depth three; source/request/record limits and errors always leave partial coverage. Public Overpass remains a bounded evaluation source.

The Colorado adapter is a fixed-host, reviewed-license SODA importer, not a registry crawler. Metadata license changes stop ingestion. It preserves publisher dates, expired published terms, license IDs and legal/DBA/address records without inferring owners or current eligibility. All other state entries remain explicitly unconfigured for this API. Prepared provider budgets are isolated disabled planning records; they cannot alter live source settings or spending gates. See CONTACT_RECOVERY.md for limits and real measurements.

## Live research and state coverage

The approved five-location pilot is documented in SERPAPI_PILOT.md. Included/free credits may have $0 incremental fee estimates and budgets (0016); positive credit/request limits and all authorization gates remain. At a query/page cap, completed evidence is persisted and fresh scoped query caches can still be processed. Search-index candidates require official-site review before canonical replacement; publisher-domain email on another site's listing cannot become a supported store inbox. Directory identity proof remains separate from website ownership. Provider website contributions count currently applied corrections that differ from the original URL; reverted historical approvals do not count as recoveries.

Pinned provider HTTPS connections explicitly select the resolved address family, preserving Node's scalar DNS callback contract without weakening public-address checks or TLS validation. A native local-socket regression covers this boundary; browser fixtures clear commercial credentials independently of local `.env`.

This section supersedes historical hard-denied search/Openmart statements. `MeteredService` sits inside existing enrichment tools/workers and enforces server credentials, deliberate enablement, fresh checked quota, reviewed quote/credit ceilings and an expiring selected-location/workspace approval. Transactional provider locks and the forced-RLS reservation ledger prevent duplicate/budget races. Current membership, job fences and approval state are checked again before dispatch. Unknown outcomes retain holds; new code never retries an uncertain charge. Keys alone cannot execute. Other commercial transports remain disabled.

Search and website recovery share normalized query/cache accounting. Supporting result pages require the website specialist's grant as well as the search grant; snippets never establish facts. Per-result access failures are retained while other permitted results continue. Restricted directory/social automation stays blocked. Explicit current named roles use independent association/role thresholds. Source stages completed within a job remain checkpointed even when found fields change; new missing-field jobs can plan remaining queries without recharging equivalent cache hits.

Openmart HTTP tasks save the external batch ID before polling. Pending tasks mark the existing source run pending and requeue the same enrichment job with a durable fifteen-second retry checkpoint. The current worker/lease/outbox path resumes after restart, under request budgets and fresh approval checks, without another submission. Pause/cancel fences remain authoritative. Vendor-reported verification or role association alone remains unconfirmed evidence.

`StateSourceService` normalizes official Nevada downloads and authorized NC files through the existing `CoverageService` importer/matcher. Fixed-host source access, bounded PDF parsing, daily raw snapshots, checksums and pinned/filter-aware cursors preserve original records. Source location IDs do not collapse distinct addresses; NC jurisdiction does not supply physical state. All metadata/history reads use scoped transactions and explicit workspace predicates. Public-source fees remain separate from metered estimates and billing uncertainty. See LIVE_RESEARCH.md for exact live/configuration status and limitations.
