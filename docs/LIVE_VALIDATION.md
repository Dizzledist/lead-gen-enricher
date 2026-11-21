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

## Phase 3 public contact research ? November 21, 2026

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

- `admin1@greenlifeclt.com` ? [Greenlife terms and conditions](https://www.greenlifeclt.com/terms-and-conditions/), business association; MX present, deliverability unknown.
- `support@kurevapes.com` ? [Kure terms](https://kurevapes.com/terms-conditions/), business association; MX present, deliverability unknown.
- `guestservices@kuresociety.com` ? [Kure contact page](https://kurevapes.com/contact/), **unconfirmed association** to the selected business because the email domain differs; MX present, deliverability unknown.

Kure has two distinct Charlotte locations. The same corporate addresses were observed for each location; three unique new addresses do not mean three people or five distinct contacts. No owner, buyer, purchasing authority, location-specific inbox or outreach consent was inferred.

The four original emails (`info@calivapors.com`, `marketing@highlifesmoke.com`, `sales@mccranies.com`, `smokesnstuffmobile@gmail.com`) passed syntax/MX checks, including Gmail. They remain published discovery addresses, not verified mailboxes or person-associated contacts. No address was rejected solely for using webmail.

Final-batch source outcomes: cross-domain moves were declined for Crowntown (two locations), Kanna and Smokes N' Stuff; explicit robots denied Be a Happy Camper; access challenges stopped Blue Flowers, McCranie's, Infinity's End and Cali Vapors. Greenlife yielded a public terms email but a later page challenge kept its research partial. Apotheca exceeded the 2 MB response cap. Lifted Charlotte failed DNS. High Life and thehappycamper.co returned insufficient HTML and need review. Kure's two locations yielded public contact/terms data and stopped at the five-page cap. Restrictions and caps were not bypassed.

The initial development pass retrieved two sparse pages as HTTP successes; the final parser correctly labels those as insufficient HTML. They are excluded from the final usable-page count. The final report is `artifacts/live-enrichment-report.json` (ignored); current-batch pages, all claims, original values, policy evidence, DNS outcomes and audit trails persist in the isolated database. Minor later extraction additions (visible phone and reverse-order explicit role syntax) were fixture tested, not used to claim additional live discoveries.

Second-state validation uses an EXAMPLE San Diego, California record through the same job, parser, contact persistence and review path. It found controlled fixture roles/emails and retained conflicting-owner review. This establishes state-independent execution, **not live California contact discovery**. All 50 state capability entries exist; no registry transport or nationwide crawl was run.

Full PostgreSQL/PostGIS/Redis/BullMQ failure and race tests remain skipped/unverified locally. Portable claims and recovery tests do not establish distributed production safety.
