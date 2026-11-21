# Phase 3 request

PROJECT: BUSINESSOS / DIZZLE LEAD ENGINE
PHASE 3: CONTACT ENRICHMENT AND OWNER RESEARCH

REPOSITORY:
D:\harness-agents

BASELINE:
Branch: feat/businessos-phase-2
Commit: 517ff12

IMPORTANT:
Phase 1 and Phase 2 are complete.

Do NOT rebuild the application.
Do NOT replace working discovery functionality.
Do NOT alter existing CRM or invoice logic.

GOAL:

Build a nationwide, multi-source contact
enrichment system that takes discovered
businesses and researches their:

- Business email addresses
- Owner names
- Owner business emails
- General managers
- Purchasing managers / buyers
- Business phone numbers
- Website information
- Public social profiles
- Relevant source evidence

The system must work for businesses in
all 50 U.S. states.

No chatbot interface.

Use the existing dropdown/selectors,
lead tables, job controls and
BusinessOS agent architecture.

========================================

1. INSPECT THE EXISTING IMPLEMENTATION
   \========================================

Read:

AGENTS.md
CLAUDE.md
README.md
docs/ARCHITECTURE.md
docs/DATA_MODEL.md
docs/PHASE_STATUS.md
docs/LIVE_VALIDATION.md
docs/SOURCE_ACCESS_AUDIT.md
docs/NEXT_DEVELOPMENT_PROMPT.md

Inspect actual code and migrations.

Preserve the existing uncommitted
next-env.d.ts change.

Create a Phase 3 feature branch.

Current live evidence:

- 27 real Charlotte locations collected
- 16 available websites
- 4 unverified emails
- Repeat discovery inserted zero duplicates
- OSM had an HTTP 502 failure
- SmokeShops.com access remains blocked

Do not misrepresent partial coverage
as complete geographic coverage.

Do not attempt to bypass the
SmokeShops.com restriction.

======================================== 2. BUILD A REUSABLE ENRICHMENT HARNESS
========================================

Extend the existing agent/tool framework.

Create an Enrichment Orchestrator that
assigns tasks to specialized tools.

Agent responsibilities:

A. Website Research Agent
B. Search Research Agent
C. Business Identity Research Agent
D. Owner/Buyer Research Agent
E. Contact Verification Agent
F. Evidence and Confidence Evaluator

The agents should share existing
BusinessOS infrastructure.

Do not build separate, disconnected
agent frameworks.

Use deterministic workers for crawling,
parsing, API calls and database writes.

Use AI only when necessary for:

- Evaluating ambiguous evidence
- Extracting names and roles
- Matching contacts to businesses
- Research planning
- Reconciling conflicting information

All AI outputs must use validated
structured schemas.

======================================== 3. WEBSITE CONTACT RESEARCH
========================================

This is the FIRST active integration
to implement and test.

Use Playwright/Crawlee with fast HTML
parsing for non-JavaScript pages.

For each discovered business with
a valid website:

Check permitted public pages:

- Homepage
- Contact
- About
- Team
- Locations
- Wholesale
- Partnerships
- Privacy Policy
- Terms
- Relevant public business PDFs

Discover linked pages intelligently.

Prioritize contact-related pages.

Extract:

- Email addresses
- mailto links
- Published business Gmail addresses
- Published domain email addresses
- Contact phone numbers
- Public names and job titles
- Relevant social profile URLs
- Structured data / JSON-LD
- Business contact information

Store:

- Original email text
- Normalized email
- Exact source URL
- Source page title
- Extraction method
- Retrieval timestamp
- Associated business
- Associated person, if supported
- Evidence confidence

IMPORTANT:

A Gmail address can be a legitimate
store email.

Do not exclude consumer webmail
domains from extraction.

However, do not assume a store email
belongs to the owner.

Distinguish:

- Generic business email
- Named person business email
- Unconfirmed email association
- Third-party email

Do not associate web developer,
website host, privacy software,
or shipping-provider addresses with
the store.

SECURITY:

- Respect permitted crawling rules
- No authentication bypass
- No CAPTCHA bypass
- No paywall bypass
- SSRF protection
- Block private/internal IP targets
- Validate redirects and DNS resolution
- Restrict crawl depth
- Restrict page counts
- Restrict domains
- Limit request concurrency
- Limit maximum response size
- Set timeouts
- Implement job cancellation

Never allow arbitrary discovered URLs
to reach internal network services.

======================================== 4. PUBLIC SEARCH ENGINE RESEARCH
========================================

Build an optional research adapter for:

- SerpApi or equivalent permitted API

