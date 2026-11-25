# Phase status - live research and state coverage

## Approved ten-search pilot - November 25, 2026

The user approved one five-lead Las Vegas pilot. **Ten actual SerpApi searches succeeded; quota decreased from 249 to 239.** The pilot used existing Free Plan credits, a $0 fee budget and no purchases. New supported emails/owners/buyers and official website recoveries were all **zero**. A directory substitution was found and rolled back through the correction service; it is not a recovery. The follow-up processed saved query results without more searches. The pilot approval is revoked; further metered work needs a new explicit cap.

Implemented zero-fee included-credit budgets (additive 0016), preservation of completed query/page evidence at limits, official-site review for search candidates and unconfirmed publisher-domain inboxes. Reverted website corrections no longer inflate provider recovery counts. [Measured results and remaining coverage gaps](SERPAPI_PILOT.md) supersede the earlier blocked-pilot status below. Scope remains lead generation and enrichment only.

Verification: **178 tests passed, one infrastructure test skipped; all eleven browser scenarios passed.** Types, lint, formatting, fresh migration/seed/replay (69 tables) and the production build passed. No skipped external checks are reported as passing.

## SerpApi credential follow-up - November 22, 2026

The user supplied a SerpApi credential, saved only in ignored local `.env`. The free account endpoint validated it with **250 searches remaining and zero monthly usage**; no search/pilot ran. A native Node DNS-family mismatch caused the first connection check to fail; the transport now pins the chosen address family, with a local native-socket regression. Browser fixtures explicitly clear both commercial keys so local credentials cannot leak into tests. Provider enablement, reviewed spending limits and a bounded approval remain required. Openmart is still unconfigured. Prior absent-key pilot results below remain historical measurements.

Follow-up verification: **171 tests passed, one infrastructure test skipped; all 11 browser scenarios passed.** Type checking, lint, fresh migration/seed/replay (69 tables), production build and formatting passed. The app's real account check succeeds; search enablement/approvals/usage remain zero. No credential is committed.

## Current extension after ccf20db

[The request](LIVE_RESEARCH_SPEC.md) is implemented on `feat/live-research-coverage`; [current implementation, validation and limits](LIVE_RESEARCH.md) supersede historical boundaries below.

- **Implemented/fixture tested:** real SerpApi search/account and Openmart authenticated/async clients connected to existing tool-granted workers; admin enablement, checked quota, reviewed quote/credit ceiling, expiring scoped approvals, atomic reservation/cache ledger, cooldowns and uncertain-outcome holds. Keys alone never enable calls. Existing parent/child jobs, leases, fencing and outboxes remain authoritative. Pending Openmart work durably requeues without resubmitting a paid batch.
- **Live validated:** Nevada's official November 9, 2026 tobacco-retailer PDF; 3,457 preserved raw rows, 50 normalized records imported in an isolated DB with cursors, and three strict name/address matches in the prepared Nevada sample. No owner, current license, store category or mailbox verification follows.
- **Implemented/input required:** NC SOS/DOR authorized CSV/JSON imports with explicit field/state mapping, raw provenance, publication/status and officer/agent separation. No approved live bulk download/file was available; no restricted interface was bypassed. Colorado and the reusable 50-state catalog remain.
- **Blocked by config:** the user chose no metered pilot while both API keys are absent. A real 25-NV/25-NC baseline is prepared; 36 lack a saved website, 43 lack any email candidate. **Zero metered calls; new-contact/recovery results not measured.** Do not claim a successful fifty-store live research pilot or an improvement over the prior zero-new-email baseline.
- **Schema:** immutable additive 0014/0015, four forced-RLS/composite-tenant tables and aligned Drizzle mappings; 69 common tables. Public-source fees and metered reservation estimates/billing uncertainty are distinct in UI/API/export.
- **Infrastructure unavailable:** PostgreSQL/PostGIS/Redis distributed tests remain unexecuted. Portable verification is separate. No outreach or model calls were added; other commercial transports remain disabled.

Verification: **170 tests passed, one external infrastructure test skipped; all 11 browser scenarios passed.** Type checking, lint, formatting, fresh migration/seed/replay (69 tables) and the production build passed. The normal local app retains 172 real leads/eight labeled examples, with both metered providers disabled and no approvals or usage. See [LIVE_RESEARCH.md](LIVE_RESEARCH.md) for evidence and limits.

## Prior contact recovery extension

## Current contact recovery extension

This phase extends `ff54c58` on `feat/contact-recovery-review`, following [the request](CONTACT_RECOVERY_SPEC.md). [Implementation and measured results](CONTACT_RECOVERY.md) supersede the older status sections below.

