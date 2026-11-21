# Source-access audit

Inspected on November 21, 2026. No nationwide extraction or paid contact database access was performed.

## SmokeShops.com — blocked

The `www` hostname could not be retrieved. The canonical [homepage](https://smokeshops.com/) and [robots.txt](https://smokeshops.com/robots.txt) returned HTTP 200 during the small access audit. The canonical homepage identifies a smoke/vape/hemp/cannabis directory. This alone does not establish public contact availability or reuse permission.

Relevant robots directives explicitly name `ChatGPT-User` and `GPTBot` with `Disallow: /`. The file also has a generic agent rule; it does not negate the explicit named-agent exclusions. The implementation does not change identity to evade those exclusions. Further profile/directory/terms navigation was stopped and automated collection remains disabled. State/city navigation, pagination, individual listing fields, listing emails, and intended reuse terms are **not verified**. No Playwright/Crawlee collector is activated, and no paid SmokeShops.com database was used.

The Sources API rejects enablement while access remains unverified. A future authorized collector needs a fresh access/terms review, an honest application identity, per-domain pacing, safe browser network routing, bounded navigation, and durable URL/cursor checkpoints. This is a blocked source, not fabricated scraped data.

## Overture Maps — permitted public dataset, live validated

The [Places guide](https://docs.overturemaps.org/guides/places/), [v2 schema](https://docs.overturemaps.org/schema/reference/places/place/), [release history](https://docs.overturemaps.org/release-calendar/), and [STAC catalog](https://stac.overturemaps.org/catalog.json) were inspected. The catalog selected `2026-11-18.0` with schema v2.0.0. The current schema uses `taxonomy`/`basic_category`; the old `categories` property was removed in September 2026.

The [Places collection](https://stac.overturemaps.org/2026-11-18.0/places/place/collection.json) exposes dated STAC items with geographic bounds and public AWS/Azure GeoParquet asset URLs. The reader chooses intersecting assets and bounded rows rather than downloading country-wide data. Public data does not require paid API credentials. Per-provider metadata and applicable [license/attribution requirements](https://docs.overturemaps.org/attribution/) are retained; the application does not replace them with a blanket ownership claim.

Observed published columns include identity, point geometry, name, address components, taxonomy, basic category, websites, phones, emails, socials, operating status, existence confidence, and upstream source metadata. Optional values may be missing. A dataset's existence confidence is not owner identity or email verification. The live sample's actual completeness is recorded in LIVE_VALIDATION.md.

## OpenStreetMap — adapter implemented; endpoint degraded in live evaluation

The implementation uses [Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html), not the editing API or public Nominatim. Public Overpass is a shared service with resource/usage limits and should not be used as an unrestricted production application backend. Public mode is limited to local scope and bounded manual evaluations; production/state/nationwide use requires a dedicated approved endpoint. HTTPS destination validation still rejects private networks.

Queries request relevant `shop` classifications and only use supplied OSM tags: name, addr fields, geometry/center, phone/contact:phone, website/contact:website, email/contact:email, and available socials. Node/way/relation IDs and ODbL attribution are retained. [OSM copyright/licensing](https://www.openstreetmap.org/copyright) applies, including possible share-alike requirements for derivative databases.

The bounded Charlotte live attempt returned HTTP 502 after limited retries; zero OSM businesses were collected. Parsing and end-to-end ingestion are verified with controlled fixtures, not presented as successful live OSM extraction. The application exposes source errors and permits another enabled source to continue.

## Census geography — live validated

[Census TIGERweb](https://tigerweb.geo.census.gov/) provides the actual legal/statistical polygons. Layer IDs are discovered from [current service metadata](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer), then queried by state FIPS and an unambiguous place/county name, or ZIP/ZCTA code. Charlotte's GEOID is `3712000`; San Diego's is `0666000`. All fifty state FIPS codes are supported. Results cache for seven days and are snapshotted with their source URL/time per job.

ZIP searches use [Census ZCTAs](https://www.census.gov/programs-surveys/geography/guidance/geo-areas/zctas.html), which are statistical approximations rather than USPS delivery boundaries. Radius searches explicitly use the selected Census place's internal point. Neither choice supplies missing business address fields.
