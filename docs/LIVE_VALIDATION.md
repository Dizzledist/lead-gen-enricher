> Current Phase 4 pilot results appear below. Phase 2 and Phase 3 sections are retained as historical baselines.

# Phase 2 live validation

Date: November 21, 2026. These were bounded local evaluations in `.data/live-validation`, separate from the user's normal application database. No nationwide crawl, paid provider call, owner enrichment, verification, or outreach occurred.

## Overture Places

- Release: `2026-11-18.0`, discovered through the official STAC catalog and pinned to the source run.
- Search: a **3-mile radius around Charlotte's Census place internal point**, North Carolina; Smoke shops and Vape shops.
- Limits: four bounded adapter queries, at most 30 records, per-page resource deadlines.
- Result: **27 real source-backed locations**, 27 source identities, zero source errors, and explicit **partial coverage** because the request cap was reached.
- The sample did not exhaust all partitions/pages in the selected area. A completed bounded job is not a claim of exhaustive discovery.
- Repeating the same sample inserted **0** new locations and matched **27** existing locations. Existing source observations were retained; normalized state codes were corrected from the actually published `US-NC` format without inventing state values.
- Published fields in the final sample: 27 names, street addresses, cities, states, ZIPs, coordinate pairs and phone numbers; 16 websites; 4 emails. Missing values remained missing. All contacts remain unverified and no purchasing decision-maker is asserted.
- Provider category labels can include businesses whose names mention cannabis/CBD. Selection follows the published taxonomy and does not establish product, jurisdiction, or outreach eligibility.
- Final repeat source processing elapsed about 41 seconds. Provider API fee recorded: $0; compute/storage/network costs are not measured.

Detailed local evidence is in ignored `artifacts/live-overture-report.json`; raw/normalized observations and source-run audit records are in the isolated validation database. The current adapter links to the actual dated STAC collection and retains GERS identity and extraction asset metadata separately. The saved live report predates that final URL-format change and retains its initial convenience explorer links; its captured source IDs and business values are unchanged.

## OSM / Overpass

The Charlotte evaluation made two logical partition operations, with bounded paced retries, and received HTTP 502 failures. **0 real records** were collected. The failure and partial-coverage state are retained in `artifacts/live-osm-report.json` and the validation database. Source parsing, cancellation, cursor persistence, multi-source ingestion, and partial-source failure behavior are separately tested with controlled fixtures.

## Second state and nationwide design

The live Census query for San Diego, California returned GEOID `0666000` and a plan of nine bounded quarter-degree partitions. No California businesses were extracted. Automated tests cover all 50 state/FIPS mappings, unique partition keys, radius/polygon filtering, and Alaska-style antimeridian components. No nationwide source crawl was initiated.

## Infrastructure boundary

Portable file persistence, exclusive directory ownership, transactional ingestion, pause/resume, stale job recovery, and source-cursor retries are tested locally. Docker, external PostgreSQL/PostGIS, and Redis remain unavailable on this machine. Their infrastructure tests were **not executed**, and the real BullMQ restart/outage path is **unverified here**. Existing Compose/CI definitions remain available for that validation.

## Phase 3 public contact research - November 21, 2026

Validation used the same 27 real Charlotte locations in `.data/live-validation`, isolated from normal app data. Sixteen records had websites (fourteen unique domains). The final batch allowed five content pages per location and 180 counted operations per job. It completed 27 per-lead attempts with **partial** research coverage and **62 counted website/DNS operations**. Earlier exploratory attempts remain in the database; the figures below use only the final batch's own page checkpoints, not historical successes.