- **Implemented:** automatic website candidate resolution through existing workers; independent name/location proof, original URL preservation, uncertain-candidate review, protected human corrections, and automatic research after website proposal/approval. Search strategies and supporting-page corroboration are fixture tested; live paid search stays disabled.
- **Implemented:** eight review types, note-required decisions with optimistic revisions, historical review backfill, six separate confidence values, selected **Retry Missing Fields** through one bounded parent, corrected category/website provenance in API and export.
- **Live validated:** Colorado's public-domain tobacco-license API, bounded cursor imports, publisher-date and expired-term warnings. All 50 states have configuration entries; only Colorado has this reviewed API. Twenty imported records are historical identity evidence, not current license or owner verification.
- **Implemented:** explicit named-role extraction with founder/historical/customer-review safeguards; research continues for missing email after a supported person is found. OSM bounded retries, durable dense-partition subdivision and explicit partial coverage. SmokeShops.com remains disabled.
- **Prepared/disabled:** SerpApi, Openmart, Data Axle, Clay, FullEnrich, email verification and phone line-type configuration/contracts/fixtures. Planning budgets can be saved; actual execution remains hard disabled and cannot be enabled by environment changes.
- **Schema:** additive immutable migrations 0012 (four tenant tables) and 0013 (historical review backfill); forced RLS/composite tenant FKs and aligned Drizzle types. Fresh validation now covers 65 common tables. Applied migration 0011 keeps its original CRLF bytes.
- **Measured pilot:** 15 existing real businesses (seven Las Vegas, eight Charlotte), one corrected/recovered website, zero new emails/owners/buyers/person emails, ten businesses still missing email, all fifteen with unresolved review needs. Five existing email candidates retained; deliverability unknown. Fifty-two research operations plus two licensing API operations, $0 provider/model fees; compute cost unmeasured. The recovered site's candidate was identified interactively, then validated and applied automatically by the app. This is not automated live search validation.
- **Infrastructure blocked:** PostgreSQL/PostGIS/Redis unavailable. External RLS, distributed workers, BullMQ restart/outage tests remain unexecuted. Portable tests do not prove distributed production readiness.

Verification: **147 tests passed, one external infrastructure test skipped; ten browser scenarios passed.** Type checking, lint, formatting, fresh migration/seed/replay (65 tables) and production build passed. See [CONTACT_RECOVERY.md](CONTACT_RECOVERY.md) for measured outcomes and limits.

## Prior unified lead discovery and enrichment

## Current unified workflow extension

This extension follows commit `1084779` on feature branch `feat/unified-lead-research`. [The request](UNIFIED_RESEARCH_SPEC.md) connects existing components without rebuilding discovery, contact research or the agent harness.

- **Implemented:** Lead Engine defaults to Discovery + Full Enrichment; one Start Search creates a persistent parent and automatically hands canonical results to existing enrichment workers. Discovery-only remains available. Outreach preparation remains disabled.
- **Implemented:** created/discovering/deduplicating/enriching/verifying/scoring/review/completed/partial/failed/cancelled/paused lifecycle; stage counts, source errors, request use, gaps and evidence links. Parent coordination is independent of browser lifetime and long-running portable requests.
- **Implemented:** configured provider selection, business-email/owner/manager/buyer/person-email goals, website and syntax/MX checks, optional phone formatting, customer exclusion, bounded batches and one total request cap. Saved workspace settings remain authoritative; provider spending is fixed at zero.
- **Implemented:** Enrich Existing Leads for all real/selected/missing-email/missing-owner/missing-buyer/verification scopes, optionally restricted to a search. Real/example origins remain separate; examples are excluded by default. Recent identical pipeline work is reused; manual decisions, source/page caches and reliable prior deliverability are preserved.
- **Implemented:** real-only research dashboard, actual contact/gap counts, per-lead source evidence and category review. Missing websites are configuration gaps; capped discovery has a partial stage label. Failed children cannot inflate later-stage completed counts.
- **Implemented:** additive migration `0011_unified_lead_research.sql`, forced tenant RLS/composite FKs and aligned Drizzle types. Fresh migrations/seed/replay validate 61 common tables; migrations 0001-0010 are unchanged.
- **Disabled/unconfigured:** live SerpApi and commercial paid adapters remain hard denied, including with keys/environment flags. Existing optional interfaces and typed search parser are reused. Identity/licensing/directory need applicable permitted imports; fixture datasets do not configure real research. No model call or outreach was enabled.

### Measured normal-workspace validation - November 21, 2026

`Vegas CBD - unified research validation` was started once through the UI, then the test browser closed. Overture returned five existing canonical candidates, zero new locations, in four logical adapter operations. The five-record cap made geographic coverage partial. All five automatically entered three enrichment batches (2/2/1), using seven research operations and $0 provider/model fees. Parent `2ce27b74-a861-41d1-b89c-de88e212a2d3` ended **awaiting_review** because all five have category-review evidence; these are candidates, not verified CBD retailers.

