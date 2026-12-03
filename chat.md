# BusinessOS / Dizzle Lead Engine: development history and next phases

Updated December 3, 2026. Application baseline: commit `12cd50e`.

This is a project handoff and change summary from this development conversation, not a verbatim chat transcript. It covers the implemented application, fixes, measured results, configuration gaps and proposed next work. Historical phase documents remain available for detail; later results supersede earlier statements that SerpApi was entirely disabled or untested.

## Current scope and status

The current product scope is **lead generation and lead enrichment for Dizzle Distribution**. Discovery, contact research, website recovery, evidence review and guarded search are implemented. The app runs locally; this does not establish hosted or distributed production readiness.

- **Implemented:** ordinary forms, filters, tables and buttons for discovery, enrichment, source settings, review and export. Chat is not required to operate it.
- **Live measured:** Overture discovery, bounded public-source research, Colorado/Nevada record imports and one approved five-lead SerpApi pilot. These establish the specific results below, not guaranteed coverage or contact recovery.
- **Implemented but not live validated:** Openmart's guarded authenticated/async integration. Credentials and an explicitly approved comparison are still needed.
- **Blocked or unverified:** several permitted data inputs, broader reliable contact coverage, mailbox deliverability, billing reconciliation and external PostgreSQL/PostGIS/Redis verification.
- **Deferred:** outreach, campaigns, live email/SMS/calls/AI voice/postcards, CRM/accounting/invoice integration changes, SEO/commerce work and Cheddr/HITT operations.

The latest recorded normal-workspace check retained **172 real leads and eight labeled examples**. These are local records, not a database shipped in the GitHub repository. A fresh clone does not include private runtime data or prior pilot artifacts.

## Changes made throughout development

### 1. BusinessOS foundation and mock Lead Engine

Commit: `b141206`.

- Created the TypeScript npm-workspaces monorepo: Next.js web app, Node API, optional BullMQ worker and shared core/database/agent/provider packages, with one committed dependency lockfile.
- Added the multi-workspace foundation, Dizzle/Cheddr/HITT configuration, application navigation and reusable module boundaries. Operational development remained focused on Dizzle.
- Added PostgreSQL schema/migrations, Drizzle mappings, workspace membership and permission checks, transaction-local tenant context, row-level security and composite tenant foreign keys.
- Built deterministic discovery jobs, workflow steps, persisted checkpoints/audit events/outboxes, leases, fencing, idempotency and pause/resume/cancel/retry controls. The master orchestrator uses the same validated tool grants as specialist agents.
- Preserved an explicitly synthetic discovery path: ten example source records resolve to eight example locations. EXAMPLE labels, `isExample`, reserved `.example` domains and evidence remain visible in the UI/export.
- Added separate store-fit/contact-confidence scoring, conservative location deduplication, filters, source evidence and CSV export.
- Added a single-owner portable PGlite development mode plus a separate PostgreSQL/PostGIS/Redis configuration path. Added bootstrap authentication, local-demo boundaries, CI configuration and automated tests; full multiuser hosted identity remains future work.

### 2. Real business discovery

Commit: `517ff12`.

- Added Overture Maps and OpenStreetMap/Overpass discovery adapters without replacing mock mode.
- Added Census/FIPS geography, bounded geographic partitions, state/city/ZIP/radius scopes, persisted plans and explicit partial coverage. Configured national scopes are not proof of a completed national search.
- Added Overture release discovery through STAC and bounded DuckDB GeoParquet queries. The query child process does not inherit application/database/model credentials.
- Added official signed DuckDB extension provisioning for the tested Windows environment, source pacing/leases, bounded retries, source cursors and restart-safe ingestion.
- Preserved raw/normalized source observations, provenance/license metadata, inserted/matched/review/error counts and ambiguous duplicate review. Shared names, domains or phones do not merge distinct physical stores.
- Added source settings and evidence-aware results/export. Kept SmokeShops.com disabled because reviewed access restrictions did not authorize collection.
- Added local port and portable-database ownership safeguards; database CLI tools must not open the same portable directory while the API owns it.

### 3. Contact research and enrichment

Commit: `3280a91`.

- Added persistent enrichment batches and per-location research jobs using the existing execution and authorization boundaries.
- Added bounded public website research with Crawlee orchestration, DNS-pinned HTTPS, Cheerio extraction and PDF.js text extraction.
- Extracted published emails, phones, contact forms, social links and explicit named roles with source pages/evidence. Guessed email patterns or search snippets do not establish contacts.
- Added email syntax/MX checks and phone normalization. MX does not prove mailbox deliverability; valid formatting does not establish phone line type.
- Added separate business/person/role/email-association/contact/deliverability confidence, review history, note-required corrections and rejection.
- Added cached pages, input fingerprints, host/location leases and durable checkpoints. Human decisions and access restrictions survive retries.

