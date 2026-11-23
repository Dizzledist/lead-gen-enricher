PROJECT: BUSINESSOS / DIZZLE LEAD ENGINE
NEXT PHASE: LIVE RESEARCH AND DATA COVERAGE

REPOSITORY:
D:\harness-agents

BASELINE:
Commit ccf20db
Branch feat/contact-recovery-review

MISSION:

Make Dizzle Lead Engine substantially more
effective at discovering actual business
contact information.

The existing discovery → deduplication →
enrichment → scoring workflow is operational.

The current weakness is that contact research
frequently returns no business emails,
owners, or purchasing managers.

We need functioning external research sources,
not additional disconnected mock interfaces.

Do not rebuild working modules.

========================================

1. REPOSITORY INSPECTION
   \========================================

Read:

- AGENTS.md
- CLAUDE.md
- README.md
- docs/ARCHITECTURE.md
- docs/PHASE_STATUS.md
- docs/LIVE_VALIDATION.md
- docs/PROVIDER_INTEGRATIONS.md
- docs/NEXT_DEVELOPMENT_PROMPT.md

Inspect the actual source code, job workers,
database models and existing provider adapters.

Create a new feature branch.

Preserve all existing uncommitted changes.

Before implementation, identify:

- Existing live search adapter
- Existing website resolver
- Existing enrichment orchestrator
- Existing identity research logic
- Existing source importers
- Existing provider cost controls

Extend these rather than duplicating them.

======================================== 2. ACTIVATE SEARCH ENGINE RESEARCH
========================================

PRIORITY: HIGHEST

Complete the existing SerpApi integration.

Implement a real HTTP API client that can
execute supported search requests.

Use server-side API credentials stored
securely in environment configuration.

Never expose API credentials to the browser.

Add admin settings:

- API configured
- Provider enabled
- Test Connection
- Remaining search quota
- Search usage
- Budget limit
- Last error

Do not enable live searches merely because
an API key exists.

Require deliberate admin enablement.

Support search strategies for:

BUSINESS WEBSITE:

- Store name + city/state
- Store name + street address
- Business name + website
- Business phone + store name

BUSINESS EMAIL:

- Store name + email
- Store name + contact
- Store name + Gmail
- Official website + email
- Store name + wholesale/contact

OWNER/BROKER/BUYER RESEARCH:

- Store name + owner
- Store name + manager
- Store name + purchasing manager
- Store name + buyer
- Store name + legal entity name

Generate searches programmatically based
on the selected business and missing fields.

Do not make repeated equivalent searches.

Save:

- Query
- Provider
- Result URLs
- Result titles
- Retrieved timestamps
- Search outcome
- Cost/quota consumption

Search results are candidate evidence,
not verified contact records.

Where permitted, fetch relevant public
result pages and extract supported facts.

Verify business identity before linking
a search result to a store.

Never assign an email based solely on
a matching name.

======================================== 3. AUTOMATIC WEBSITE RECOVERY
========================================

Connect search-engine research to the
existing website resolution system.

When a stored website:

- Returns a permanent error
- Has an outdated domain
- Redirects to an unrelated business
- Contains no usable content
- Cannot be accessed

Search for the legitimate official website
using the store name, address and phone.

Evaluate candidate domains using:

- Matching store name
- Matching physical address
- Matching phone number
- Matching business profiles
- Other independent supporting evidence

High-confidence matches may be proposed
for approval under existing correction rules.

Preserve manual overrides and protected
corrections.

Uncertain matches go to human review.

Approved corrections automatically
trigger targeted re-enrichment.

Do not bypass crawl restrictions.

======================================== 4. NEVADA BUSINESS AND LICENSE DATA
========================================

Implement a real Nevada source integration.

Start with official sources:

Nevada Department of Taxation:
https://tax.nv.gov/

Nevada Secretary of State:
https://www.nvsos.gov/

Research available:

- Tobacco retail license lists
- Business entity bulk reports
- Public state business registration data

Verify current availability, reuse rights,
publication dates and data access methods.

Use public downloadable datasets or
authorized APIs where appropriate.

Do not bypass restricted search interfaces.

Create a source-specific import adapter.

Capture:

- Source record ID
- Business/legal name
- Trade name when present
- Address
- City/state/ZIP
- Published license or record status
- Source URL
- Publication date
- Import timestamp

Match imported records against discovered
stores using reliable identity evidence.

Preserve the original source record.

An expired or historical record must not
be treated as an active current license.

Do not automatically classify every
tobacco retailer as a smoke shop.

Convenience stores, gas stations and other
retail categories need separate handling.

======================================== 5. NORTH CAROLINA BUSINESS DATA
========================================

Build a second state-source integration
using available official NC business data.

Potential sources:

North Carolina Secretary of State:
https://www.sosnc.gov/

North Carolina Department of Revenue:
https://www.ncdor.gov/

Verify which datasets are publicly
available for approved automated use.

Support:

- Legal entity identification
- Business name and DBA matching
- Public business addresses
- Public officers/managers when available
- Relevant retailer/license information

Do not assume all tobacco retailers
appear in one complete public dataset.

Do not infer purchasing authority from
a registered agent or business officer.

Maintain separate identity evidence.

The registry adapter architecture must
remain reusable across all 50 states.

======================================== 6. OWNER AND BUYER IDENTIFICATION
========================================

Improve existing owner research using
combined evidence from:

- Business websites
- Search-engine results
- Public company profiles
- Permitted business registries
- Publicly available professional records
- Other configured research sources

Support role classifications:

- Owner
- Co-owner
- General manager
- Store manager
- Purchasing manager
- Buyer
- Business officer
- Registered agent
- Unknown