No new email, owner, manager, buyer or person-email match was established. Two existing store-email candidates were retained with unknown deliverability; three sampled businesses still lack an email. Three website hosts failed DNS, one rendered page stopped at an unreviewed cross-domain move and one record lacked a website. No usable contact page was collected. Identity/licensing/directory were unconfigured. A selected-lead backfill reused all five jobs, created no additional batch and used zero new provider requests. Real business count stayed 172, alongside eight labeled examples. See [live validation](LIVE_VALIDATION.md) for exact evidence, IDs and restrictions.

### Verification and practical limits

**Final verification: 127 tests passed, one external infrastructure test skipped; all nine browser scenarios passed.** Type checking, lint, formatting, clean migrations/seed/replay (61 tables) and production build passed. The prior 112-test/eight-browser suite is preserved; 15 pipeline tests and one browser scenario were added. Portable recovery, handoff races, shared-work cancellation, stale-write fences, request budgets, permission/isolation, review preservation and real/example separation have dedicated tests. External PostgreSQL/PostGIS and Redis are unavailable: executable probes found no docker/psql/redis-server and ports 5432/6379 refused connections. Real non-superuser RLS, distributed locks/workers, BullMQ restart/retry/outbox delivery and Redis outages remain unexecuted; the infrastructure test is skipped, not passed.

Selection scans at most 10,001 ordered records, creates at most 10,000 targets and uses batches of at most 100. Lists/details expose 200/500-row windows; dataset source matching retains its 500-row scoped limit. Seven-day reuse can retain partial outcomes until retry, changed inputs or expiry. Missing data and access restrictions remain honest gaps. This is a local development workflow, not proof of national coverage or distributed production safety.

## Preserved Phase 4 history

Phase 4 extends Phase 3 commit `3280a91` with persistent research-source orchestration, permitted public rendering, licensed public-data imports and actionable coverage reports. Phases 1-3, CRM/accounting/invoice behavior and the no-outreach boundary are preserved. This is a locally runnable foundation; distributed production safety remains unverified.

## Implemented

- Research Sources panel on Dizzle Enrichment: workspace-specific enabled sources, ordered stages, optimistic settings revision, request/retry/search limits, confidence thresholds, credentials/configuration indicators, source metadata, source performance and zero monetary budgets. Paid source toggles remain disabled.
- Run Full Enrichment for selected/all/search/missing-email/missing-owner/missing-buyer/unresolved/verification scopes. Saved settings are authoritative; browser-supplied configuration cannot enable paid calls. Missing-email records run first within a batch.
- Persistent per-provider runs, input fingerprints/caches, website diagnostics and first-source contact contributions use the existing fenced workflow/jobs, outbox, leases, checkpoints, cancellation and restart behavior. An independent source failure does not discard other stages. Search/identity tools use the same validated agent grant boundary as website research.
- Fast DNS-pinned HTTPS/Cheerio research with bounded Playwright rendering for sparse public pages. Every rendered subrequest uses the same permitted transport; service workers, sockets, popups, downloads, non-GET requests and unrestricted cross-domain redirects are blocked. Robots, terms, authentication, age gates and challenges remain stop conditions. A reCAPTCHA privacy notice alone is no longer mistaken for a challenge; forms are never submitted.
- Reviewed-license CSV/JSON imports for registration, licensing, directory and public-profile data. Import permission, source URL, observed date, raw data and license persist. No arbitrary URL downloader or social-profile scraper. Up to 500 rows / 450 KB content per import; the authenticated import route alone accepts a 512 KB body.
- Legal entities and location associations remain distinct. Exact legal/DBA name plus state/city and address/phone evidence supports matching; conflicting physical addresses prevent automatic association. Shared domains/names/phones alone cannot merge locations. Registered agents and officers retain their explicit roles; neither implies ownership or purchasing authority.
- Six confidence dimensions: business identity, person-to-business, person-to-role, email-to-business, email-to-person, and deliverability. Cross-domain published emails require association review; consumer webmail remains eligible when actually published. Weak person claims remain evidence, not high-confidence contact records. Note-required human corrections/rejections preserve history.
- Eight field-level states with attempted/unavailable/unconfigured/blocked/remaining sources, budget and next permissible action. An applicable unconfigured source prevents an exhausted claim. A store inbox cannot complete owner/buyer fields; completion never establishes mailbox deliverability or outreach consent.
- Coverage metrics, source performance, globally deduplicated email contributions, entity review, website diagnostics and evidence/contact drill-down. Report windows are bounded to 200 field rows and 500 diagnostics/contributions/reviews; these are not unlimited national analytics.
- Additive SQL migrations `0009_research_coverage.sql` and `0010_contact_contribution_identity.sql`; forced RLS and composite tenant FKs; aligned Drizzle mappings. Fresh migration/seed/replay validates 59 common tables. Applied migrations 0001-0008 are unchanged.