### 4. Research coverage, source orchestration and identity evidence

Commit: `df3180b`.

- Added saved workspace source order, goals, thresholds, request/retry/search limits and configuration indicators.
- Added persistent per-provider runs, website diagnostics, source performance and deduplicated first-source contact contributions.
- Added reviewed CSV/JSON imports for identity/licensing/directory evidence, preserving original source/license/access metadata and legal entities separately from physical stores.
- Added a reusable 50-state source catalog. Catalog entries describe capabilities/configuration gaps; they are not fifty live registry integrations.
- Added conservative business/person matching and role distinctions: registered agents, officers and historical founders are not automatically current owners or buyers.
- Added bounded Playwright rendering for permitted sparse pages through the existing pinned transport. Authentication, CAPTCHAs, explicit blocking, robots and terms restrictions remain stop conditions.
- Added field-level coverage reports for available work, missing configuration, blocks, budget limits, review needs and exhaustion. An unconfigured applicable source cannot be reported as exhausted.

### 5. Vegas CBD matching and source-failure visibility

Commit: `1084779`.

- Corrected CBD/hemp name matching in both source prefilters and normalization without labeling all cannabis listings as confirmed CBD retailers.
- Preserved category-match evidence and surfaced source errors, capped coverage and partial discovery in the UI/API.
- Kept a failing source from hiding another source's completed results. An HTTP 502 means the upstream request failed, not that the market has no businesses.
- Distinguished logical adapter/page operations from DuckDB's underlying HTTP range requests and from unmeasured infrastructure costs.

The original **Vegas CBD** task had zero Overture matches and four OSM HTTP 502 failures. The corrected task returned **17 candidates: 16 Overture and one OSM; 16 new locations and one existing match**. All needed category review, and one candidate was an ATM listing mentioning a CBD retailer. This was not a finding of seventeen verified CBD stores. OSM remained partial.

### 6. Unified discovery plus enrichment

Commit: `ff54c58`.

- Made **Discovery + Full Enrichment** the default Start Search workflow while retaining discovery-only mode.
- Added a durable parent coordinator that automatically hands canonical discoveries to existing enrichment workers. Closing the browser does not stop server-side work.
- Added stage counts, progress, source errors, total request budgets, skipped work, contact goals and review/completeness outcomes.
- Added **Enrich Existing Leads** for selected/all real leads, missing email/owner/buyer and verification scopes, optionally restricted to a discovery search. Examples and saved customers are excluded by default.
- Added recent-work reuse, bounded batches and cancellation/retry behavior that preserves shared work, source caches, manual reviews and reliable prior results.
- Added research-gap and contact-evidence drill-downs; workflow completion does not imply contact completeness.

### 7. Website/contact recovery and human review

Commit: `ccf20db`.

- Added website candidate resolution, independent name/location proof, original URL preservation and protected human corrections.
- Added website proposals/approvals that queue bounded validation and remaining research using existing jobs/outboxes. Uncertain matches require review; rejecting a saved website prevents discovery from silently restoring it.
- Added eight review issue types, note-required decisions, optimistic revisions and historical review backfill.
- Added **Retry Missing Fields** through one bounded parent with retained successful evidence and source/page caches.
- Improved explicit role extraction, corporate/location association checks and handling of publisher widgets versus actual website moves.
- Added OSM bounded retries and durable subdivision of dense partitions; limits/errors still produce partial coverage.
- Added a reviewed Colorado tobacco-license API importer with publisher-date and expired-term warnings. Historical licensing evidence does not verify current eligibility or ownership.
- Added preparation/contracts/fixtures for optional commercial sources. This preparation alone never enables live purchases or outreach.

### 8. Guarded live research and official state records

Commit: `4c80427`.

- Implemented SerpApi account/search and Openmart authenticated/async clients inside existing grant-checked enrichment tools.
- Added deliberate administrator enablement, checked quota, reviewed fee/credit ceilings, expiring/revocable scoped approvals and atomic provider/approval reservations.
- Added a durable usage ledger, query normalization/cache, pacing, cooldowns, cancellation/revocation checks and uncertain-outcome holds. A credential or environment flag alone cannot enable dispatch.
- Added durable Openmart batch IDs, polling/requeue checkpoints and restart recovery without blindly submitting another batch. This remains fixture-tested, not a completed live Openmart pilot.
- Added Nevada official retailer-PDF snapshot/cursor import and authorized North Carolina CSV/JSON mapping. Raw evidence, publication dates, original IDs and physical state remain explicit.
- Prepared a real fifty-record baseline, 25 Nevada and 25 Charlotte records. It was not a completed metered research pilot. A permitted NC input file is still required.
- Separated public-source fees, metered reservation estimates and unconfirmed vendor billing in UI/API/export. Actual invoice reconciliation remains unimplemented.

