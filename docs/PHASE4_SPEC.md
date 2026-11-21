PROJECT: BUSINESSOS / DIZZLE LEAD ENGINE
PHASE 4: RESEARCH COVERAGE AND OWNER IDENTIFICATION

REPOSITORY:
D:\harness-agents

CURRENT BASELINE:
Branch: feat/businessos-phase-3
Commit: 3280a91

MISSION:

Expand the existing Dizzle Lead Engine into
a multi-source business contact research system.

The primary objective is to recover missing
business emails, identify owners and purchasing
decision-makers, and improve research coverage.

Build on the existing Phase 1-3 implementation.
Do not recreate or replace working functionality.

Continue using the shared BusinessOS agent
harness and existing UI.

All workflows must operate through dropdowns,
selectors, tables, buttons and saved settings.

NO CHATBOT OR PROMPT-BASED USER INTERFACE.

========================================

1. INSPECT THE EXISTING APPLICATION
   \========================================

Before implementing anything:

Read:

- AGENTS.md
- CLAUDE.md
- README.md
- docs/ARCHITECTURE.md
- docs/DATA_MODEL.md
- docs/PHASE_STATUS.md
- docs/LIVE_VALIDATION.md
- docs/SOURCE_ACCESS_AUDIT.md
- docs/NEXT_DEVELOPMENT_PROMPT.md

Inspect the real implementation.

Create a new Phase 4 feature branch.

Preserve the existing uncommitted
next-env.d.ts change.

Do not modify existing working features
unnecessarily.

CURRENT VERIFIED RESULTS:

Charlotte pilot:

- 27 businesses processed
- 16 websites attempted
- 3 yielded usable pages
- 3 new published email candidates
- 20 businesses still missing emails
- 0 supported owner/buyer identities
- 0 verified person/email associations

All four previously discovered email
domains passed MX checks, but mailbox
deliverability remains unverified.

Current tests:

- 77 tests passed
- 6 browser scenarios passed

External PostgreSQL/Redis infrastructure
testing remains incomplete.

======================================== 2. INVESTIGATE WEBSITE COVERAGE
========================================

Before adding new providers, identify why
13 of the 16 attempted websites did not
yield usable pages.

Create a detailed failure classification:

- DNS failure
- Connection timeout
- TLS/certificate failure
- HTTP error
- Redirect failure
- Robots restriction
- Access challenge
- JavaScript rendering issue
- Response size limit
- Invalid or stale website
- No useful contact content
- Other

For every website attempt, save:

- Original URL
- Final permitted URL
- Failure category
- HTTP status, if available
- Timestamp
- Retry eligibility
- Pages processed
- Contacts discovered

Improve the crawler using:

1. Lightweight HTTP parsing first.
2. Playwright rendering when necessary
   and permitted.
3. Valid public URL normalization.
4. Contact-page link discovery.
5. Bounded internal page navigation.
6. Safe redirect processing.
7. Per-domain rate limiting.
8. Retry only transient failures.
9. Per-site research checkpoints.
10. Structured error reporting.

Do NOT bypass robots exclusions,
CAPTCHAs, access restrictions or
authentication requirements.

Do not repeatedly retry blocked sites.

If a business website cannot be crawled,
continue with independent permitted
research sources.

======================================== 3. BUILD SEARCH ENGINE RESEARCH
========================================

Create a new Search Research Agent using
the existing BusinessOS agent harness.

Use deterministic search workers for
query construction and API calls.

Create an optional API adapter supporting
SerpApi or an equivalent search provider.

Do not initiate paid searches unless
the provider is enabled and approved.

Support automated search strategies:

A. Business email discovery

- Exact business name + city/state
- Business name + email
- Business name + contact
- Business name + Gmail
- Official domain + public email

B. Owner identification

- Business name + owner
- Business name + founder
- Business name + manager
- Business name + purchasing manager
- Business name + legal entity

C. Business contact discovery

- Business name + telephone number
- Business name + street address
- Business name + supplier contact
- Business name + vendor inquiries

D. Known-person research

- Person + company name
- Person + business location
- Person + company domain
- Person + documented job role

Do not assume search results describe
the correct business.

Use location, phone, address, domain
and other evidence for matching.

Search results should guide research
toward supporting public pages.

A search snippet alone is insufficient
to verify a person's identity or email.

Collect supporting URLs and evidence.

Add controls for:

- Maximum searches per business
- Maximum search results reviewed
- Maximum provider cost
- Query deduplication
- Result caching
- Retry policies

Use structured AI evaluation only when
evidence is ambiguous.

Never hallucinate names, roles or emails.

======================================== 4. OWNER AND BUSINESS IDENTITY RESEARCH
========================================

Create a reusable Business Identity
Research Agent.

It must support all 50 U.S. states.

Build an extensible source registry
describing available public datasets.

Source categories:

- Secretary of State business records
- State tobacco retailer licensing
- State vape/tobacco licensing records
- Public business registries
- OpenCorporates
- Local chamber directories
- BBB business profiles
- Public business announcements
- Public company websites
- Other permitted industry directories

For each source, define:

- Geographic coverage
- Available fields
- Access method
- API or download availability
- Usage restrictions
- Update frequency
- Enabled/disabled status

Use permitted APIs and downloadable
public datasets where available.

Do not automate access to restricted
government search interfaces.

Support CSV/JSON imports of permitted
official business datasets.

RESEARCH OUTPUT:

- Legal business name
- Public trade name / DBA
- Business entity identifier
- Business officers or managers
- Publicly documented owner
- Publicly documented purchasing contact
- Associated addresses
- Supporting source evidence

CRITICAL:

A registered agent is not automatically
the owner.

An owner is not automatically the buyer.

Do not assign purchasing authority
without supporting evidence.

Keep legal entity identity separate
from store-location identity.

======================================== 5. SOCIAL AND DIRECTORY RESEARCH
========================================

Create a public-profile research layer
for missing business contacts.

Potential sources:

- Public Facebook business profiles
- Public Instagram business profiles
- Public industry directories
- Public local business directories
- Business announcements
- Brand store locators

Use authorized APIs and permitted
public data access.

Do not bypass login requirements,
CAPTCHAs or platform restrictions.

Extract available:

- Business profile URLs
- Published business contact email
- Published business phone
- Public manager/owner names
- Business website links
- Supporting evidence

Do not assume social accounts identify
the business owner.

Do not use private personal contact
details unrelated to business activity.

======================================== 6. COMMERCIAL ENRICHMENT WATERFALL
========================================

Extend the existing provider framework.

Create configurable adapters for:

- Openmart
- Data Axle / Salesgenie
- Clay
- FullEnrich
- Apollo
- People Data Labs
- Hunter
- RocketReach

Inspect existing provider interfaces
before creating new ones.

Avoid duplicate abstractions.

Every provider must expose:

- Availability
- Configuration status
- Required inputs
- Supported output fields
- Estimated request cost
- Usage limits
- Normalized results
- Provenance
- Errors

Implement mock provider responses
for all unconfigured services.

Do not make live paid calls.

WATERFALL ORDER:

1. Existing database contacts
2. Business website research
3. Search-engine research
4. Business identity research
5. Public directory/profile research
6. Openmart, if enabled
7. Data Axle, if enabled
8. Clay OR FullEnrich, if enabled
9. Targeted specialist providers

Allow admins to reorder providers.

Stop attempting providers for a field
when the required evidence and
confidence thresholds are reached.

However, finding a generic store email
must not terminate research for an owner
or purchasing manager.

Track field-level research independently.

======================================== 7. CONTACT RESOLUTION ENGINE
========================================

Implement a contact resolution system
that combines evidence across sources.

For each business, determine:

- Is the business identity confirmed?
- Is a likely owner identified?
- Is a manager identified?
- Is a purchasing contact identified?
- Is a store email published?
- Is a named person's business email found?
- Is the email deliverable?
- Is the email/person association supported?

Use separate confidence fields for:

1. Business identity
2. Person-to-business association
3. Person-to-role association
4. Email-to-business association
5. Email-to-person association
6. Email deliverability

Do not automatically mark an email as
verified because its domain has MX records.

Do not turn weak assumptions into
high-confidence records.

Store conflicting evidence for review.

Support multiple contacts per business.

Maintain source history and provenance.

======================================== 8. RESEARCH WATERFALL SETTINGS UI
========================================

Expand the existing Dizzle Enrichment page.

Add a "Research Sources" configuration panel.

Show available source categories:

PUBLIC RESEARCH:
[ ] Website crawler
[ ] Search engine research
[ ] Business registration records
[ ] Licensing records
[ ] Public business directories
[ ] Public business profiles

COMMERCIAL ENRICHMENT:
[ ] Openmart
[ ] Data Axle
[ ] Clay
[ ] FullEnrich
[ ] Apollo
[ ] Other configured providers

Default paid providers to OFF.

For each provider display:

- Enabled status
- Credentials configured
- Geographic coverage
- Fields provided
- Last attempted run
- Success count
- Failure count
- Unique contacts contributed
- Incremental cost

Add budget controls:

- Maximum per business
- Maximum per job
- Maximum per provider
- Maximum retries

Keep settings workspace-specific.

======================================== 9. LEAD RESEARCH WORKFLOW
========================================

Allow the user to select:

- All leads from a discovery job
- Selected leads
- Missing-email leads
- Leads missing owners
- Leads missing buyers
- Leads with unresolved contacts
- Leads needing verification

Then click:

RUN FULL ENRICHMENT

The system should:

1. Check existing records.
2. Identify missing fields.
3. Review previous source attempts.
4. Skip exhausted or ineligible sources.
5. Research available business websites.
6. Run enabled search research.
7. Run enabled identity research.
8. Run permitted directory research.
9. Use configured commercial providers.
10. Combine evidence.
11. Evaluate confidence.
12. Save new contacts.
13. Queue conflicts for review.
14. Update lead research status.
15. Report remaining missing fields.

