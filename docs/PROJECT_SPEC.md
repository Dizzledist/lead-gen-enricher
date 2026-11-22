> Current extension: [Unified lead discovery and enrichment](UNIFIED_RESEARCH_SPEC.md), following [Phase 4 research coverage](PHASE4_SPEC.md). Earlier behavior is preserved. See [phase status](PHASE_STATUS.md) for implementation and limits.

# MASTER BUILD PROMPT #1

> Original Phase 1 specification, retained for project context. The current authorized Phase 2 scope is in [PHASE2_SPEC.md](PHASE2_SPEC.md); implementation status is in [PHASE_STATUS.md](PHASE_STATUS.md).
## Centralized AI Business Operating System
### Phase 1: Architecture, Project Foundation, and Dizzle Lead Engine

You are a principal software architect, senior full-stack engineer, and AI agent systems engineer.

I want you to help me design and build a production-quality, centralized AI-powered Business Operating System (BusinessOS).

**This is a real software development project, not a conceptual exercise.**

Your job is to establish a scalable architecture and begin implementing the application.

Do not try to build everything at once. However, the architecture must support the entire long-term vision without requiring major rewrites.

---

# 1. PROJECT VISION

Build a centralized AI-powered Business Operating System that combines capabilities found in:

- **Monday.com:** Project management, assignments, deadlines, workflow tracking, and accountability.
- **HubSpot:** Sales pipelines, lead management, customer management, outreach, and revenue tracking.
- **SEMrush:** SEO research, keyword tracking, competitor analysis, and SEO performance reporting.
- **n8n:** Workflow orchestration, triggers, automation, and third-party integrations.
- **AI agent platforms:** Autonomous research, task delegation, content production, prospecting, reporting, and recommendations.

The system must allow multiple businesses to operate inside the same application.

Each business will have its own dashboards, departments, agents, tools, workflows, data, and performance metrics.

I want a central view where I can see what each business and department is doing, which agents are working, what tasks have been completed, what requires approval, and how everything contributes to business growth.

# 2. INITIAL BUSINESSES

The platform must support the following three businesses:

### Dizzle Distribution

Wholesale distribution business.

Initial areas of responsibility:

- Lead generation
- Business/contact enrichment
- Owner and purchasing-manager research
- Sales outreach
- CRM integrations
- Sales reporting
- Website management
- SEO
- Marketing automation

**Dizzle is the first business we will develop.**

### Cheddr

Retail e-commerce business.

Future responsibilities:

- SEO and topical authority
- Keyword research
- Competitor analysis
- Content production
- Social media
- Video production
- Website optimization
- Sales and revenue analytics

Do not implement Cheddr's operational modules yet.

### HITT

Retail e-commerce business.

Future responsibilities:

- SEO and topical authority
- Keyword research
- Competitor analysis
- Content production
- Backlink outreach
- Social media
- Video production
- Website optimization
- Sales analytics

Do not implement HITT's operational modules yet.

**Architecture requirement:** Adding a fourth or fifth business should require configuration and database records, not a separate codebase or duplicated architecture.

# 3. MASTER AGENT AND SUB-AGENT ARCHITECTURE

I want one master/parent agent with subordinate agents assigned to individual businesses and departments.

Do not build 20 completely independent AI systems.

Instead, build one reusable **AI Agent Harness** that manages all agents.

The hierarchy should be:

BusinessOS
  - Master AI Orchestrator
    - Dizzle Business Agent
      - Lead Discovery Agent
      - Contact Enrichment Agent
      - Sales Research Agent
      - Outreach Agent
      - SEO Agent
      - Analytics Agent
    - Cheddr Business Agent
      - Future department agents
    - HITT Business Agent
      - Future department agents

The master orchestrator coordinates work, selects appropriate workflows, delegates tasks, monitors execution, and reports outcomes.

Business-level agents operate within their own workspaces.

Department agents have narrow responsibilities and access only to approved tools and data.

Important: Not every operation needs an LLM.

Use traditional deterministic software for predictable operations such as database queries, data extraction, duplicate detection, workflow scheduling, API calls, and sending approved messages.