### 9. SerpApi connectivity repair

Commit: `cb9ae64`.

- Fixed a native Node connection failure by explicitly selecting the resolved DNS address family for pinned HTTPS requests, preserving TLS/public-address checks.
- Added a native local-socket regression alongside provider fixtures.
- Explicitly cleared commercial provider credentials in browser-test environments so local keys cannot make tests dispatch real requests.
- Validated the configured account through the account endpoint. An account connection check alone was not counted as contact research.

### 10. Approved SerpApi pilot and fixes from its evidence

Commit: `12cd50e`. Detailed evidence: [SerpApi pilot](docs/SERPAPI_PILOT.md).

- Allowed **$0 incremental fee budgets/estimates for included credits**, while retaining positive request/quota units, expiry, permissions, approval scope and atomic caps.
- Preserved completed query hits and page claims when a later operation reaches a shared limit; permitted scoped cached hits can still be processed without another search dispatch.
- Recorded limit reasons and honest partial field coverage instead of discarding earlier work.
- Required official-site review for search-index website candidates. A matching business directory page cannot automatically replace an official website.
- Kept publisher-domain inboxes on third-party pages unconfirmed with capped association confidence.
- Corrected provider website metrics to count currently applied changes from the original URL, excluding rolled-back historical approvals.
- Detected and reversed an incorrect directory substitution through the audited correction service; original URLs and evidence history were preserved.

## Measured results and what they do not prove

These are separate historical samples; **do not add them together as unique leads, contacts or recoveries**.

| Validation                              | Recorded outcome                                                                                                      | Limits                                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Phase 2 Charlotte discovery             | 27 real locations; repeating the sample inserted zero new locations                                                   | Bounded, partial source coverage; not a national completeness test                                                       |
| Corrected Vegas CBD discovery           | 17 candidates, 16 newly inserted and one existing match                                                               | All required category review; OSM failures remained                                                                      |
| Phase 4 isolated 27-record research     | Four website locations recovered; five new published email candidates, two business-linked and three unconfirmed      | No new supported owners/buyers/person-email matches; deliverability unknown                                              |
| Fifteen-record Vegas/Charlotte recovery | One website recovered; zero new emails or supported owners/buyers                                                     | Candidate was proposed interactively, then validated/applied by the app                                                  |
| Nevada public-record validation         | 3,457 raw rows preserved; 50 normalized records imported; three strict name/address matches in the prepared sample    | Licensing/identity evidence only; no new contact or current-license claim                                                |
| November 25 five-lead SerpApi pilot     | Ten successful searches; zero supported new emails/owners/buyers/person-email matches or net official-site recoveries | Two searches per lead; source failures/restrictions and limited useful evidence; owner/buyer queries were not exhaustive |

The SerpApi pilot used existing Free Plan credits with no provider purchase. The account snapshot moved from **249 to 239 remaining searches**, matching ten requests. The earlier manual search accounted for one pre-pilot used credit. These are November 25 observations, not a fresh quota check today. The false directory substitution was rolled back and contributes zero website recovery. The cached follow-up dispatched no additional SerpApi searches.

**The pilot approval is revoked and its cumulative ten-request ceiling is exhausted.** It authorizes no future or broader searches. No additional provider call is authorized by this roadmap.

The remaining enrichment constraint is permitted source coverage and evidence quality. The key/client work, but failing domains, HTTP errors, denied pages, unreviewed moves, unrelated hits and sparse permitted content can still leave every requested contact field unresolved. None proves a business is closed.

## Data, code and operational changes

