# BUSINESSOS: NEXT DEVELOPMENT PROMPT

## Unified Lead Discovery and Enrichment Pipeline

You are continuing development of BusinessOS in:

`D:\harness-agents`

The system currently has 172 real source-backed business records and eight labeled examples.

Existing functionality includes business discovery, geographic filtering, deduplication, persistent jobs, contact research, enrichment tables, source evidence, lead scoring, and CSV exports.

**Your objective is to connect these components into one automated, end-to-end lead research workflow.**

Do not rebuild existing modules.

### 1. Inspect the repository

Read the project documentation, architecture, agent harness, current phase status, and implementation history.

Inspect the actual code and database before modifying anything.

Preserve uncommitted changes and create a new feature branch.

### 2. Connect discovery to automatic enrichment

Currently, starting a business discovery job does not automatically start contact enrichment.

Fix this.

When a user clicks Start Search, the system should:

1. Discover businesses using enabled sources.
2. Normalize and deduplicate results.
3. Save canonical business/location records.
4. Identify which fields need research.
5. Automatically create enrichment tasks for eligible businesses.
6. Crawl available business websites.
7. Run enabled search and identity research providers.
8. Identify potential owners, managers, and purchasing contacts.
9. Find and classify relevant business email addresses.
10. Run available verification checks.
11. Calculate contact-confidence scores.
12. Save source evidence and research outcomes.
13. Flag unresolved or conflicting results for review.
14. Display final results and outstanding research gaps.

The workflow must operate through the existing UI, not through user-written AI prompts.

### 3. Implement an orchestration state machine

Create a persistent parent job coordinating the existing discovery and enrichment workers.

Use states such as:

- Created
- Discovering
- Deduplicating
- Enriching
- Verifying
- Scoring
- Awaiting review
- Research completed
- Partially completed
- Failed
- Cancelled

Provide actual per-stage progress and counts.

Handle partial provider failures without discarding successful results.

Ensure jobs can resume without duplicate records or repeated unnecessary provider requests.

### 4. Add search execution settings

Update the Dizzle Lead Engine search interface.

Add a workflow mode selector:

- Discovery only
- Discovery + Full Enrichment
- Discovery + Enrichment + Outreach Preparation (disabled until implemented)

Default to Discovery + Full Enrichment.

Allow the user to configure:

- Geographic scope
- Business categories
- Data sources
- Enrichment sources
- Website crawling
- Owner identification
- Purchasing-manager research
- Email verification
- Phone classification
- Existing-customer exclusion
- Maximum research spending

Only activate providers that are actually available and configured.

### 5. Backfill existing leads

Create an **Enrich Existing Leads** action.

It must support:

- All real leads
- Selected leads
- Leads missing emails
- Leads missing owners
- Leads missing buyers
- Leads needing verification

Exclude example/mock records by default.

Use bounded batches, resumable jobs, and existing-source caching.

Do not overwrite manual corrections or reliable previously verified information.

### 6. Strengthen real research coverage

Inspect why public website research has limited success.

Keep restrictions and access failures accurately classified.

Add or complete an optional search-engine research adapter using SerpApi or an equivalent supported provider.

The system should be able to research publicly indexed business information, including published contact emails, owners, and manager names.

Create or reuse provider interfaces for:

- Openmart
- OpenCorporates
- State business and licensing datasets
- Data Axle
- Clay / FullEnrich

Paid API integrations must remain disabled until explicitly enabled with approved credentials and spending limits.

Do not use unconfigured provider mocks as real research results.

### 7. Improve source and contact status reporting

A successful parent job does not necessarily mean all contacts were found.

For each lead, distinguish:

- Business discovered
- Website research complete
- Store email found
- Owner identified
- Buyer identified
- Person-associated email found
- Email verification pending
- Additional sources available
- Research blocked
- Research exhausted
- Human review required

Only label research exhausted after checking the applicable configured sources or reaching a defined budget or access limit.

### 8. Improve the dashboard

Show:

- Businesses discovered
- New unique businesses
- Businesses enriched
- Business emails found
- Owners identified
- Buyers identified
- Verified person-associated emails
- Businesses without emails
- Research failures
- Unconfigured enrichment sources
- Research spending

Allow users to drill down to the source evidence behind every contact.

Remove misleading labels that describe working real-data features as examples or simulations.

Preserve clear labels for actual mock records and unfinished functionality.

### 9. Test the full workflow

Preserve all existing tests.

Add integration and browser tests verifying:

- Discovery automatically starts enrichment.
- Duplicate discovery does not create duplicate enrichment jobs.
- Mock examples are excluded from real lead batches.
- Previously researched contacts are reused appropriately.
- Unconfigured providers are skipped and reported correctly.
- Partial failures do not discard successful records.
- Cancellation and retries are safe.
- Source evidence survives deduplication.
- Business-workspace isolation is maintained.
- No outreach is accidentally triggered.

Use existing real leads for a bounded, permitted live validation.

Do not activate paid API calls or outreach.

### 10. Infrastructure validation

Investigate the remaining PostgreSQL/PostGIS/Redis verification gap.

Test against actual services if available.

If unavailable, preserve the working local development environment and document exactly which distributed processing guarantees remain unverified.

### 11. Deliverables

Implement the changes, run tests, update documentation, and commit the work to a feature branch.

Report:

1. Features implemented
2. Complete workflow execution results
3. Real businesses enriched
4. New business emails found
5. Owners and buyers identified
6. Missing information
7. Provider failures and restrictions
8. Infrastructure validation
9. Tests passed
10. Recommended next development phase

**Definition of success:** A user can select a city/state and business category, click Start Search once, and have the system automatically discover, deduplicate, research, and enrich eligible businesses without manually launching a second workflow.

Do not implement live email, SMS, calls, postcards, or campaign sending in this phase.