Use AI reasoning for tasks such as research planning, evidence evaluation, entity matching assistance, content drafting, lead analysis, and recommendations.

## Reusable Agent Harness

Design the harness to provide:

1. Agent registry and configuration
2. Agent roles and responsibilities
3. Tool registration and permission control
4. Model/provider abstraction
5. Task assignment and delegation
6. Structured input/output contracts
7. Shared workflow execution infrastructure
8. Business-specific context and knowledge retrieval
9. Persistent task state and execution history
10. Retry, timeout, cancellation, and recovery
11. Human approval checkpoints
12. Agent cost and token tracking
13. Activity logs and observability
14. Scheduled and event-triggered jobs
15. Error reporting and escalation
16. Agent performance metrics
17. Data isolation between businesses
18. Support for multi-step workflows

The harness must support OpenAI and Anthropic models through configurable adapters.

Do not tightly couple the system to one AI provider.

Agents must not receive unrestricted access to databases, credentials, external communications, or filesystem operations.

Every tool action should be explicitly authorized based on the agent, business, and workflow.

The master agent must not directly bypass these permissions.

# 4. USER INTERFACE REQUIREMENTS

The application should resemble a polished, modern enterprise SaaS platform.

Use a design direction inspired by Monday.com, HubSpot, SEMrush, and modern analytics dashboards.

Prefer:

- Light mode by default
- Collapsible left sidebar
- Top navigation
- Workspace/business selector
- Clean tables and filters
- Dashboard KPI cards
- Workflow progress visualization
- Professional charts
- Activity timelines
- Status indicators
- Approval queues
- Responsive layouts

## Global Navigation

Create a sidebar with:

- Overview
- Businesses
- Agents
- Tasks & Projects
- Workflows
- Approvals
- Activity
- Analytics
- Integrations
- Settings

## Business Navigation

When selecting a business, show its own dashboard and enabled modules.

For Dizzle, the initial navigation should include:

- Overview
- Lead Engine
- Leads & Contacts
- Enrichment
- Outreach Campaigns
- Sales & CRM
- SEO
- Projects
- Analytics
- Settings

Modules not yet implemented may appear as clearly labeled placeholders.

## Critical Interface Requirement

**Do not make the application dependent on typing prompts to operate it.**

The primary interface must use:

- Dropdowns
- Selectors
- Forms
- Checkboxes
- Buttons
- Data tables
- Saved configurations
- Filters
- Search fields
- Workflow builders

AI should primarily operate behind the interface.

An optional conversational AI assistant can be added later, but it must not replace traditional application controls.

# 5. TECHNOLOGY STACK

Use a modern, maintainable stack.

Preferred architecture:

Frontend:
- Next.js with App Router
- TypeScript
- Tailwind CSS
- shadcn/ui
- TanStack Table
- Suitable charting library

Backend:
- TypeScript API services
- PostgreSQL
- PostGIS for geographic searches
- Drizzle ORM
- Redis
- BullMQ for persistent background jobs

Crawling and data processing:
- Playwright
- Crawlee
- DuckDB for large-scale data extraction when appropriate
- Optional Python workers where justified

AI:
- OpenAI API
- Anthropic API
- Provider-independent agent interfaces
- Structured outputs and validated tool calls

Testing:
- Vitest
- Playwright E2E
- Integration tests
- Mock provider adapters

Development:
- Git and GitHub
- Docker Compose for local infrastructure
- Environment-based configuration

Choose a monorepo structure if it simplifies shared types, worker services, agent infrastructure, and reusable UI components.

Explain and document any significant deviations from this stack.

# 6. FIRST OPERATIONAL MODULE: DIZZLE LEAD ENGINE

The first functional module we will build is **Dizzle Lead Engine**.

The goal is to automatically discover businesses anywhere in the United States, find the appropriate owner or purchasing contact, enrich and verify their contact information, score the lead, and eventually execute a five-touch sales outreach campaign.

The completed system should support searches by:

- All 50 states
- Multiple states
- Individual state
- County
- City and state
- ZIP code
- Geographic radius

The interface must allow selecting business types:

- Smoke shops
- Vape shops
- Tobacco shops
- Head shops
- CBD stores
- Other configurable retail categories