## Sources and disabled capabilities

Website research and syntax/MX checks operate on permitted public sources. Registration/licensing/directory/profile stages operate on reviewed imports when configured. The catalog has all 50 states; API/download availability is unknown unless actually reviewed. NC SOS subscription CSV access was reviewed but no subscription was purchased/imported. BBB aggregation is restricted; Facebook/Instagram require authorized export/API access. No automated collection was activated for these sources.

Search query planning, deduplication, response parsing, query caching and supporting-page corroboration are implemented and fixture tested. The SerpApi transport has a hard execution denial: keys, settings or environment flags cannot activate a paid request. Search snippets alone never establish a contact. Commercial Openmart, Data Axle, Clay, FullEnrich, Apollo, People Data Labs, Hunter and RocketReach adapters remain disabled with EXAMPLE-only mocks; listed fields are normalized integration targets, not verified vendor coverage. Optional paid verification and AI ambiguity reasoning remain disabled.

## Measured public pilot - November 21, 2026

The existing 27 Charlotte records were processed in the isolated validation database; all 16 website attempts have diagnostics. Seven locations yielded 35 usable pages, versus three usable locations in Phase 3: **four recovered locations**. Two sparse pages were rendered but both stopped at cross-domain JavaScript moves; **zero usable rendered pages**. Main batch: 82 counted website/DNS operations; one separate owner-supporting-page check used two more operations and stopped at an access challenge.

Five new unique published email candidates were found: **two business-linked and three unconfirmed associations**. Eighteen businesses still lack email (previously 20). No new owner/manager/buyer identity or person-email match was established. All mailbox deliverability remains unknown. Provider/model fees: **$0**; infrastructure cost unmeasured. See [live validation](LIVE_VALIDATION.md) for exact sources and the 16-row diagnostic table.

## Verification

Final verification: **112 tests passed, 1 external infrastructure test skipped; 8 browser scenarios passed**. Type checking, lint, formatting, fresh migrations/seed/replay and production build passed. The preserved Phase 3 suite had 77 tests and six browser scenarios; Phase 4 adds deterministic matching/query/import/coverage/paid-denial/rendering tests, persistent source/cache/recovery/isolation/California fixture integration tests and source-settings/import/report browser coverage.

Read-only infrastructure probes found no `docker`, `psql` or `redis-server`; loopback ports 5432 and 6379 refused connections. External PostgreSQL/PostGIS migrations, non-superuser RLS, distributed worker races/locks, BullMQ restarts/retries and Redis outages were **not executed**. Portable tests do not validate those production paths.

## Remaining work

Provision real infrastructure tests, review cross-domain move approval and corporate/location contact conflicts, obtain permitted datasets, evaluate one separately authorized search integration with spend reservation/accounting, and measure synthetic national scale before a larger public pilot. Live coverage is Charlotte-only; California and search/identity claims are controlled EXAMPLE fixtures. Dataset matching scans at most 500 scoped rows per source; large-corpus indexing/query plans remain future work. No paid service, communications campaign, national crawl, Cheddr or HITT operations were activated.

## Vegas CBD correction - November 21, 2026

Overture now considers explicit whole-word CBD/cannabidiol/hemp business names as well as source categories at both SQL and normalization boundaries. Name-based matches retain category-review evidence in saved observations, API, CSV and the lead drawer; inventory remains unverified. Original source labels and existing canonical location categories are preserved. Broad cannabis/tobacco labels alone do not establish CBD retail.

Completed jobs with source failures now show partial-coverage status in the workflow and results views. Zero-match messaging describes the source/filter/scope result, not the absence of businesses. City scope explicitly means city limits. Browser runs use separate per-run data directories and API readiness, and source-order controls are tested against previously saved settings.

The original Vegas CBD task returned zero Overture matches and four OSM HTTP 502 failures. A new task, `Vegas CBD - corrected matching` (`56d50cdd-5b32-41b7-8b97-e196993e8e9a`), used the same Las Vegas city/source selection with a 200-record cap and eight-operation per-source cap. It returned **17 candidates: 16 Overture, one OSM; 16 new locations and one existing match**. All 17 need category review; one is an ATM listing mentioning a CBD retailer, so these are not 17 verified CBD stores. OSM had three partition errors and remains partial. Provider fees were zero. The original task is retained. See LIVE_VALIDATION.md for exact timing and limits.

The fix adds four unit/native/integration tests and one browser scenario. The final suite has 112 passing tests and eight passing browser scenarios; the strengthened results-page navigation check also passed separately. External infrastructure remains skipped/unverified. No paid calls, owner verification or outreach occurred.
