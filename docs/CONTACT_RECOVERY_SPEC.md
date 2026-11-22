# Dizzle Lead Engine: Next Development Phase

## Contact Recovery, Website Matching, and Public Research

Continue development in `D:\harness-agents`.

Read the existing architecture, agent harness, current phase status, live validation reports, and implementation documentation before changing anything.

Preserve all working discovery, enrichment, deduplication, scoring, and export functionality.

**Objective:** Significantly improve the ability to identify legitimate business websites, published business emails, owners, and purchasing managers.

### 1. Fix business website discovery

The latest Las Vegas pilot found no new contacts because all five attempted websites had problems.

Investigate the specific failure of each website.

Build a website resolution process that:

- Checks whether the saved URL is active and belongs to the correct store.
- Searches for alternative official business websites using the business name, address, and phone number.
- Verifies website ownership or business association using multiple independent signals.
- Finds publicly listed business emails on the correct website.
- Stores proposed website corrections and supporting evidence.
- Requires human review for uncertain website changes.
- Preserves original source records and manual corrections.
- Reruns enrichment when a corrected website is approved.

Do not silently replace verified website URLs with unconfirmed search results.

### 2. Activate real public search research

Complete the existing search-provider adapter using SerpApi or another approved API.

Support automated searches for:

- Official store website
- Store email address
- Owner name
- General manager
- Purchasing manager or buyer
- Legal business identity
- Public business profiles

Use several query strategies based on the store's name, location, phone number, and domain.

Retrieve supporting pages where permitted. Do not use search snippets alone as proof.

Add caching, source provenance, cost tracking, rate limits, and duplicate-query prevention.

If paid credentials are unavailable, leave live calls disabled but complete and test the integration using fixtures.

### 3. Implement real public business-record sources

Complete at least one practical, permitted public dataset ingestion path for business registrations, tobacco retailer licensing, or business directory contacts.

Design it to support state-by-state source configurations across all 50 states.

Match legal entities to physical store locations using defensible evidence.

Do not assume a registered agent is the store owner or purchasing manager.

### 4. Improve owner and buyer research

Combine evidence from business websites, public profiles, search results, and company records.

Maintain separate confidence values for:

- Business identity
- Owner association
- Manager association
- Purchasing authority
- Person-to-email association
- Email deliverability

Never invent owner names or email addresses.

When a supported owner identity is found but no email is available, continue through the remaining enabled research sources.

### 5. Complete human review and corrections

Add review actions for:

- Incorrect store website
- Incorrect business category
- Duplicate store
- Incorrect contact association
- Conflicting owner names
- Unverified email
- Missing decision-maker
- Unresolved source evidence

Approved corrections should be retained and respected by future jobs.

Add a "Retry Missing Fields" action that only reprocesses unresolved information.

### 6. Improve discovery completeness

Investigate OSM reliability and discovery pagination limitations.

Implement bounded retries and accurate source failure reporting.

Ensure geographic searches do not quietly stop after arbitrary result limits.

Report coverage limitations explicitly.

Keep SmokeShops.com disabled because its access restrictions remain unresolved. Do not attempt to evade them.

### 7. Prepare paid enrichment

Complete the provider configuration and testing framework for:

- Openmart
- Data Axle
- Clay or FullEnrich
- Email verification
- Phone line-type verification

Do not activate paid requests without authorization.

Include cost-per-new-contact reporting and configurable budget limits.

### 8. Test production infrastructure

Validate external PostgreSQL, PostGIS, Redis, and concurrent background workers when available.

Test persistence, worker restarts, job recovery, and duplicate prevention.

Do not claim production readiness while these tests remain unexecuted.

### 9. Live validation

Run a bounded research pilot on existing Las Vegas and Charlotte records, plus a second region if needed.

Measure:

- Businesses processed
- Websites corrected
- Usable websites recovered
- New published business emails
- Supported owner identities
- Supported buyer identities
- Person-associated business emails
- Conflicting or false matches
- Businesses remaining unresolved
- Research source failures
- Total incremental costs

Compare results against the previous baseline.

Do not invent results or present test fixtures as live contacts.

### 10. Deliverables

Implement the actual improvements, not just a proposal.

Preserve all current tests and add tests for new functionality.

Update project documentation and commit the changes to a new feature branch.

Report:

1. Features implemented and tested
2. Real research sources activated
3. Website recovery improvements
4. New contacts found
5. Owner and buyer research results
6. Contacts still missing
7. Research costs
8. Infrastructure validation
9. Remaining blockers
10. Recommended next phase

Do not implement outbound email, SMS, calling, or postcard sending in this phase.

**Success criteria:** A discovered business can move through automatic website resolution, public contact research, owner research, evidence validation, and review without requiring a separate manually initiated workflow.