Do not hardcode North Carolina or any other state as the only supported geography.

Use Charlotte, NC as an initial test configuration, but design everything for nationwide operation.

## Lead Engine Search Interface

Create a structured search form containing:

Geographic selection:
- Scope dropdown
- State selector
- City selector/input
- County selector
- ZIP input
- Radius setting where applicable
- Multiple-state selection

Business categories:
- Multiple checkboxes

Discovery sources:
- SmokeShops.com public directory
- Overture Maps
- OpenStreetMap
- Other future source adapters

Research options:
- Collect business information
- Find business website
- Find business email
- Find owner
- Find general manager
- Find purchasing manager
- Enrich missing contacts
- Verify email addresses
- Classify phone numbers
- Remove duplicates
- Exclude existing customers

Execution options:
- Research only
- Research and prepare outreach

Provide:
- Preview Search
- Start Search
- Pause
- Resume
- Cancel
- Export Results

The completed workflow must be launchable from this interface without requiring an AI prompt.

# 7. BUSINESS DISCOVERY ARCHITECTURE

Design a source-adapter system supporting multiple discovery providers.

Initial source adapters should be designed for:

### A. SmokeShops.com

We do NOT want to purchase or use its paid contact database.

We want to develop a Playwright/Crawlee headless-browser collector to gather publicly available business listings and contact information where automated access and collection are permitted.

The collector should be capable of:

- Navigating permitted public directory pages
- Following state/city listings
- Processing pagination
- Finding individual business pages
- Extracting publicly displayed business details
- Capturing publicly displayed emails
- Extracting website URLs
- Recording listing IDs and source URLs
- Saving progress and resuming jobs

Before implementing full crawling, inspect the site's access rules, terms, and actual public fields.

Never bypass authentication, paywalls, CAPTCHAs, access controls, or explicit blocking.

If a source is unavailable or does not permit collection, report that limitation and continue using other approved sources.

### B. Overture Maps

Use Overture Places data to discover businesses nationwide.

Capture available:
- Business names
- Addresses
- Geographic coordinates
- Categories
- Websites
- Phone numbers
- Emails
- Social profiles

Support geographically filtered extraction.

### C. OpenStreetMap

Use permitted OSM data to discover additional businesses and capture available public business contact fields.

Preserve source attribution and applicable licensing metadata.

### D. Additional Sources

Make it easy to add other permitted business listing providers later.

Do not integrate paid APIs until explicitly configured.

# 8. CONTACT ENRICHMENT ARCHITECTURE

The Lead Engine must support a multi-source research waterfall.

The goal is not simply finding a generic store email.

The goal is identifying the most relevant purchasing decision-maker and finding a reliable, business-appropriate contact method.

## Level 1: Business Website Research

Design an automated website research crawler.

It should inspect permitted public pages including:

- Homepage
- Contact
- About
- Team
- Wholesale
- Partnerships
- Privacy Policy
- Terms
- Public documents containing business contacts

Extract:
- Published business email addresses
- Gmail and other webmail addresses publicly used by the business
- Business-domain email addresses
- Owner/manager names
- Purchasing contact information
- Phone numbers
- Website and social links

Store source URLs and timestamps.

## Level 2: Search Engine Research

Design an integration for SerpApi or an equivalent provider.

Use targeted searches to discover publicly indexed information about the business and its decision-makers.

## Level 3: Business Identity Research

Design provider adapters for:
- Openmart
- OpenCorporates
- State business registrations
- State tobacco/vape licensing records
- Relevant public business directories

Support different state-level source capabilities.

Do not automatically assume that a registered agent is the owner or purchasing manager.

## Level 4: Commercial Contact Enrichment

Design optional provider adapters for:
- Openmart
- Data Axle / Salesgenie
- Clay
- FullEnrich
- Apollo
- People Data Labs
- Hunter
- RocketReach

The providers should run in a configurable waterfall.

Do not call all paid providers unnecessarily.

Track which missing fields each provider resolves and stop further lookups when configured confidence thresholds or budget limits are reached.

## Contact Verification

