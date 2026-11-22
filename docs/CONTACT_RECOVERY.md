# Contact recovery implementation and live validation

This phase follows `ff54c58` on branch `feat/contact-recovery-review`. The [development request](CONTACT_RECOVERY_SPEC.md) is preserved. Discovery, evidence, contact research, scoring, exports and existing agent/tool boundaries remain in use.

## Implemented behavior

1. **Website resolution:** validates saved URLs and alternatives from actual source records, matched reviewed datasets, proposals, www/apex DNS aliases and real document redirects. Business name plus city and exact street/phone evidence supports a correction; names/domains alone do not. Original records/manual corrections persist. Sparse permitted pages use bounded intercepted rendering; external widgets/assets cannot become official-site candidates. Explicit blocks stop collection. New roots get independent access checks.
2. **Public search integration:** typed SerpApi request/parser and multiple official-site/email/owner/manager/buyer/legal/profile strategies; cached and deduplicated queries, supporting-page proof, provenance, host/request limits and zero-cost reporting. The full path is fixture tested. `SERPAPI_API_KEY` was absent and live paid execution stays hard denied. No automated live search was activated. Snippets alone never establish facts.
3. **Practical public records:** reviewed Colorado public-domain tobacco-license API with cursor, metadata/license gate, daily cache, publisher/expiry warnings and raw legal/DBA/address evidence. All fifty states have entries, only Colorado has this reviewed API. Other states need their own reviewed sources/imports. Matching retains the existing conservative legal-name plus independent location rules; registered agent is not owner.
4. **People research:** explicit current named-role patterns, independent owner/manager/purchasing/person-email/deliverability values, founder/historical/customer-review safeguards and continued email research after finding a supported person. Weak association remains review evidence. No guessed identities/emails.
5. **Human review:** website, category, duplicate, contact association, conflicting owners, unverified email, missing decision-maker and unresolved evidence. Decisions require notes and revisions. Website proposal automatically queues validation; approval automatically queues remaining research. Current-site rejection persists a protected null correction. Existing contact drawer edits names/roles/associations; duplicate merging retains its researched-contact reconciliation guard. Resolve-with-note alone does not confirm a contact or verify deliverability.
6. **Retry Missing Fields:** selected leads share one durable bounded parent with unresolved goals; completed evidence and source/page caches remain useful. Prior decisions and access restrictions survive. Page/retry limits remain explicit.
7. **Discovery coverage:** OSM transient retries preserve attempts/status. Dense full pages split into four persisted subpartitions, depth at most three, within job/source/record limits. Limits/errors always report partial coverage. SmokeShops.com remains disabled; no mirrors or access workarounds.
8. **Paid preparation:** search, Openmart, Data Axle, Clay, FullEnrich, email verification and phone line-type configuration/contracts/EXAMPLE fixtures. Request limits, quoted price, job/per-new-contact planning budgets are persisted in disabled-only records. They cannot unlock a transport. Actual vendor transports, spend reservation/accounting and paid authorization remain future activation work. Zero new contacts makes cost per new contact undefined, not $0/contact.

Migration 0012 adds four forced-RLS/composite-tenant-FK tables and aligned Drizzle types. Migration 0013 surfaces historical real website/category/email gaps without provider calls or changing contacts/decisions. Common migration validation now covers 65 tables. Applied 0011 retains its exact CRLF checksum. No dependency was added. Source corrections appear in API and CSV alongside original source evidence. No outreach or model call was enabled.

## Live pilot method

Bounded work ran late November 21 Pacific time (November 22 UTC). The report was saved at `2026-11-22T09:52:16Z`. Actual authenticated API exports supplied seven Las Vegas records (including the original five) and eight existing Charlotte records. Only those records, their source observations and existing contact/evidence baseline were cloned into isolated `.data/contact-recovery-pilot`. No fixture source or invented geography was used. The running normal database was never opened by the pilot CLI. The prior Charlotte validation database was read only while idle, then closed.