Keep registered agents and business
officers separate from confirmed owners.

Never invent a person's role.

For each contact, save:

- Person name
- Role
- Associated business/location
- Source evidence
- Confidence
- Last checked

For each email, separately track:

- Email address
- Business association
- Person association
- Deliverability status
- Evidence source
- Verification timestamp

Do not confuse MX verification with
mailbox verification.

======================================== 7. COMMERCIAL ENRICHMENT PILOT PREPARATION
========================================

Preserve the existing optional provider
interfaces for:

- Openmart
- Data Axle
- Clay
- FullEnrich
- Other configured providers

Prioritize an actual Openmart integration
as the next optional paid provider.

Implement:

- Real API client
- Credential validation
- Normalized contact results
- Error handling
- Usage tracking
- Cost estimates
- Provider request caching
- Incremental result reporting

Do not run paid requests automatically.

Require:

1. Valid credentials
2. Explicit provider enablement
3. Configured spending limits
4. Explicit approval for the pilot

The first commercial test should measure
new verified or strongly supported contacts
that the public research process missed.

======================================== 8. INTEGRATE WITH EXISTING WORKFLOW
========================================

Do not create a separate research app.

When the user clicks Start Search with
Full Enrichment enabled:

1. Run discovery sources.
2. Deduplicate stores.
3. Determine missing fields.
4. Crawl available websites.
5. Search for missing official websites.
6. Research publicly indexed contacts.
7. Check configured public data sources.
8. Identify supported owners/managers.
9. Run approved commercial enrichment.
10. Verify available contact details.
11. Reconcile conflicting evidence.
12. Score lead and contact confidence.
13. Queue unresolved items for review.
14. Save results and research history.

All stages must use the existing durable
job system.

Provider failures must not terminate
all other research stages.

Never repeat unchanged paid lookups
without a valid reason.

======================================== 9. RESEARCH STATUS AND UI
========================================

Update the existing Enrichment dashboard.

Display:

- Businesses researched
- Valid websites
- Websites recovered
- Business emails found
- Owner names found
- Buyer names found
- Person-associated emails
- Email verification status
- Sources researched
- Sources not configured
- Failed research attempts
- Research cost
- Fields still unresolved

Add source-level metrics:

- API requests made
- Businesses researched
- New websites found
- New business emails found
- New owner/buyer contacts
- Contacts rejected as false matches
- Unique contributions
- Cost per new useful contact

Do not count duplicate provider results
as new contacts.

Keep all user actions accessible through
dropdowns, selectors and buttons.

No chatbot UI.

======================================== 10. CONTROLLED LIVE PILOT
========================================

Use existing unresolved business records.

Create a reproducible sample of 50 real
stores across Nevada and North Carolina,
if sufficient records are available.

Prefer businesses missing:

- A valid website
- A business email
- An owner identity
- A buyer contact

Before live API calls:

- Verify provider configuration
- Confirm source access permission
- Check quota and budget
- Ensure admin approval for metered use

If credentials are unavailable:

- Complete implementation and fixture tests
- Mark live validation BLOCKED BY CONFIG
- Do not fabricate provider results
- Do not claim the live pilot succeeded

Run research in bounded batches.

Measure:

1. Stores researched
2. Website recovery rate
3. New published business emails
4. New supported owner identities
5. New supported buyer identities
6. Verified person/email matches
7. Failed lookups
8. Incorrect matches
9. Source coverage
10. Total research costs

Compare against the previous zero-new-
email pilot baseline.

No artificial success metrics.

======================================== 11. POSTGRESQL / REDIS VALIDATION
========================================

Complete production infrastructure checks
if the services are available.

Test:

- PostgreSQL migrations
- PostGIS geographic queries
- Redis queue operations
- Concurrent workers
- Crash and restart recovery
- Idempotent retries
- Job cancellation
- Transaction safety

If unavailable, preserve the local
working environment and report the gap.

Do not claim production-ready operation
without real external infrastructure tests.

======================================== 12. TESTING AND ACCEPTANCE
========================================

Preserve all existing tests.

Add tests for:

- Search API responses
- Missing credentials
- Rate limits and budget exhaustion
- Duplicate searches
- Business/domain association
- False owner matches
- Website correction workflow
- Nevada licensing imports
- North Carolina public data matching
- Historical record handling
- Provider failures and retries
- Agent tool permissions
- Workspace isolation
- Contact provenance
- Duplicate-free research jobs

Run:

- Unit and integration tests
- Browser tests
- TypeScript checks
- Lint
- Formatting
- Migration validation
- Production build

======================================== 13. SCOPE RESTRICTIONS
========================================

Do not:

- Send prospecting emails
- Send SMS
- Initiate calls
- Send postcards
- Activate outbound campaigns
- Scrape blocked sources
- Purchase contact lists
- Run paid enrichment without approval
- Rebuild existing application modules

This is a CONTACT RESEARCH phase.

======================================== 14. FINAL DELIVERABLE
========================================

Implement the actual functionality.

Update project documentation and commit
to a new feature branch.

Report:

- Working live research integrations
- Providers requiring configuration
- Official datasets imported
- Website recovery results
- New contact results
- Supported owner/buyer identification
- Costs
- Remaining research gaps
- Infrastructure test status
- All automated test results
- Recommended next phase

IMPORTANT:

Do not stop after producing a plan.

Implement the real search integration,
public-data importers, website recovery
and end-to-end orchestration.

Do not present mocked providers as live.

The key success criterion is demonstrating
measurable improvement in real contact
recovery without false identities or
unsupported email associations.