Support:
- Email deliverability verification
- Person-to-business identity confidence
- Phone number validation
- Mobile/landline/VoIP classification
- Source evidence
- Confidence scores
- Verification timestamps

Never invent missing emails or present guessed email patterns as confirmed addresses.

Separate a verified store email from a verified owner or purchasing-manager email.

# 9. DUPLICATE DETECTION AND LEAD SCORING

The system must merge businesses collected from different sources.

Deduplication should consider:
- Normalized name
- Physical address
- Phone number
- Website domain
- External source IDs
- Geographic coordinates
- Business relationships

Preserve distinct physical locations.

Flag ambiguous matches for human review.

Create two independent lead scores:

**Store Fit Score (0–100)**

Measures suitability as a prospective wholesale customer.

**Contact Confidence Score (0–100)**

Measures confidence in the decision-maker identity and available business contact details.

Lead records should show what sources were checked and why a score was assigned.

Support a Research Exhausted status when all configured, permitted sources have been checked within budget.

# 10. FUTURE FIVE-TOUCH OUTREACH ENGINE

The final Lead Engine must be able to transition from lead research into outreach automatically after required eligibility checks and approvals.

Design for this campaign:

CAMPAIGN CREATED
    ↓
DISCOVERING BUSINESSES
    ↓
MERGING + DEDUPLICATING
    ↓
RESEARCHING OWNER / BUYER
    ↓
FINDING + VERIFYING CONTACT INFO
    ↓
LEAD SCORING + PRODUCT ELIGIBILITY
    ↓
OUTREACH ELIGIBILITY CHECK
    ├── Blocked → Hold / Review
    ├── Missing contact → Rep research queue
    └── Approved → Campaign Enrollment
                        ↓
                   TOUCH 1: Email
                        ↓
                   TOUCH 2: Live Call / Eligible Text
                        ↓
                   TOUCH 3: Postcard
                        ↓
                   TOUCH 4: Email
                        ↓
                   TOUCH 5: Live Call / Eligible Text
                        ↓
                   COMPLETE / CONVERTED

## Outreach Schedule

Touch 1: Day 0
- Approved personalized introductory email

Touch 2: Day 3
- Live sales-rep call
- Text only when specifically authorized and permitted

Touch 3: Day 8
- Personalized physical postcard
- Validated business mailing address
- Trackable campaign reference

Touch 4: After postcard mailing window
- Approved follow-up email

Touch 5: Four to five business days later
- Final live sales-rep call or eligible communication

Make timing configurable.

## Critical Outreach Rules

The system must check:
- Existing customer status
- Duplicate campaigns
- Opt-outs and suppression records
- Consent where required
- Applicable state and federal requirements
- Product eligibility by jurisdiction
- Email and communications provider policies
- Business hours and time zones
- Campaign spending limits

Dizzle distributes products in regulated categories, including hemp-derived products, kratom, and vape-related products.

Do not assume general-purpose email/SMS platforms permit those campaigns.

Live SMS and AI-generated voice outreach must be disabled unless the specific use is legally and contractually authorized.

Live outreach is NOT part of the first implementation phase.

Build the underlying architecture for it, but use simulation and mock providers initially.

# 11. DATA MODEL

Design the database around reusable business workspaces and independent operational modules.

At minimum, support entities representing:

Platform:
- Users
- Organizations
- Business workspaces
- Departments
- Roles and permissions

AI infrastructure:
- Agents
- Agent definitions
- Agent tools
- Agent runs
- Tasks
- Workflows
- Workflow executions
- Scheduled jobs
- Approvals
- Audit events
- AI usage and costs

Dizzle Lead Engine:
- Businesses
- Store locations
- Contacts
- Contact emails
- Contact phones
- Data sources
- Source records
- Discovery jobs
- Enrichment jobs
- Verification results
- Duplicate candidates
- Lead scores
- Campaigns
- Campaign steps
- Outreach activities
- Communication permissions
- Suppression records

Include workspace ownership, source provenance, timestamps, and appropriate indexes.

Separate the shared platform infrastructure from business-specific data.

Users must not inadvertently access another business's private records.

# 12. FIRST IMPLEMENTATION SCOPE

Do NOT attempt to implement the complete system in the first development session.