| Area                              | Main locations                                                                                                                                                                                                                                  |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery/normalization/geography | [discovery engine](apps/server/src/discovery/engine.ts), [providers](packages/providers/src/), [core contracts](packages/core/src/)                                                                                                             |
| Unified parent execution          | [pipeline service](apps/server/src/pipeline/service.ts), [research workflow UI](apps/web/src/components/research-workflows.tsx)                                                                                                                 |
| Contact research and recovery     | [enrichment services](apps/server/src/enrichment/), [enrichment UI](apps/web/src/components/enrichment.tsx), [recovery UI](apps/web/src/components/contact-recovery.tsx)                                                                        |
| Guarded provider execution        | [metered service](apps/server/src/enrichment/metered-service.ts), [metered HTTP](packages/providers/src/metered-http.ts), [Openmart client](packages/providers/src/openmart.ts), [provider controls](apps/web/src/components/live-research.tsx) |
| State sources/imports             | [state-source service](apps/server/src/enrichment/state-source-service.ts), [state record adapters](packages/providers/src/state-records.ts), [public records](packages/providers/src/public-records.ts)                                        |
| Tenant schema and persistence     | [migrations](packages/db/migrations/), [database mappings](packages/db/src/), [agent/tool boundary](packages/agents/src/)                                                                                                                       |
| Verification and operation        | [tests](tests/), [scripts](scripts/), [README](README.md), [full file index](docs/FILE_INDEX.md)                                                                                                                                                |

Additive SQL migrations cover foundation/RLS/PostGIS (`0001`-`0003`), real discovery/provenance/geography (`0004`-`0006`), contact research/indexes (`0007`-`0008`), research coverage/contribution identity (`0009`-`0010`), unified parents (`0011`), recovery/review backfill (`0012`-`0013`), metered research/state snapshots (`0014`-`0015`) and included-credit fee checks (`0016`). Latest clean validation covered **69 tables**. Applied migrations must remain unchanged; future schema changes require new migrations and aligned mappings.