Use persistent background jobs.

Support:

- Pause
- Resume
- Cancel
- Retry
- Resource limits
- Idempotent processing
- Failure recovery

Do not duplicate previous research
without a reason.

======================================== 10. RESEARCH EXHAUSTION
========================================

Create a detailed field-level
Research Exhaustion report.

For each unresolved field show:

- Missing field
- Sources attempted
- Sources unavailable
- Sources not configured
- Sources blocked
- Sources not yet attempted
- Budget remaining
- Last checked
- Next permissible action

Do NOT label research exhausted when
an applicable source was simply
not configured.

Use separate states:

- Research complete
- Partially researched
- Additional sources available
- Awaiting provider configuration
- Source access blocked
- Budget exhausted
- Research exhausted
- Human review required

Missing information should remain
visible and actionable.

======================================== 11. INFRASTRUCTURE VERIFICATION
========================================

Investigate the unresolved external
PostgreSQL/PostGIS/Redis test.

If services are available:

- Run real migrations.
- Test worker concurrency.
- Test persistence.
- Test job restart/recovery.
- Test idempotency.
- Test database locks.
- Test queue retries.

If they are unavailable:

- Preserve working development fallback.
- Document exactly what could not
  be validated.
- Do not claim production infrastructure
  safety without evidence.

Do not perform destructive migrations.

======================================== 12. UPDATED DASHBOARD
========================================

Add research coverage metrics:

- Total businesses researched
- Businesses with store email
- Businesses with owner identified
- Businesses with purchasing contact
- Businesses with person-associated email
- Business emails pending verification
- Businesses missing email
- Research exhausted
- Source failures
- New contacts by source
- Cost per incremental contact

Provide drill-down to every result.

Add a Source Performance report showing
which providers contribute genuinely
new usable contacts.

Avoid counting the same email twice
across multiple providers.

======================================== 13. LIVE VALIDATION
========================================

Use the existing 27 Charlotte locations
as the primary pilot.

Prioritize the 20 businesses currently
missing emails.

Diagnose all 16 website attempts.

Run permitted public-source research
where available.

Do not incur paid API charges without
explicit approval.

Report:

- Websites recovered
- Additional usable pages
- New unique business emails
- New owner identities
- New manager/buyer identities
- Supported person-email matches
- False or conflicting matches
- Contacts requiring review
- Remaining missing emails
- Remaining unresearched sources
- Source failure reasons
- Costs incurred

Do not set artificial success metrics.

A successful result is evidence-backed
contact recovery, not a fabricated
completion percentage.

Verify the system is not hardcoded
to North Carolina.

Use an additional state for controlled
integration tests.

======================================== 14. TESTING
========================================

Preserve the existing test suite.

Add coverage for:

- Search query construction
- Query deduplication
- Business identity matching
- Legal name/DBA matching
- Owner association
- Manager association
- Purchasing role association
- Email evidence classification
- Conflicting source evidence
- Field-level waterfall decisions
- Provider caching
- Paid-provider budget limits
- Provider failure recovery
- Search result false positives
- Research exhaustion status
- Job restart and idempotency
- Business workspace isolation

Use test fixtures rather than
uncontrolled external requests
for automated test suites.

Run:

- Unit tests
- Integration tests
- Browser tests
- Type checking
- Lint
- Formatting
- Migration validation
- Production build

======================================== 15. OUT OF SCOPE
========================================

Do not:

- Send outreach emails
- Send text messages
- Make AI calls
- Send postcards
- Activate campaigns
- Purchase contact databases
- Enable paid API calls without approval
- Modify existing sales accounting
- Break discovery or enrichment
- Bypass blocked data sources

This phase is contact research only.

======================================== 16. DELIVERABLES
========================================

Update:

- docs/ARCHITECTURE.md
- docs/DATA_MODEL.md
- docs/PROVIDER_INTEGRATIONS.md
- docs/LIVE_VALIDATION.md
- docs/PHASE_STATUS.md
- docs/NEXT_DEVELOPMENT_PROMPT.md
- docs/DECISIONS.md

Create additional documentation only
when it adds clear value.

Commit implementation to the Phase 4
feature branch after testing.

FINAL REPORT:

1. Features implemented
2. New research sources available
3. Enabled vs disabled providers
4. Website coverage improvements
5. Owner/buyer identities discovered
6. New business emails discovered
7. Email verification status
8. Costs
9. Remaining research gaps
10. Infrastructure verification results
11. Tests performed
12. Recommended next development phase

IMPORTANT:

Do not stop after planning.

Implement the actual Phase 4 research
orchestration, source interfaces,
public-data research capabilities,
coverage diagnostics and UI.

When a provider needs credentials,
implement the integration safely but
leave it disabled until configured.

Preserve all working functionality.