The search process should use:

- Exact store name
- Store name + city/state
- Store phone
- Store website/domain
- Known legal business name
- Known owner/manager name

Research:

- Published business emails
- Owner names
- Manager names
- Purchasing contacts
- Business websites
- Public directory profiles
- Relevant publicly indexed pages

Save supporting source URLs.

Do not accept search snippets alone
as proof of identity.

Retrieve supporting public pages
where access is permitted.

Do not scrape search engines directly
when doing so violates their terms.

Keep this integration disabled
until configured.

======================================== 5. BUSINESS IDENTITY RESEARCH
========================================

Create modular provider interfaces for:

- Openmart
- OpenCorporates
- State business registries
- State tobacco/vape licensing lists
- Other permitted business directories

This architecture must support all
50 states.

Different states may require different
data access methods.

Do not assume all registries contain
owner information or emails.

Do not scrape restricted government
interfaces.

Use permitted APIs, bulk datasets,
or licensed access as appropriate.

Potential evidence includes:

- Legal entity name
- Officers
- Managers
- Registered business address
- Business owners, when documented
- Public business contact information

A registered agent is NOT automatically
the owner or purchasing manager.

Create explicit confidence rules.

======================================== 6. COMMERCIAL CONTACT ENRICHMENT
========================================

Design provider adapters for:

1. Openmart
2. Data Axle / Salesgenie
3. Clay
4. FullEnrich
5. Apollo
6. People Data Labs
7. Hunter
8. RocketReach

Do not activate all providers.

Implement interfaces and mock adapters
first.

Live paid integrations require:

- Configured API credentials
- Explicit provider enablement
- Spending approval
- Request limits
- Usage accounting

Build a configurable waterfall:

1. Existing contact data
2. Website research
3. Public search research
4. Business identity research
5. Openmart, when enabled
6. Data Axle, when enabled
7. Clay or FullEnrich, when enabled
8. Additional targeted providers

Do not duplicate paid requests.

Track which providers actually
contribute new useful information.

Finding a generic store email must
not automatically stop owner research.

Each missing field must have its own
research completion state.

======================================== 7. EMAIL AND PHONE VERIFICATION
========================================

Build a configurable verification layer.

Email:

- Syntax checks
- Domain validation
- MX record checks
- Optional verification provider
- Deliverability status
- Verification timestamp

Distinguish deliverability from proof
that an email belongs to a person.

Do not label an email "owner verified"
only because an API says deliverable.

Phone:

- E.164 normalization
- Phone validation
- Landline / mobile / VoIP / unknown
- Optional provider lookup

Phone type does not establish consent
for marketing calls or messages.

Paid verification APIs should remain
disabled until explicitly configured.

======================================== 8. CONTACT MATCHING AND CONFIDENCE
========================================

Separate:

A. Business identity confidence
B. Person-to-business association
C. Contact-to-person association
D. Email deliverability

Never collapse these into one
unsupported certainty claim.

Example:

A store email found on its official
contact page may be highly reliable
as a business inbox.

It is NOT automatically a confirmed
owner email.

Create contact classifications:

- Confirmed owner/buyer business email
- Likely owner/buyer business email
- Verified generic business email
- Unverified business email
- Owner identified, email missing
- Research exhausted
- Conflicting evidence

Store provenance for every claim.

Allow multiple emails per business
and multiple contacts per location.

======================================== 9. ENRICHMENT JOB PROCESSING
========================================

Extend the existing persistent
background job system.

The user should be able to select:

- Enrich all leads in a search
- Enrich selected leads
- Enrich missing contacts
- Retry failed enrichment
- Research owners only
- Verify existing emails only

Job states:

- Pending
- Running
- Paused
- Completed
- Partially completed
- Failed
- Cancelled
- Research exhausted

Support:

- Resume after interruption
- Safe retries
- Idempotent processing
- Provider caching
- Per-lead limits
- Per-job limits
- Progress reporting
- Structured errors

Do not run duplicate paid lookups
for the same unchanged contact.

Prevent concurrent jobs from causing
duplicate enrichment records.

======================================== 10. USER INTERFACE
========================================

Add an Enrichment page under Dizzle.

The page must include:

SUMMARY CARDS:

- Total businesses
- Businesses with emails
- Businesses with owner names
- Businesses with buyer contacts
- Verified owner emails
- Missing emails
- Research exhausted
- Enrichment costs

CONTACT TABLE:

Columns:

- Store
- City/state
- Owner
- Purchasing contact
- Store email
- Owner/buyer email
- Phone
- Phone type
- Contact confidence
- Email verification
- Sources checked
- Enrichment status
- Last researched
- Actions