The app was started/stopped on request and restarted locally on December 3, with page and workspace API HTTP 200 checks. Local startup is not a GitHub deployment. The project history through `12cd50e` was pushed to [Dizzledist/lead-gen-enricher](https://github.com/Dizzledist/lead-gen-enricher), on `main` and the SerpApi feature branch. Configured secrets and ignored runtime data were checked before publication. The local generated `apps/web/next-env.d.ts` development change was preserved and excluded.

## Verification record

At the latest application baseline, the recorded release checks passed:

- `npm run check`: types, lint, **178 passing tests**, one skipped external infrastructure test and fresh migration/seed/replay validation across 69 tables.
- `npm run build`: production Next.js build.
- `npm run test:e2e`: **eleven passing browser scenarios**. The affected provider scenario passed again after the final recovery-counter fix.
- Formatting checks, read-only normal-app checks and desktop/390px mobile inspection; no page errors or document overflow in that UI check.
- Final pilot checks: ten requests, no active jobs/approvals, no supported new contacts/sites and unchanged baseline website/phone/email fields for the five locations.

These are recorded results for the application baseline, not a new test run caused by this documentation update. External PostgreSQL/PostGIS, constrained-role RLS, distributed workers, Redis/BullMQ outages and hosted production operation remain **unexecuted or unverified**. A skipped check is not a pass. Logs, screenshots, raw sources and pilot snapshots remain ignored local artifacts; committed reports preserve their summaries and limitations.

## Proposed next phases

The following phases are **planned, not implemented by this document**. They stay within lead generation/enrichment. Coding, fixtures and read-only review can proceed within scope; new metered pilots need new explicit budgets and persisted approvals. Do not reuse the completed ten-search authorization.

### Next phase 1: improve discovery precision and official-site recovery

- Prioritize exact address, published phone, known-domain and location evidence in queries. Use remaining-field goals so website recovery does not consume all research allowance before email/role strategies get a chance.
- Rank official websites separately from directories and distinguish current location pages, corporate pages, unrelated businesses, parked sites and stale source URLs. Retain review for uncertain associations and search-index website replacements.
- Improve useful diagnosis of DNS/HTTP failures, sparse pages, cross-domain moves and upstream 502s. Retain bounded retries, source-level partial results and access restrictions.
- Evaluate a dedicated approved Overpass endpoint if public-endpoint reliability is insufficient; do not assume it is provisioned or purchased.

**Acceptance:** controlled regressions preserve distinct locations and reject directory/false-site substitutions; each unresolved field has an actionable reason, and no unchanged query is charged twice merely because work is retried.

### Next phase 2: broaden permitted identity and contact evidence

- Obtain an actually permitted current NC input and review source applicability/freshness for Nevada, Colorado and any new states. Reuse existing adapters/importers rather than inventing a parallel crawler.
- Improve corporate-versus-store association and legal-entity/location matching. Preserve source dates, licenses, access terms and historical role limitations.
- Add scoped indexing/cursors beyond the current 500-record dataset matching window, with tests for address conflicts and separate chain locations.

**Acceptance:** actual imported records retain provenance and publication status; ambiguous matches enter review; registry officers/agents are never silently promoted into purchasing contacts. A state-catalog entry alone is not reported as working coverage.

### Next phase 3: improve contact quality and field-level usability

- Calibrate supported versus unconfirmed business inboxes and explicit current owner/manager/buyer roles using evidence fixtures and reviewed cases.
- Make next actions for missing email, missing owner/buyer, inaccessible sources and stale evidence clear in the existing forms/reports.
- Preserve human corrections/rejections and prevent confidence, source-attribution or recovery counts from inflating on cache replay, retry or rollback.
- If mailbox verification is later requested, select a separately authorized provider and implement its actual transport and safeguards first. Until then, syntax/MX remains distinct from deliverability.

**Acceptance:** source evidence supports each promoted field; store-fit, identity, role, email association and deliverability remain separate; no publisher inbox, guessed email or generic store contact becomes a verified buyer by inference.

### Next phase 4: run a newly approved measured comparison

- Define a fresh actual baseline and a representative bounded sample, including accessible sites and difficult cases. The prepared fifty-record sample is available context, not an already authorized run.
- Obtain explicit location/request/fee/credit limits, reviewed provider terms and a durable expiring approval before any new SerpApi or Openmart lookup. Openmart remains unconfigured until supplied and deliberately enabled.
- Measure new unique supported contacts, official-site corrections, false matches, remaining gaps, source restrictions and actual quota changes. Report unconfirmed candidates separately.
- Implement or obtain provider receipt reconciliation before calling reservation estimates confirmed billed costs. Preserve uncertain-outcome holds and cancellation/restart behavior.

**Acceptance:** publish a before/after report with actual yield and measured usage/cost limits, including a zero-gain result if that is what the evidence shows. Close the approval after the run; broaden only with a new decision.

### Next phase 5: prove infrastructure recovery and tenant isolation

- Provision an isolated PostgreSQL/PostGIS/Redis environment and a constrained non-superuser runtime role.
- Execute forced-RLS/composite-tenant checks, competing workers, location/host locks, fencing, pause/cancel races, outbox replay, restarts, Redis loss and queue retry tests.
- Validate migrations and backup/restore without touching the running portable database or rewriting applied migrations.

**Acceptance:** executed external test evidence supports recovery and isolation claims; remaining skipped or failed checks stay visible. Portable PGlite tests do not substitute for these results.

### Next phase 6: prepare reliable scale and hosted operation

- Improve report pagination/count accuracy, bounded target selection and dataset lookup performance. Load-test with clearly labeled synthetic data before wider live collection.
- Add useful source/network/cost telemetry and operator recovery guidance, with infrastructure costs separate from provider fees.
- Complete multiuser authentication/account administration, secure deployment configuration, backup/restore drills and retention controls before exposing a hosted app.

**Acceptance:** measured performance limits, tested recovery and production identity configuration are documented. No national crawl or public deployment follows automatically from completing local functionality.

### Later, only after a separate scope decision

Outreach and CRM/commerce/SEO modules stay deferred until lead generation/enrichment is satisfactory and the user requests them. No current phase enables messages, campaigns, calls, postcards, provider purchases or Cheddr/HITT operations.

## How to continue safely

1. Read [AGENTS.md](AGENTS.md), this handoff, [phase status](docs/PHASE_STATUS.md), [decisions](docs/DECISIONS.md), [architecture](docs/ARCHITECTURE.md), [source-access audit](docs/SOURCE_ACCESS_AUDIT.md) and the [latest pilot](docs/SERPAPI_PILOT.md).
2. Inspect the actual branch/worktree, preserve local edits and choose one next phase. Older documents retain historical blocked/disabled states; do not mistake them for the latest pilot result.
3. Extend the current services, tool grants, workers, source evidence and review UI. Do not bypass access restrictions or duplicate execution/accounting systems.
4. Run checks appropriate to the change. Application changes require `npm run check`, `npm run build` and relevant Playwright scenarios; report external prerequisites/skips honestly. Documentation-only changes need formatting, local link and diff checks.
5. Update measured status and decisions when behavior changes, commit on a feature branch and publish only the explicitly authorized work. Never commit `.env`, runtime databases or raw private pilot artifacts.

For local use, run `npm run dev` from the repository directory and open `http://127.0.0.1:3000`. On a fresh clone, follow [README setup](README.md) and copy `.env.example` only if no `.env` already exists; do not overwrite configured secrets. The API owns the portable database. Stop it before opening that same directory with database CLI tools.