Two parents ran through the actual coordinator/workers: Vegas cap 120 operations and Charlotte cap 160, batches of three, six pages, $0. The first pass processed all fifteen with 48 counted research operations and no correction. An interactive public search then identified the candidate `https://smokesnstuffnc.com/`. Saving that candidate through `RecoveryService.propose` automatically created its bounded validation parent (40 operations/four pages); the app fetched public supporting pages and independently matched name, Charlotte and 2839 Eastway Drive. It corrected the old `http://www.smokesanstuff.com/` URL and continued research, using four operations. The old source phone differed from the site's published phones; the source phone was retained and alternate evidence stored. **This demonstrates automatic validation/recovery after a supplied candidate, not automated live search discovery.**

Parents: Vegas `288a61fe-5950-4331-a1d2-6fae33d3954b`; Charlotte `b7fb2501-9d01-4b94-98c4-edb2e592eb7c`; candidate validation `c1fdf4dd-f0cc-4593-b0a2-cb8b504f391f`. Proposal `55cc86a9-6cb8-485b-a841-1448d86d89c8` retained its supporting evidence and supported correction. All parents ended awaiting review because field/category/verification gaps remain.

## Measured results

| Measure                                 | Prior selected-record baseline | Current pilot                               |
| --------------------------------------- | ------------------------------ | ------------------------------------------- |
| Unique real businesses                  | 15                             | 15 researched (seven Vegas/eight Charlotte) |
| Newly corrected websites                | 0 this phase                   | 1                                           |
| Newly recovered usable websites         | 0 this phase                   | 1 (Smokes N' Stuff)                         |
| Existing unique email candidates        | 5                              | 5 retained                                  |
| New published business email candidates | -                              | 0                                           |
| Supported owner / buyer identities      | 0 / 0                          | 0 / 0                                       |
| New person-associated emails            | -                              | 0                                           |
| Businesses missing any email candidate  | 10                             | 10                                          |
| Businesses with unresolved review needs | -                              | 15                                          |
| New deliverable mailboxes               | -                              | 0; deliverability unknown                   |
| Research operations                     | -                              | 52 (18 Vegas + 30 Charlotte + 4 follow-up)  |
| Public dataset API operations           | -                              | 2 for 20 imported records                   |
| Provider / model fees                   | -                              | $0 / $0                                     |

The earlier separate two-record Colorado schema probe used two more API operations; interactive source research is outside application operation counters. Infrastructure/compute costs are unmeasured. The 54 application research/import operations are logical operations, not measured DNS/HTTP-wire requests. No paid search or outreach occurred.

Fifteen persisted website-attempt rows cover fourteen distinct locations (Cron lacks a URL; Smokes has original and corrected attempts). They contain five DNS failures, seven redirect failures, one robots restriction and two usable attempts with six pages total (Vapery and corrected Smokes). These are attempt counts, not fifteen current unique-site outcomes. Candidate-specific failures are retained separately. The first pass registered thirteen research failures across the two parents; the corrected follow-up had none. Generic source-failure counts are not a substitute for website diagnostics.

### Original Vegas failures and controls

| Business                   | Observed saved-site result                                      | Recovery outcome                                                                                                                               |
| -------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Cron CBD Dispensary        | No saved website                                                | Unresolved; live search unavailable                                                                                                            |
| Luxx Hemp                  | www.vegaslovescbd.com DNS failure                               | Apex alias also failed; unchanged                                                                                                              |
| CBD American Shaman        | topcbdlasvegas.com DNS failure                                  | www alias also failed; unchanged                                                                                                               |
| Tropical Hemp'd            | www.tropicalhempd.com DNS failure                               | Apex alias also failed; unchanged                                                                                                              |
| On Duty CBD Vegas          | Sparse page, external Weebly script classified as a domain move | Final renderer drops public widget scripts; fixture regression passed. Final renderer was not rerun live on this host; canonical URL unchanged |
| The CBD Shoppe (control)   | kanashoppe.com DNS failure                                      | www/apex failed; unchanged                                                                                                                     |
| The Vapery + CBD (control) | Three usable public pages                                       | No new email or supported person                                                                                                               |

### Charlotte recovery and remaining candidates

Crowntown Central/Noda move to `crowntowndispensary.com`; weak identity association left both candidates pending. Kanna moves to `thekannacollective.com`, with supporting access unavailable. Lifted's www/apex hosts fail DNS. Happy Camper East Boulevard has a robots exclusion; the other Happy Camper domain points to a parked/for-sale page and is unconfirmed. High Life's initial external parking-widget script was a false candidate. Smokes' old redirect target `smokesnstuffcharlotte.com` failed; the independently supplied `smokesnstuffnc.com` passed association checks and yielded three usable pages, no new email/owner/buyer.

Thirteen candidate rows were retained: one approved supported correction, nine failed and three proposed (two Crowntown locations plus the parked domain). Two failed candidates were external JavaScript assets from the first pass; final code excludes asset candidates and drops public widgets. No false candidate replaced a canonical website. No assertion that every remaining candidate is genuine is made. Sixty-five pending issues remain across fifteen businesses; issue counts include distinct URLs, evidence gaps and fields, not unique businesses. No owner-conflict claim was established. BBB search snippets were not promoted or collected as owner evidence.

## Public-data validation

The [Colorado Tobacco Licenses dataset](https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds), [metadata](https://data.colorado.gov/api/views/ejz2-rwds.json) and [SODA records](https://data.colorado.gov/resource/ejz2-rwds.json) were actually inspected. Metadata returned `PUBLIC_DOMAIN`. A bounded twenty-record import succeeded with a continuation cursor; it does not imply statewide completeness. Publisher data timestamp: **January 14, 2025**. **All twenty sampled published license terms were expired**; current renewal/eligibility unknown. Fields supplied legal/DBA/license/address evidence and no owner/email/phone. These Colorado records did not configure Nevada/North Carolina identity research or add contacts to the selected fifteen businesses.

## Verification and infrastructure

Release verification: **147 tests passed, one external infrastructure test skipped; all ten browser scenarios passed.** Type checking, lint, formatting, fresh migrations/seed/replay (65 tables) and the production build passed. A final license-gate/cache-warning regression check is included in the release suite. The normal-app review UI was also checked at desktop and mobile widths: 23 pending historical issues, no page errors and no horizontal overflow. The prior 127-test/nine-browser suite is preserved. New tests cover independent website proof, uncertain review/access gating, original/human correction persistence, tenant denial, shared retry idempotence, stale-write fences, publisher restrictions/domain moves/widget blocking, current role/customer-review safeguards, source imports/cache/cursor/license changes, disabled provider fixtures, durable OSM subdivision and review backfill-compatible migration validation.

Read-only probes found no docker, psql or redis-server executables; loopback 5432/6379 refused connections. External PostgreSQL/PostGIS migrations, non-superuser RLS, competing distributed workers, BullMQ restarts/outbox delivery and Redis outages were **not executed**. Portable persistence/recovery tests cannot establish production readiness. The external infrastructure test remains skipped.

Normal app upgrade retained **172 real locations and eight labeled examples**. Twenty-three historical real review items appeared without provider calls. Pilot corrections/imported records stayed isolated. The app is available at `http://127.0.0.1:3000` with the updated API/migrations. Runtime exports, logs, screenshots and reports are ignored, not committed; this document preserves aggregate outcomes.

## Operations and remaining limits

Use Enrichment's ordinary **Contact recovery & review** forms/buttons. Contact details support richer field edits; duplicate controls keep their existing researched-contact reconciliation guard. Review/confidence lists are bounded to 200 rows; reports/candidate/source windows are bounded, not complete national counts. Candidate resolution checks at most three candidates with bounded source scans. Retry uses 2-15 pages and at most 2,000 requested operations under workspace limits; existing source restrictions/cache cooldowns remain. The public importer caps a page at 100 records; dataset matching scans at most 500 records per source/state.

`npm run recovery:live -- --report-only` rebuilds saved results without provider calls. `--run` and `--candidate-followup` perform this bounded isolated pilot using required ignored API baseline exports under `.data/contact-recovery-work`; they are not fresh-clone fixtures and never open the normal portable database. Do not open a database directory while another process owns it. Source pages/credentials can change, so a later run need not reproduce counts. Every paid transport remains disabled.

Recommended next phase: provision real infrastructure tests, obtain current permitted Nevada/North Carolina records and separately authorize one metered search transport with transactional spending controls; then rerun a measured small pilot. Improve corporate/location proof and dataset indexing using retained evidence before expanding coverage. Multiuser production authentication, backup/restore and deployment hardening remain required. Outreach, Cheddr and HITT remain outside this phase.
