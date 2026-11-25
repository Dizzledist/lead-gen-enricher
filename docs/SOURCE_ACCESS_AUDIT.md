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

## Phase 3 website access audit

The website integration uses the Robots Exclusion Protocol as defined by [RFC 9309](https://www.rfc-editor.org/rfc/rfc9309.html). Crawlee's [BasicCrawler](https://crawlee.dev/js/api/basic-crawler/class/BasicCrawler) orchestrates deterministic requests; transport/DNS/redirect checks remain in application code. Public search API planning references [SerpApi's API contract](https://serpapi.com/search-api); it is not a live integration.

Before contact ingestion, each website's public robots file and discovered linked terms are inspected. Rules for BusinessOSResearch, ChatGPT-User and GPTBot are all honored. Same-domain robots redirects (including www aliases) are validated; cross-domain changes require separate review. Network/server/permission failures deny research. A robots 404/410 is recorded as absent; it is not an authorization claim for restricted content. Terms screening stops on detected automated-access prohibitions; unclear interpretation remains a human review/coverage limitation.

The bounded Charlotte sample read permitted public Kure contact/terms and Greenlife terms pages. Exact claim URLs and limitations are in LIVE_VALIDATION.md. Corporate contact pages do not prove a person or purchasing relationship with a particular location. Other sources produced cross-domain redirects, explicit robots blocks, access challenges, DNS failure, response caps or insufficient HTML. No login, age gate, CAPTCHA, paywall, challenge or explicit source restriction was bypassed. No public search engine or state registry was scraped.

SmokeShops.com remains explicitly denied in the website URL boundary as well as discovery configuration. User-facing source settings, environment variables and third-party links cannot reactivate it.

## Phase 4 access review - November 21, 2026

[NC SOS data subscriptions](https://www.sosnc.gov/online_services/data_subscriptions/about_the_data) describes licensed CSV subscription delivery. The source catalog records that reviewed mode, rather than asserting an unauthenticated owner-search API. No subscription was purchased or registry data downloaded. Other state registration/licensing entries remain unreviewed with API/download availability unknown. They are metadata, not collected data.

[BBB terms of use](https://www.bbb.org/terms-of-use) restrict automated aggregation; no BBB scraping or import occurred. Public business directories/chambers/announcements require independently reviewed permission or a licensed export. Facebook/Instagram adapters accept authorized export/API-derived imports only and have no scraper. [SerpApi's API](https://serpapi.com/search-api) and [organic-results contract](https://serpapi.com/organic-results) informed the disabled search adapter. No live paid search or search-engine scraping occurred.

The website transport now permits bounded rendering of sparse public HTML using [Playwright routing](https://playwright.dev/docs/network). Browser subrequests pass the same pinned HTTPS, robots and same-host restrictions; service workers, sockets and unbounded network navigation are blocked. Auth, paywalls, age gates, CAPTCHA challenges, named-agent robots exclusions and explicit blocks still stop collection. Passive reCAPTCHA privacy notices on otherwise public pages are no longer classified as an actual challenge. No form was submitted to improve coverage.

In the bounded rerun, Blue Flowers, McCranie's, Infinity's End and Cali Vapors yielded public pages after that classifier correction. Two sparse sites were rendered and both cross-domain JavaScript moves were stopped. A search-index lead suggesting an owner on [a Greenlife article](https://www.greenlifeclt.com/take-a-tour-of-our-charlotte-hemp-store/) was checked through the same website transport: robots was read, the article returned an access challenge, and work stopped. No identity was imported or counted from the snippet. See LIVE_VALIDATION.md for all 16 website outcomes and remaining gaps.

## Contact recovery access review - November 22, 2026

Reviewed [Colorado Tobacco Licenses](https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds), its [metadata](https://data.colorado.gov/api/views/ejz2-rwds.json) and separately published [SODA API](https://data.colorado.gov/resource/ejz2-rwds.json). Metadata actually returned `PUBLIC_DOMAIN`. A two-row schema probe and a bounded twenty-row import succeeded. These records are historical: publisher data timestamp January 14, 2025 and all twenty sampled terms expired. No claim of a current valid license, ownership or buying authority follows. State agency/other portal 403 responses were not bypassed; only the separately permitted API was used. The importer stops if license metadata changes. Other states require separate review.

[SerpApi API](https://serpapi.com/search-api) and [legal terms](https://serpapi.com/legal) were reviewed for disabled integration preparation. No key was available, no paid request was made and no search-engine scraper was built. [Overpass public-instance usage guidance](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) still limits this deployment to bounded local evaluation. HTTP 502/retries remain source failures, never successful empty results; no mirror hopping occurred.

An interactive search identified [Smokes N' Stuff's public website](https://smokesnstuffnc.com/). The app independently fetched permitted supporting pages and matched name, Charlotte and 2839 Eastway Drive before applying the website correction. A different published phone was retained as evidence without overwriting the old source phone. No new email/owner/buyer was found. Kanna/BBB snippets were not imported as ownership proof; BBB restrictions remain in force. Robots/access blocks and dead/parked domains stayed unresolved. No login, CAPTCHA, age gate, paywall or explicit blocking was evaded.

## Live research source review - November 22, 2026

Actual [Nevada Taxation index](https://tax.nv.gov/tax-types/cigarette-other-tobacco-products-tax/), [PDF](https://tax.nv.gov/wp-content/uploads/2025/11/Tobacco-Retail-Accounts-1.pdf), `/robots.txt` and [state privacy policy](https://www.nv.gov/privacy-policy) were reviewed. Robots explicitly allows public uploads. The policy describes public-information access and accuracy limits; no blanket open-data license is asserted. Only the publisher-linked same-host document is fetched. A bounded actual adapter read used robots/index/PDF; no restricted tax/entity interface or alternate access route. PDF header/date is November 9, 2026 despite its older URL directory.

[NCDOR tobacco information](https://www.ncdor.gov/taxes-forms/tobacco-tax) was read; its robots excludes search/admin/login paths. NC SOS reports returned HTTP 403 and bulk use is directed to authorized [data subscriptions](https://www.sosnc.gov/online_services/data_subscriptions/about_the_data). No subscription was purchased, restricted interface bypassed or actual NC file imported. New source-specific file adapters require original official URLs, permission/license attestation, publication dates and actual address-state mapping.

SerpApi's official search/account contracts and Openmart's official client/auth/task documentation informed the implementations. No real provider credential, account probe or metered lookup was available/run. Keys cannot activate paid use without deliberate enablement, checked quota and bounded approval. Search-index hits cannot grant crawl permission: BBB/Facebook/Instagram/LinkedIn automated page collection is explicitly stopped; permitted imports are separate. SmokeShops.com remains denied. Robots, terms, authentication, CAPTCHA, age gates and explicit blocks are never overridden by a correction or approval.

## Approved five-lead SerpApi pilot - November 25, 2026

The user authorized ten searches on five existing Las Vegas locations. Current [terms](https://serpapi.com/legal), [pricing](https://serpapi.com/pricing) and API/account documentation were reviewed; the actual account was Free Plan, $0 monthly price, with 249 credits available. Ten successful searches reduced quota to 239; there was no purchase or renewal action. Supporting pages still stopped at robots/terms, denied profile access, unreviewed redirects and failed sites. A third-party directory was incorrectly accepted as a website, then rolled back and explicitly queued for review. Search candidates now require separate official-site review. Cached follow-up did not spend another search credit. No new supported contacts or official-site recoveries are claimed. See SERPAPI_PILOT.md.
