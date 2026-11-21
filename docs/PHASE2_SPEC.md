PROJECT: BUSINESSOS / DIZZLE LEAD ENGINE
PHASE 2: REAL BUSINESS DISCOVERY

REPOSITORY:
D:\harness-agents

CURRENT BASELINE:
Branch: feat/businessos-phase-1
Commit: b141206

Phase 1 has been implemented and tested.

DO NOT recreate the project or replace
the working Phase 1 implementation.

OBJECTIVE:

Replace the mocked Lead Engine discovery
process with real, source-backed business
discovery while preserving the existing
BusinessOS architecture.

The application must support all 50 U.S.
states, with discovery controlled through
dropdowns, selectors, and buttons.

Do not add a chatbot or prompt-based search.

FIRST ACTION: REPOSITORY INSPECTION

Read:

- AGENTS.md
- CLAUDE.md
- README.md
- docs/ARCHITECTURE.md
- docs/DATA_MODEL.md
- docs/PHASE_STATUS.md
- docs/NEXT_DEVELOPMENT_PROMPT.md

Inspect the actual implementation.

Verify:

- Current branch and working tree
- Database implementation
- Existing job queue and workers
- Discovery adapter contracts
- Existing lead search UI
- Duplicate detection logic
- Test coverage

Use the existing implementation wherever
possible. Do not unnecessarily rewrite
working functionality.

Create a new feature branch from the
completed Phase 1 commit.

---

PART 1: INFRASTRUCTURE VALIDATION
------------------------------------------

Phase 1 currently uses a file-backed
embedded PostgreSQL-compatible database.

Docker/PostgreSQL/Redis infrastructure
tests have not been completed.

Inspect and determine:

1. How embedded database persistence works.
2. Whether concurrent workers are safe.
3. Whether production PostgreSQL migrations
   are compatible with the existing schema.
4. Whether BullMQ/Redis jobs are functional.
5. Whether worker restarts preserve job state.

If Docker is available, test PostgreSQL
and Redis through Docker Compose.

If Docker is unavailable:

- Preserve the working local demo.
- Do not block development unnecessarily.
- Document infrastructure limitations.
- Do not claim external infrastructure
  tests passed without executing them.
- Keep production adapters clearly separate
  from development fallbacks.

Do not perform destructive migrations.

---

PART 2: REAL DISCOVERY ADAPTERS
------------------------------------------

Implement a shared discovery adapter
interface supporting:

- Source identification
- Geography input
- Business category filters
- Pagination/cursors
- Normalized result records
- Provenance and source URLs
- Errors and availability
- Rate limiting
- Retries
- Job progress
- Cancellation
- Resume/checkpoint support

Every adapter must return results in a
common normalized format.

INITIAL DATA SOURCES:

A. SMOKESHOPS.COM PUBLIC DIRECTORY

Build a headless-browser integration
using Playwright and Crawlee.

Do NOT use the paid SmokeShops.com database.

Start with a source-access audit.

Inspect:

- robots.txt
- Applicable website terms
- Public directory navigation
- State and city directories
- Pagination
- Individual listing pages
- Publicly exposed data fields
- Access restrictions

Determine whether automated collection
and intended reuse are permitted.

Do not bypass authentication, CAPTCHAs,
paywalls, bot restrictions or access controls.

If permitted, implement:

1. Listing URL discovery
2. Public business profile extraction
3. Category and location filtering
4. Pagination handling
5. Duplicate listing URL prevention
6. Rate-limited processing
7. Persistent crawl checkpoints
8. Safe retry handling
9. Structured extraction results
10. Clear error reporting

Extract only actually available fields:

- Business name
- Business type
- Address
- City
- State
- ZIP
- Phone number
- Email if publicly available
- Website URL
- Listing ID
- Listing URL
- Source timestamp

Do not assume that emails offered in
the site's paid database are available
on its public pages.

If collection is restricted, document
the blocker and leave the adapter
disabled.

Never evade restrictions.

B. OVERTURE MAPS

Implement a real Overture Places adapter.

Use current documented release paths
and schema rather than assumptions.

Extract:

- Business identity
- Name
- Address
- Coordinates
- Taxonomy/category
- Website
- Phone
- Email if available
- Social profiles
- Operating status
- Source metadata

Use geographical filtering.

Support nationwide data partitioning
without loading the entire country into
application memory.

Use DuckDB or another efficient approach
where appropriate.

C. OPENSTREETMAP

Implement an OpenStreetMap adapter using
an appropriate API or extract.

Retrieve businesses classified as:

- Smoke shops
- Vape shops
- Tobacco shops
- Head shops
- Relevant specialty retail businesses

Capture available:

- Name
- Address
- Coordinates
- Phone
- Website
- Email/contact:email
- Social links
- Source ID

Respect OSM licensing, attribution,
API usage requirements and rate limits.

---

PART 3: NATIONWIDE GEOGRAPHY
------------------------------------------

All discovery adapters must accept the
existing normalized geographic search
configuration.

Support:

- All 50 states
- Individual states
- Multiple states
- Counties
- Cities
- ZIP codes
- Radius queries

Use real geographic boundaries rather
than unreliable text matching alone.

Use appropriate FIPS identifiers and
PostGIS geometry where possible.

