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