| Metric                                                   | Measured result                          |
| -------------------------------------------------------- | ---------------------------------------- |
| Records processed                                        | 27                                       |
| Records with a website attempted                         | 16                                       |
| Locations yielding usable public pages                   | 3 (2 unique domains: Greenlife and Kure) |
| New unique published email candidates                    | 3                                        |
| New candidates classified as business / unconfirmed      | 2 business; 1 unconfirmed association    |
| Existing emails with valid syntax and MX present         | 4                                        |
| Existing mailboxes proven deliverable / invalid          | 0 / 0; all remain unknown                |
| Existing emails reconfirmed on a permitted official page | 0                                        |
| Owner names / buyer names established                    | 0 / 0                                    |
| Supported owner/buyer email associations                 | 0                                        |
| Businesses still missing email                           | 20                                       |
| Provider/model fees                                      | $0; infrastructure cost unmeasured       |

Published candidates, with exact evidence URLs:

- `admin1@greenlifeclt.com` - [Greenlife terms and conditions](https://www.greenlifeclt.com/terms-and-conditions/), business association; MX present, deliverability unknown.
- `support@kurevapes.com` - [Kure terms](https://kurevapes.com/terms-conditions/), business association; MX present, deliverability unknown.
- `guestservices@kuresociety.com` - [Kure contact page](https://kurevapes.com/contact/), **unconfirmed association** to the selected business because the email domain differs; MX present, deliverability unknown.

Kure has two distinct Charlotte locations. The same corporate addresses were observed for each location; three unique new addresses do not mean three people or five distinct contacts. No owner, buyer, purchasing authority, location-specific inbox or outreach consent was inferred.

The four original emails (`info@calivapors.com`, `marketing@highlifesmoke.com`, `sales@mccranies.com`, `smokesnstuffmobile@gmail.com`) passed syntax/MX checks, including Gmail. They remain published discovery addresses, not verified mailboxes or person-associated contacts. No address was rejected solely for using webmail.

Final-batch source outcomes: cross-domain moves were declined for Crowntown (two locations), Kanna and Smokes N' Stuff; explicit robots denied Be a Happy Camper; access challenges stopped Blue Flowers, McCranie's, Infinity's End and Cali Vapors. Greenlife yielded a public terms email but a later page challenge kept its research partial. Apotheca exceeded the 2 MB response cap. Lifted Charlotte failed DNS. High Life and thehappycamper.co returned insufficient HTML and need review. Kure's two locations yielded public contact/terms data and stopped at the five-page cap. Restrictions and caps were not bypassed.

The initial development pass retrieved two sparse pages as HTTP successes; the final parser correctly labels those as insufficient HTML. They are excluded from the final usable-page count. The final report is `artifacts/live-enrichment-report.json` (ignored); current-batch pages, all claims, original values, policy evidence, DNS outcomes and audit trails persist in the isolated database. Minor later extraction additions (visible phone and reverse-order explicit role syntax) were fixture tested, not used to claim additional live discoveries.

Second-state validation uses an EXAMPLE San Diego, California record through the same job, parser, contact persistence and review path. It found controlled fixture roles/emails and retained conflicting-owner review. This establishes state-independent execution, **not live California contact discovery**. All 50 state capability entries exist; no registry transport or nationwide crawl was run.

Full PostgreSQL/PostGIS/Redis/BullMQ failure and race tests remain skipped/unverified locally. Portable claims and recovery tests do not establish distributed production safety.

## Phase 4 public research coverage - November 21, 2026

The existing **27 Charlotte locations** were processed in `.data/live-validation`; the user's normal database was not used. The 20 missing-email records were prioritized. Main batch `fd5f628c-f200-495f-9d09-dbff4c1f7a94` completed all 27 per-lead attempts at about 12:03 PM America/Los_Angeles with partial coverage, not exhausted research. Limits: eight content pages per website, depth two, 2 MB/response, 32 operations/business, 30/provider, 240/job, one transient retry and permitted rendering enabled. Search/commercial execution remained disabled; identity/licensing/directory stages had no licensed data imported and reported unconfigured.

| Metric                                                 | Phase 3 baseline | Phase 4 measured                          |
| ------------------------------------------------------ | ---------------- | ----------------------------------------- |
| Businesses processed / website locations attempted     | 27 / 16          | 27 / 16                                   |
| Locations yielding usable public pages                 | 3                | 7; four recovered                         |
| Usable pages in the final batch                        | 14               | 35; 21 additional, with a higher page cap |
| Render attempts / usable rendered pages                | 0 / 0            | 2 / 0; both cross-domain moves stopped    |
| New unique published email candidates in this phase    | 3                | 5                                         |
| New candidates currently business-linked / unconfirmed | 2 / 1            | 2 / 3                                     |
| New owner identities                                   | 0                | 0                                         |
| New manager / buyer identities                         | 0 / 0            | 0 / 0                                     |
| Supported person-email matches                         | 0                | 0                                         |
| Businesses still missing any email candidate           | 20               | 18                                        |
| Counted website/DNS operations in main batch           | 62               | 82                                        |
| Provider/model fees                                    | $0               | $0; infrastructure unmeasured             |
| Mailbox deliverability                                 | Unknown          | Unknown for every address                 |

The four recovered locations are Blue Flowers, McCranie's, Infinity's End and Cali Vapors. Their public HTML contained passive reCAPTCHA/privacy copy that the older classifier treated too broadly as a challenge. Correcting that classification recovered public content without submitting a form, changing identity or bypassing a gate. Counts also reflect the increased page limit; no attribution of the improvement to successful rendering is justified.

### New email candidates and association review

| Address                          | Current association                                         | Supporting page                                                            |
| -------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `contactblueflowersnc@gmail.com` | Published business inbox; no named person                   | [Blue Flowers](https://www.blueflowersnc.com/)                             |
| `info@infinitysend.com`          | Published business inbox; no named person                   | [Infinity's End contact page](https://infinitysend.com/pages/contact-us-1) |
| `pharmacist@blueflowerscbd.com`  | Unconfirmed business association; review required           | [Blue Flowers](https://www.blueflowersnc.com/)                             |
| `marketing@amvholdings.com`      | Unconfirmed corporate/business association; review required | [Kure privacy policy](https://kurevapes.com/privacy-policy/)               |
| `service@kuresociety.com`        | Unconfirmed corporate/business association; review required | [Kure privacy policy](https://kurevapes.com/privacy-policy/)               |

Five distinct addresses do not establish five people or five new businesses with email. Kure's two physical locations remain separate and already had published corporate contacts. Three newly observed addresses require association review; none is a supported person-email match. No registered-agent/officer/owner/buyer claim was inferred. Official pages also reconfirmed the existing Cali Vapors `info@calivapors.com` and McCranie's `sales@mccranies.com` addresses; this is publication evidence, not mailbox verification. Syntax/MX checks retain an independent status and cannot establish deliverability, ownership, purchasing authority or consent.

### All 16 logical website attempts

The following table is transcribed from persisted Phase 4 diagnostics. Times are on November 21, 2026, America/Los_Angeles. URLs and HTTP values are captured observations; null means not captured, not an invented status. Phase 3 did not persist complete HTTP/final-URL diagnostics, so its failures were classified from saved page/error evidence without reconstructing missing statuses. Current UI records the full original/final URL, failure category, retry eligibility, timestamp, pages and contact counts; contact counts are evidence outputs rather than unique new people.

| Website / location                   | Original URL                    | Last captured final URL                             | Stored HTTP                  | Phase 4 outcome / usable pages | Auto-retry | Checked (PST) |
| ------------------------------------ | ------------------------------- | --------------------------------------------------- | ---------------------------- | ------------------------------ | ---------- | ------------- |
| Apotheca Cannabis Dispensary         | https://apotheca.org/           | https://apotheca.org/                               | 307 (last captured redirect) | response size limit; 0 pages   | No         | 12:02:23      |
| Blue Flowers                         | http://www.blueflowersnc.com/   | https://www.blueflowersnc.com/loyalty-program       | 200                          | Usable public HTML; 4 pages    | No         | 12:02:38      |
| Cali Vapors Elite Smoke Shop         | http://www.calivapors.com/      | https://calivapors.com/                             | 200                          | Usable public HTML; 1 pages    | No         | 12:02:50      |
| Crowntown Dispensary - Central       | https://cltcbd.com/             | Not captured                                        | Unknown                      | redirect failure; 0 pages      | No         | 12:02:24      |
| Crowntown Dispensary - Noda          | https://cltcbd.com/             | Not captured                                        | Unknown                      | redirect failure; 0 pages      | No         | 12:02:10      |
| Greenlife Remedies                   | https://www.greenlifeclt.com/   | https://www.greenlifeclt.com/locations/mount-holly/ | 200                          | Usable public HTML; 8 pages    | No         | 12:03:49      |
| High Life Smoke Shop Central         | http://www.highlifesmokes.com/  | https://www.highlifesmokes.com/                     | 200                          | redirect failure; 0 pages      | No         | 12:02:56      |
| Infinity's End Smoke Shop            | https://www.infinitysend.com/   | https://infinitysend.com/pages/visit-us             | 200                          | Usable public HTML; 6 pages    | No         | 12:02:06      |
| Kanna CBD                            | https://kannacbd.org/           | https://kannacbd.org/                               | 301                          | redirect failure; 0 pages      | No         | 12:02:29      |
| Kure Cbd & Vape (b796d2da)           | https://www.kurevapes.com/      | https://kurevapes.com/ca-privacy-policy/            | 200                          | Usable public HTML; 7 pages    | No         | 12:03:27      |
| Kure Cbd & Vape (222e395d)           | https://www.kurevapes.com/      | https://kurevapes.com/ca-privacy-policy/            | 200                          | Usable public HTML; 7 pages    | No         | 12:03:10      |
| Lifted CBD Charlotte                 | http://www.liftedcharlotte.com/ | Not captured                                        | Unknown                      | dns failure; 0 pages           | No         | 12:02:25      |
| McCranie's                           | http://www.mccranies.com/       | https://mccranies.com/privacy-notice/               | 200                          | Usable public HTML; 2 pages    | No         | 12:03:34      |
| Smokes N' Stuff                      | http://www.smokesanstuff.com/   | https://www.smokesanstuff.com/                      | 301                          | redirect failure; 0 pages      | No         | 12:03:13      |
| The Happy Camper Cannabis Dispensary | https://www.beahappycamper.com/ | Not captured                                        | Unknown                      | robots restriction; 0 pages    | No         | 12:02:08      |
| Happy Camper (thehappycamper.co)     | https://thehappycamper.co/      | https://thehappycamper.co/                          | 200                          | redirect failure; 0 pages      | No         | 12:02:44      |

Apotheca's stored 307 is the last successfully captured redirect, not proof that the oversized response itself was 307. The transport now attaches the actual header status to size-limit errors for future attempts; no additional live request was made to invent missing historical detail. Cross-domain and robots failures are not automatically retried. Greenlife stopped at the eight-page cap and remains partial; its remaining pages require another bounded job.

Phase 3 to Phase 4 diagnosis: Crowntown (two locations), Kanna and Smokes N' Stuff remain cross-domain blocked; Lifted remains DNS `ENOTFOUND`; Apotheca remains size-limited; Be a Happy Camper remains robots-blocked; High Life and thehappycamper.co progressed from sparse HTML to attempted rendering and stopped at cross-domain JavaScript redirects. Greenlife and the two Kure locations retained usable pages. The four prior challenge-classified sites listed above now yielded public HTML. No explicit restriction was bypassed.

### Owner lead checked without promoting a snippet

A public search-index result suggested an owner on [a Greenlife store-tour article](https://www.greenlifeclt.com/take-a-tour-of-our-charlotte-hemp-store/). A bounded supporting-page check used the same permitted crawler: robots returned 200, then the article returned an access challenge and collection stopped. **No owner identity was imported, associated or counted from that snippet.** This separate check used two counted operations, making 84 combined main-batch/support-check operations. No alternate browser, user agent, proxy or authentication was used to evade the block. Evidence is in ignored `artifacts/phase4-public-source-review.json`.

### Remaining gaps and evidence

Eighteen locations still lack an email candidate. Owner, manager/buyer and person-email gaps remain throughout the pilot. Eleven locations have no supplied website. Applicable registration/licensing/directory datasets were unconfigured; search and commercial providers were disabled; social-profile collection was not activated. None of those categories is counted as completed or exhausted. Cross-domain moves require access review, sparse render attempts yielded no usable pages, and blocked pages remain blocked.

Ignored artifacts `phase4-baseline-coverage.json` and `phase4-live-report.json`, source evidence, page checkpoints, provider runs, contact associations and audit trails preserve the measured results locally. `npm run research:live -- --report-only` regenerates the isolated report without website/DNS calls; `--reclassify` is an explicit optional derived-association refresh. Running `npm run research:live` creates another bounded public job and is not required to view the completed results.

California integration fixtures exercise the same legal/DBA/import/matching/contact workflow with reserved EXAMPLE sources. Controlled search fixtures include false positives and supporting-page corroboration. These are not live California or paid provider discoveries. No nationwide throughput or live national coverage claim is made.

### Infrastructure investigation and verification

Read-only November 21 probes found no `docker`, `psql` or `redis-server` executable and refused TCP connections on `127.0.0.1:5432` / `127.0.0.1:6379`. External PostgreSQL/PostGIS/Redis were unavailable. Real migrations on that stack, non-superuser forced RLS, distributed lock/worker races, BullMQ persistence/restart/retry and Redis outage recovery were **not executed**. The optional infrastructure test remains skipped. Portable transactions/checkpoints/recovery and fresh in-memory migrations are separately tested and cannot establish distributed production safety.

Final local verification: 108 tests passed, one external infrastructure test skipped; all seven browser scenarios passed. Type/lint/format checks, fresh migration/seed/replay (59 common tables) and production build passed. Provider/model fees were zero. No outreach, campaigns, texts, calls, postcards or contact-database purchase occurred.

## Vegas CBD correction and recheck - November 21, 2026

This follow-up ran in the user's **normal local application database**, unlike the earlier isolated Charlotte pilot. The idle application was restarted to load the tested fix and existing additive Phase 4 migrations. Its prior jobs and canonical locations were retained. No existing task was overwritten.

Original task `19f97648-6597-4275-a559-adcf0dead2a8` (`Vegas CBD`, 11:39-11:44 AM Pacific) selected CBD stores, Las Vegas city, NV, Overture and OSM. Overture release `2026-11-18.0` completed four operations with zero listings because the SQL and normalizer tested source category labels only, ignoring CBD/hemp names. All four OSM operations failed with HTTP 502. The workflow finished but coverage was partial. The saved 25-mile value did not change the selected city boundary.

The corrected query considers explicit whole-word CBD/cannabidiol/hemp names, retains the original taxonomy and uses exact polygon filtering after bounded partition queries. It does not infer CBD retail from broad cannabis/tobacco categories. Name-based candidates require category review; publication is not proof of inventory, ownership or contact verification.

New task `56d50cdd-5b32-41b7-8b97-e196993e8e9a`, `Vegas CBD - corrected matching`, ran **2:14-2:19 PM Pacific**. It preserved city scope and both sources with caps of 200 records and eight logical operations per source.

| Metric                                                       | Measured result                                   |
| ------------------------------------------------------------ | ------------------------------------------------- |
| Overture release                                             | 2026-11-18.0                                      |
| Overture operations / accepted candidates                    | 4 / 16                                            |
| Overture records filtered out during normalization/geography | 40                                                |
| OSM operations / accepted candidates                         | 4 / 1                                             |
| OSM partition errors                                         | 3; final saved error: `The operation was aborted` |
| Total candidate locations                                    | 17                                                |
| Newly inserted locations / existing matched location         | 16 / 1                                            |
| Source duplicate-review candidates                           | 1                                                 |
| Name-based category-review flags                             | 17                                                |
| Provider/model fees                                          | $0; infrastructure unmeasured                     |
| Coverage                                                     | Partial; OSM failures remain visible              |

These are **17 source-backed candidates, not 17 verified CBD retailers**. Examples include CBD American Shaman, CBD Emporium, Hempire Xtractz CBD and The Vapery + CBD. The list also contains `CoinFlip Bitcoin ATM - Hempire Xtractz CBD (Las Vegas)`, an ATM listing mentioning a CBD retailer; it remains explicitly review-required rather than being represented as verified inventory or a proven independent retail store. Shared-address/entity ambiguity is retained for review. Existing canonical categories are not overwritten merely because a subsequent CBD search matches a name.

The new task is visible at `/workspaces/dizzle/leads?jobId=56d50cdd-5b32-41b7-8b97-e196993e8e9a`. Full source runs, original categories/raw observations, category match basis, review flags, job/location associations and audit events persist in the local database. The ignored `artifacts/vegas-cbd-recheck.json` contains both the original summary and corrected job/results. No paid search, contact enrichment provider, email/text/call/postcard or campaign was activated.

Verification: 112 unit/native/integration tests passed; one infrastructure test skipped. Eight browser scenarios passed, followed by a separate passing assertion that waits for the results-page navigation before checking zero-match coverage messaging. Type checking, lint, formatting, fresh migration validation and production build passed. The browser harness now uses a per-run database and API-readiness endpoint, avoiding stale Windows ownership locks and previously saved settings across test runs. External PostgreSQL/PostGIS/Redis validation remains unexecuted.

## Unified lead discovery and enrichment - November 21, 2026

Validation used the normal local application through its authenticated UI/API. No second process opened its portable database. Before and after: **172 real canonical locations and eight labeled examples**. Existing tasks, contacts and source observations were retained.

At **5:11:44 PM Pacific**, the UI submitted `Vegas CBD - unified research validation`, discovery ID `c2f6cfad-9f8e-486d-8848-41346c171637`. Default Discovery + Full Enrichment was asserted; city Las Vegas/NV, CBD stores, Overture alone, five records, eight logical adapter operations maximum. Research: all five identity/contact goals, website and syntax/MX checks, phone formatting and customer exclusion, five-location cap, two per batch, four website pages per location, 80 total research operations, $0 provider budget. The test browser closed immediately after the single Start Search response.

Overture release `2026-11-18.0` returned five candidates in four logical adapter operations; all five matched existing canonical locations, with **zero new locations**. Fifteen source rows were rejected by the bounded filters. The record cap stopped coverage early; this was not an exhaustive Las Vegas search. All five retain CBD category-review evidence, which does not verify inventory or business eligibility.

Parent `2ce27b74-a861-41d1-b89c-de88e212a2d3` automatically created three existing-worker enrichment batches (2/2/1 locations), finished at **5:12:47 PM Pacific** and entered **awaiting_review**. All five locations were processed; four website attempts had failures/blocks and one lacked a URL. Enrichment used **seven counted website/DNS operations**, including one bounded render attempt, with **zero usable contact pages**. Discovery operations are separate; DuckDB's internal HTTP ranges are not measured by these counts.

| Business            | Published website                | Actual research outcome                                             | Retained email candidate                            |
| ------------------- | -------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| CBD American Shaman | `https://topcbdlasvegas.com/`    | DNS ENOTFOUND; no page collected                                    | None                                                |
| Cron Cbd Dispensary | None                             | Website unavailable; no website call                                | None                                                |
| Luxx Hemp           | `https://www.vegaslovescbd.com/` | DNS ENOTFOUND; no page collected                                    | `info@luxxhemp.com` (existing; MX lookup DNS error) |
| On Duty Cbd Vegas   | `http://www.ondutycbdvegas.com/` | HTTPS robots 200; rendering stopped at unreviewed cross-domain move | None                                                |
| Tropical Hemp'd     | `http://www.tropicalhempd.com/`  | DNS ENOTFOUND; no page collected                                    | `tropicalhempd@gmail.com` (existing; MX present)    |

**New unique emails: 0. Owners/managers/buyers identified: 0. Person-associated emails: 0. Deliverable person emails: 0.** Three sample locations still lack an email candidate. The two retained emails came from existing Overture observations, not new website findings. Neither meets the configured supported-business-email confidence threshold; neither is a verified mailbox or purchasing contact. Both deliverabilities remain unknown. A policy page is not counted as usable contact content.

Website/DNS checks were the available configured stages. Identity, licensing and directory were reported unconfigured. Live search and commercial transports remained disabled. No alternate domain, CAPTCHA bypass, social scrape, paid provider or outreach was used to obtain missing results. Source observations, page diagnostics, contact evidence, role/association confidence and field-level gaps persist. This pilot exposed and led to regression fixes for missing-website configuration reporting and partial/failed stage counts; historical evidence remains unchanged.

Backfill `d9a77504-ebd2-47cf-beb9-c0978e9aa3a0`, `Vegas CBD - existing lead reuse validation`, selected the same five locations with identical research settings. It reused **all five existing child jobs**, created **zero additional batches**, and made **zero new provider requests**. It also ended awaiting review. Total research batches remained three. Provider/model fees were **$0**; infrastructure cost is unmeasured.

Ignored artifacts: `.data/unified-work/live-before.json`, `live-job.json`, `live-parent.json`, `live-detail.json`, `backfill-job.json`, `artifacts/unified-live-report.json`, and `artifacts/unified-live-search.png`. The JSON report is a captured validation snapshot, not a live dashboard or an unlimited data export. Re-running the pilot script creates a new public search; it is not needed to inspect results.

External infrastructure probes again found no docker, psql or redis-server; loopback PostgreSQL/Redis connections were refused. PostgreSQL/PostGIS migrations, non-superuser RLS, distributed parent/child locks and races, BullMQ restart/retry/outbox persistence and Redis outage recovery remain **unexecuted**. Portable persistence/transaction/race tests validate local behavior separately. No production-distributed guarantee is inferred.

Final unified-workflow verification: **127 tests passed, one external infrastructure test skipped; all nine browser scenarios passed**. Type checking, lint, formatting, clean migrations/seed/replay (61 common tables) and production build passed. One browser run overlapping a local app restart timed out during navigation; the complete stable rerun passed without retries. The updated normal app remained runnable, and five saved real research rows plus the dashboard were checked on desktop and mobile with no horizontal page overflow.

## Contact recovery pilot - November 21 Pacific / November 22 UTC, 2026

[Contact recovery results](CONTACT_RECOVERY.md) records the latest bounded fifteen-business Vegas/Charlotte pilot: one supplied-then-automatically-validated website correction, zero new emails/owners/buyers/person emails, ten still lacking email, 52 research operations plus two public-import operations, $0 provider/model fees. The twenty imported Colorado license records are historical (publisher January 14, 2025; sampled terms expired). Final source/attempt counts, false asset candidates, remaining review needs and external infrastructure omissions are documented there. The prior baseline and all historical outcomes below/above remain retained.

## Live research/state-source extension - November 22, 2026

[LIVE_RESEARCH.md](LIVE_RESEARCH.md) records the current actual outcomes: a reproducible 25-NV/25-NC fifty-store baseline is prepared, but the metered research pilot is **BLOCKED BY CONFIG** by the user's choice while both keys are absent. No metered request ran and new-contact/recovery rates were not measured. The independent live Nevada importer read the official November 9 PDF (3,457 rows), imported fifty records in an isolated DB and found three strict source-name/address matches in the sampled Nevada set. Provider/model fees were zero; compute cost unmeasured. No canonical website/contact change or live NC import occurred. Detailed provenance, source checksum, fixture/live distinctions and remaining infrastructure gaps are in that report.