A nationwide search must be split into
bounded jobs by state and smaller
geographic regions as necessary.

No duplicate geographic processing.

---

PART 4: DATA NORMALIZATION
------------------------------------------

Normalize discovered records.

Standardize:

- Business names
- Address components
- State abbreviations
- ZIP codes
- Phone numbers
- Website domains
- Email addresses
- Business categories
- Geographic coordinates

Keep both original and normalized values.

Preserve:

- Data source
- Source listing ID
- Original URL
- Date retrieved
- Raw extraction metadata
- Confidence/evidence

Do not invent missing fields.

---

PART 5: CROSS-SOURCE DEDUPLICATION
------------------------------------------

Implement duplicate detection across
SmokeShops.com, Overture and OSM.

Matching signals:

- Exact source IDs
- Normalized name + address
- Matching phone
- Matching website domain
- Geographic proximity
- Fuzzy name similarity

IMPORTANT:

The same business appearing in three
sources should result in one canonical
business location with three source
records attached.

Different locations of a chain should
remain separate locations.

Do not automatically merge records
when the match is uncertain.

Create a review queue for ambiguous
duplicate candidates.

Persist merge decisions and audit logs.

Do not delete original source evidence.

---

PART 6: REAL LEAD SEARCH EXECUTION
------------------------------------------

Connect the existing search form to
the real discovery adapters.

The user should be able to:

1. Select an area.
2. Select business types.
3. Choose enabled sources.
4. Click Start Search.
5. Watch actual job progress.
6. View discovered businesses.
7. See where each result came from.
8. Filter by source or category.
9. Export real records to CSV.
10. Pause, resume, cancel or retry.

Add a visible distinction between:

- Real discovered business
- Mock fixture
- Previously imported business
- Manually added business

Provide source-level job statistics:

- Source requests processed
- Listings discovered
- Records inserted
- Duplicate matches
- Records needing review
- Errors
- Elapsed time
- Estimated or actual cost

When a source is disabled or unavailable,
show its actual status.

Never report fabricated completion counts.

---

PART 7: SOURCE MANAGEMENT
------------------------------------------

Create or extend the Sources settings page.

For each provider show:

- Provider name
- Enabled/disabled
- Configured/not configured
- Source availability
- Last successful run
- Last error
- Number of businesses collected
- Request limits
- Source access notes

Provide admin controls to enable or
disable individual source adapters.

Do not execute paid API requests
without explicit configuration.

---

PART 8: SAFETY AND RELIABILITY
------------------------------------------

Implement:

- Per-source concurrency limits
- Per-domain request pacing
- Retries with exponential backoff
- Durable job checkpoints
- Request timeouts
- Idempotent imports
- Structured logs
- Source-specific error handling
- Safe outbound URL validation
- Private-network/SSRF protection
- Cancellation handling
- Bounded resource usage

Never allow crawlers to run without
reasonable request and resource limits.

Browser workers must not have unrestricted
access to internal applications or
sensitive credentials.

---

PART 9: TESTING
------------------------------------------

Preserve all existing Phase 1 tests.

Add:

UNIT TESTS:

- Source record normalization
- Category filtering
- Geography validation
- Duplicate matching
- URL normalization
- Email extraction
- Source adapter errors

INTEGRATION TESTS:

- Adapter to database ingestion
- Job progress persistence
- Worker restart and retry behavior
- Multiple sources returning one business
- Source failure without entire-job failure

E2E TESTS:

- Start a discovery job
- View result statuses
- Filter discovered leads
- Export CSV
- Pause/resume/cancel

Use controlled fixtures for automated
tests, not unreliable external websites.

Perform a small, bounded live extraction
only from sources that permit it.

For initial live testing, use Charlotte,
North Carolina.

Also validate that the geographic search
design supports at least one second state.

Do not initiate a nationwide crawl yet.

---

PART 10: OUT OF SCOPE
------------------------------------------

Do not implement yet:

- Openmart owner enrichment
- Clay enrichment
- Paid email verification
- Automated prospect emailing
- SMS
- AI calling
- Postcard fulfillment
- CRM sales pipeline changes

These belong to later phases.

---

DELIVERABLES
------------------------------------------

Update:

- docs/ARCHITECTURE.md
- docs/DATA_MODEL.md
- docs/PROVIDER_INTEGRATIONS.md
- docs/PHASE_STATUS.md
- docs/DECISIONS.md
- docs/NEXT_DEVELOPMENT_PROMPT.md

Document:

1. What was implemented
2. Which sources are working
3. Which sources are blocked
4. Actual public fields discovered
5. Live test results
6. Duplicate handling results
7. Infrastructure limitations
8. Tests executed
9. Outstanding issues
10. Recommended Phase 3 implementation

IMPLEMENTATION INSTRUCTIONS:

Proceed with actual implementation after
repository inspection.

Make reasonable decisions consistent
with the existing architecture.

Keep changes incremental and testable.

If one external source is restricted
or unavailable, continue developing
the other permitted adapters.

Do not stop the entire project because
a single provider fails.

Commit completed work to the feature
branch after verification.

The main objective is to make Dizzle
Lead Engine discover REAL businesses
using the existing dropdown interface,
persistent jobs, and database.