FILTERS:

- State
- City
- Business type
- Has website
- Has store email
- Has owner email
- Has verified email
- Missing owner
- Missing buyer
- Research exhausted
- Source/provider
- Confidence level

BUTTONS:

- Enrich Selected
- Enrich Missing
- Find Owner
- Verify Emails
- Retry Failed
- Export CSV

NO AI CHAT INTERFACE.

AI should operate internally when an
enrichment action is triggered.

======================================== 11. LEAD DETAIL PAGE
========================================

Add or extend a detailed contact view.

Display:

BUSINESS:

- Name
- Address
- Category
- Website
- Source history

PEOPLE:

- Owner
- Managers
- Purchasing contacts
- Names and roles
- Confidence and evidence

CONTACT METHODS:

- Store emails
- Person-associated business emails
- Phone numbers
- Phone classification
- Public contact forms

RESEARCH:

- Sources attempted
- Evidence links
- Provider results
- Last verified dates
- Enrichment costs
- Conflicting information

Allow manual review, corrections
and contact association changes.

Maintain an audit trail.

======================================== 12. RESEARCH EXHAUSTION LOGIC
========================================

For each missing field, track:

- Providers already searched
- Provider result
- Last attempt
- Retry eligibility
- Cost
- Remaining permitted providers
- Whether budget is exhausted

Do not repeatedly call the same
providers when nothing has changed.

Mark a contact field as exhausted
only after all configured permitted
sources have been attempted or its
budget limit has been reached.

Unresolved leads should be eligible
for a sales-rep research queue later.

======================================== 13. TESTING
========================================

Preserve all 50 existing tests and
5 browser tests.

Add tests for:

- Public Gmail extraction
- Domain email extraction
- mailto links
- JSON-LD extraction
- Contact page discovery
- Duplicate email handling
- Third-party email exclusion
- Owner vs generic inbox classification
- Conflicting owner identities
- Source provenance
- SSRF prevention
- Restricted URLs
- Rate limits
- Provider timeout/failure
- Paid provider budget limits
- Interrupted job recovery
- Idempotent enrichment
- Human review handling

Use controlled fixtures for automated
tests rather than external websites.

======================================== 14. LIVE VALIDATION
========================================

Run a bounded real-world enrichment test
using the existing 27 Charlotte locations.

Prioritize the 16 businesses with websites.

Only crawl websites where permitted.

Research the existing 4 unverified emails.

Measure:

- Websites successfully researched
- New unique business emails found
- Existing emails confirmed or rejected
- Owner names discovered
- Buyer names discovered
- Owner/buyer email associations supported
- Businesses still missing emails
- Source failures
- Actual costs

Report actual measured results.

Do not invent success percentages
or claim that every business has an email.

A second-state test should verify that
enrichment is not North Carolina-specific.

======================================== 15. IMPORTANT SCOPE LIMITS
========================================

DO NOT:

- Send emails
- Send SMS
- Make calls
- Generate AI voice calls
- Order postcards
- Automatically enroll campaigns
- Modify customer invoice records
- Alter Zoho/ShipStation integrations
- Bypass blocked discovery sources
- Activate paid providers without approval

This phase is CONTACT RESEARCH ONLY.

Do not let the unavailable external
PostgreSQL/Redis infrastructure prevent
all local development.

However, do not claim production-scale
worker safety until that infrastructure
has actually been tested.

======================================== 16. DELIVERABLES
========================================

Update documentation:

- ARCHITECTURE.md
- DATA_MODEL.md
- PHASE_STATUS.md
- PROVIDER_INTEGRATIONS.md
- LIVE_VALIDATION.md
- NEXT_DEVELOPMENT_PROMPT.md

Implement the actual Phase 3 features.

Run:

- Unit tests
- Integration tests
- Browser tests
- Type checking
- Linting
- Formatting
- Migration validation
- Production build

Commit changes on the Phase 3 branch.

FINAL REPORT:

1. Features implemented
2. Features mocked
3. Real sources integrated
4. Number of businesses researched
5. New contacts discovered
6. Verified vs unverified emails
7. Owner/buyer information found
8. Failed or restricted sources
9. Test results
10. Known limitations
11. Recommended next development phase

IMPORTANT:

Do not stop at architecture planning.

Implement the website research crawler,
persistent enrichment jobs, evidence
tracking, contact database and enrichment
interface as the first working increment.

Add optional commercial provider
infrastructure without activating paid
integrations.

Keep the application functional throughout.