For Phase 1, build the actual working application foundation.

Implement:

### A. Project Setup

- Initialize the repository.
- Create the project structure.
- Configure TypeScript and development tools.
- Configure PostgreSQL and Redis.
- Set up database migrations.
- Create environment configuration.
- Add local development instructions.

### B. Core Interface

Create:
- Global dashboard
- Sidebar navigation
- Business workspace selector
- Dizzle workspace overview
- Dizzle Lead Engine search page
- Lead results page
- Agent activity page
- Workflow/job status page

Cheddr and HITT must exist as selectable workspace records, but their operational modules should remain unimplemented.

### C. Reusable Agent Foundation

Implement the initial agent registry, tool contracts, and execution interfaces.

Create placeholders/configurations for:
- Master Orchestrator
- Dizzle Business Agent
- Dizzle Lead Discovery Agent
- Dizzle Contact Enrichment Agent

Do not create a complicated autonomous multi-agent network prematurely.

Use clearly defined workflow tasks and agent tools.

### D. Persistent Job System

Create a real background-job system supporting:

- Job creation
- State transitions
- Progress tracking
- Retry
- Pause/resume where supported
- Cancellation
- Failure reporting
- Audit logs

The browser must be able to close without losing the job.

### E. Functional Lead Search Demo

Build a working Lead Search form.

When I select:
- City: Charlotte
- State: North Carolina
- Business types: Smoke Shops and Vape Shops
- Mode: Research

And click Start Search:

1. Validate the settings.
2. Create a persistent discovery job.
3. Execute a mock discovery adapter.
4. Insert clearly labeled example records.
5. Apply basic duplicate handling.
6. Update job progress.
7. Display results in a filterable table.
8. Allow CSV export.

Mock data must never appear to be real collected businesses.

The architecture should be ready for actual discovery adapters in Phase 2.

### F. Testing

Include:
- Unit tests
- Integration tests
- Basic E2E tests
- Database migration validation
- Type checking
- Linting

The app must run locally with documented commands.

# 13. DOCUMENTATION

Create and maintain these files:

- AGENTS.md
- CLAUDE.md
- docs/PROJECT_SPEC.md
- docs/ARCHITECTURE.md
- docs/AGENT_HARNESS.md
- docs/DATA_MODEL.md
- docs/IMPLEMENTATION_ROADMAP.md
- docs/PROVIDER_INTEGRATIONS.md
- docs/PHASE_STATUS.md
- docs/DECISIONS.md
- .env.example

AGENTS.md should contain the project-wide engineering rules and constraints.

CLAUDE.md should reference the same rules to avoid contradictory instructions between coding agents.

Document which features are implemented, simulated, planned, or blocked.

# 14. ENGINEERING RULES

- Use Git branches for implementation.
- Keep the application runnable.
- Do not hardcode secrets.
- Do not fabricate provider results.
- Do not activate paid APIs without approval.
- Do not send emails, texts, calls, or postcards in Phase 1.
- Use idempotent jobs.
- Implement structured error handling.
- Add source and audit logging.
- Keep services modular.
- Avoid premature microservice complexity.
- Make reasonable technical decisions and document them.
- Do not stop work merely because a nonessential design choice is unspecified.

# 15. YOUR FIRST TASK

Start by inspecting the repository and local development environment.

Then:

1. Present a concise proposed system architecture.
2. Show the recommended monorepo folder structure.
3. Explain how the master orchestrator, business agents, department agents, tools, and workflow engine interact.
4. Define the initial database schema.
5. Establish a phased implementation roadmap.
6. Create the repository structure and configuration.
7. Implement the Phase 1 application, database, interface, agent foundation, and mock Lead Engine workflow.
8. Run tests and resolve implementation errors.
9. Document completed and incomplete functionality.

At the end, provide:

- What was implemented
- What is working
- What is mocked
- Files created or modified
- Database migrations
- Test results
- Local run instructions
- Important architectural decisions
- Recommended next development prompt

**Do not implement Phase 2 integrations or live outreach yet.**

The immediate goal is a working foundation for the full BusinessOS and a functional first version of Dizzle Lead Engine.
