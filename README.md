# BusinessOS

A multi-business operating system with a working **Dizzle Lead Engine and unified discovery/contact research workflow**. Overture Maps and OpenStreetMap adapters collect public, source-backed business listings. Phase 1 mock mode remains available and clearly labeled. Bounded public website research and syntax/MX checks are active. SerpApi/Openmart clients require deliberate admin configuration and bounded approval; other commercial transports, model calls and outreach remain disabled.

For the complete development summary, measured results, current limits and proposed next lead-generation/enrichment phases, read [chat.md](chat.md). It distinguishes implemented behavior from planned work and supersedes older blocked-pilot descriptions with the completed SerpApi result.

## Run locally

Prerequisite: Node.js 22.14+ (developed on Node 24) and npm.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Open **http://127.0.0.1:3000**. The launcher starts Next.js and the local API. The API automatically applies migrations and seeds three workspaces. Local demo authentication is enabled only outside production. Use the exact loopback origin printed above.

Open **Dizzle Distribution → Lead Engine**, keep Charlotte / North Carolina / Smoke shops + Vape shops / Research only, select **Overture Maps**, preview, then start. Overture is the default source. Results depend on published data and configured limits; no completion counts are estimated. Jobs persist independently of the browser and support pause/resume/cancel/retry, source-level statistics, filtering, evidence inspection, duplicate review, and CSV export.

Use **Dizzle → Sources** to enable/disable adapters or adjust limits. SmokeShops.com is disabled because its canonical robots file excludes the agent types used for this audit and reuse permission remains unverified. The public Overpass endpoint returned HTTP 502 during validation; its adapter is available for bounded local evaluation, but production and broad-area searches require a dedicated approved endpoint. Select **Example directory** for the preserved 10-fixture / 8-location mock demo. Mock and real sources cannot be mixed in one job.

**Upgrading a running app:** stop its terminal with Ctrl+C before restarting. Never open the same portable data directory from two processes. Startup now checks ports and acquires an ownership lock. Migrations are additive; existing example data is retained. The live-validation commands use a separate `.data/live-validation` database and do not modify your normal workspace database.

The first Overture query downloads the official signed DuckDB HTTP extension (about 17 MB compressed on the tested Windows platform). Queries run in a child process without inherited application/database/model credentials, with 512 MB DuckDB memory, two threads, a 64 MB spill cap, and a 60-second page deadline. Release assets are selected from STAC and read through bounded GeoParquet queries rather than whole-country downloads.

Portable mode stores PostgreSQL data in `.data/postgres`. One API process must own that directory; stop it before running database CLI commands against the same directory. Portable execution is for local development, not multi-instance production. On a crash, a running job resumes once its 30-second lease expires. Stopping all services suspends work; queued jobs persist on disk.

An ownership lock refreshes every 10 seconds and becomes stale after 60 seconds following an unclean process exit. Separate BullMQ workers are permitted only in PostgreSQL mode. Source/domain leases serialize provider work across workers and renew while a page is active. Failed source pages retain their cursor. Retrying a partial job reopens failed pages; configured coverage limits remain enforced.

## One search through contact research

Lead Engine defaults to **Discovery + Full Enrichment**. Select geography, categories and discovery sources; choose available enrichment sources, research goals and limits; click **Start Search** once. A persistent parent workflow automatically hands canonical results to the existing contact workers. Closing the tab does not stop work. **Discovery only** preserves the earlier listing-only behavior. Outreach preparation remains disabled.

Use **Enrich Existing Leads** on Leads or Enrichment for all real leads, selected leads, missing email/owner/buyer or verification scopes. A search filter restricts the selection to that search. Examples are excluded by default; the explicit simulation checkbox selects examples alone. Saved customers are excluded by default. Identical recent pipeline work is reused, source checkpoints remain cached, and manual reviews and reliable deliverability are retained.

Parent cards show stage counts, source errors, request use, skipped sources and review needs. Open **View research gaps** and **Contacts and source evidence** for field outcomes and evidence. Completion describes execution, not guaranteed contacts. Syntax/MX checks do not establish deliverability; phone checks validate format and leave line type unknown.

Defaults are 25 locations per batch, 8 pages per website and 400 research operations total, further capped by saved workspace settings. At most 10,000 locations can be selected; total selection scans and report windows are bounded. Public-source fees remain $0. SerpApi/Openmart spending requires separately configured limits, quota checks and explicit approval. See [architecture](docs/ARCHITECTURE.md) and [phase status](docs/PHASE_STATUS.md).

## Contact research

Open **Dizzle - Enrichment**, or choose **Research contacts** from a discovery result. Select leads and use Enrich Selected, Find Owner, or Verify Emails. Enrich Search uses the selected discovery job; Enrich All Leads and Enrich Missing use the workspace/search scope described below the buttons. Table filters affect display and CSV export. Jobs include up to 500 leads, with separate page/request budgets and public website/DNS tool selections.

The contact drawer shows published emails (including Gmail), explicit named-role evidence, phones, social links, contact forms, page history, independent confidence, DNS results and review history. A review note is required for corrections, contact associations or rejection. MX presence does not prove mailbox deliverability or ownership. All live outreach remains blocked.

Stop an already running app with Ctrl+C, then restart using `npm --prefix "D:\harness-agents" run dev` to apply the additive migrations. Do not open its portable database from another process.

`npm run enrichment:live` uses the existing 27 records in the isolated `.data/live-validation` directory and the ignored Phase 2 report. It never imports validation records into the user's normal database. `npm run enrichment:live -- --report-only` rebuilds the report without website calls. For the current Phase 4 pilot use `npm run research:live -- --report-only`; see [live validation](docs/LIVE_VALIDATION.md) for five new candidates (two business-linked, three unconfirmed) and all limits.

The crawler uses Crawlee orchestration, a DNS-pinned HTTPS transport, Cheerio HTML parsing, and bounded PDF.js text extraction. It checks robots and linked terms before collecting contact evidence, never submits forms, and stops at access challenges. Sparse public pages can use bounded Playwright rendering through the same pinned transport. Cross-domain redirects require review; access challenges remain stop conditions.

## Research coverage and source settings

On **Dizzle - Enrichment**, open **Research Sources**, save source order/limits/thresholds, select a research scope, then click **Run Full Enrichment**. Website and syntax/MX checks are available. Identity, licensing, directory and profile sources accept permitted CSV/JSON imports with source/license/reviewed-access metadata. The 50-state catalog records availability honestly; it does not assert 50 active registry integrations. Registered agents/officers remain distinct from owners/buyers.

Field-level reports distinguish missing configuration, access blocks, budget limits, available sources and review needs; unconfigured sources cannot be called exhausted. Source performance deduplicates unique emails across providers. Search planning/parser/cache/corroboration are tested. Real SerpApi/Openmart clients are implemented but not live validated; keys/environment changes cannot activate lookup calls without deliberate admin enablement, fresh quota and a bounded approval. Other commercial providers remain disabled.

The isolated Phase 4 pilot processed 27 records, recovered four website locations (seven usable, up from three), and found five new published email candidates: two business-linked and three requiring association review. Eighteen records still lack email. No new owner/buyer identity or person-email match was established; all mailboxes remain unverified for deliverability. No paid calls or outreach occurred. Detailed outcomes and infrastructure limits are in [live validation](docs/LIVE_VALIDATION.md).

## Website recovery and corrections

On **Dizzle - Enrichment**, open **Contact recovery & review**. Existing website/category/contact/email/evidence gaps appear alongside new research issues. Propose a website with source evidence; saving it automatically queues bounded validation. Strong name plus city and street/phone evidence supports automatic correction; uncertain changes require a note and access review. Approved website/category corrections automatically queue research and survive later discovery. Use the existing contact drawer to edit names, roles and associations; resolving a queue item alone does not verify an email. Duplicate merges use the existing duplicate controls and retain their reconciliation guard.

Select leads and click **Retry Missing Fields** to share one bounded parent. Successful field evidence and source/page caches are retained. Website rejection preserves the rejected original and prevents rediscovery from silently filling it back in.

The public-source form can import up to 100 Colorado tobacco-license records per page, with a cursor. The reviewed public-domain dataset's publisher date is January 14, 2025; all twenty sampled license terms were expired. Current renewal, store eligibility and ownership remain unknown. Other states require their own reviewed imports/configuration. Optional provider preparation saves planning budgets only; other commercial/email/phone verification remains disabled; SerpApi/Openmart use the separate guarded controls.

The latest completed contact-recovery pilot processed fifteen Vegas/Charlotte records and recovered one website, with zero new emails or supported owners/buyers. See [the full implementation and results](docs/CONTACT_RECOVERY.md). `npm run recovery:live -- --report-only` reads this run's saved isolated data; its ignored baseline exports are required. It never opens the running app's database. `--run` and `--candidate-followup` perform bounded public work in the separate pilot database and require those actual exports; they are not fresh-clone sample-data commands.

## Live research and official state coverage

**Latest live pilot:** five Las Vegas leads used ten SerpApi searches under the existing Free Plan; 239 credits remain as checked after the run. No new supported contacts or official websites were established. An incorrect directory substitution was rolled back, and completed search/page evidence is now retained at budget limits. The pilot approval is revoked. See [the measured result and fixes](docs/SERPAPI_PILOT.md). Work remains focused on lead generation and enrichment.

On **Dizzle - Enrichment**, open **Live research providers & approvals**. Put optional SerpApi/Openmart keys only in local `.env`; save reviewed quote/credit/request/money limits, test the connection/quota, deliberately enable the provider and separately approve a bounded selected-lead or workspace pilot. A key alone never dispatches. Existing Start Search + Full Enrichment and Retry Missing Fields use the approved source through current jobs/tools. Unknown outcomes hold their reservation and block duplicate spending. Actual vendor billing stays unconfirmed; public fees and metered estimates are separate in UI/API/export. Openmart pending batches resume automatically from durable checkpoints.

Use **Nevada & North Carolina official records** for the actual Nevada retailer PDF/cursor import or an authorized NC SOS/DOR CSV/JSON file. Preserve publication date, raw source IDs and physical state; a registry jurisdiction or tobacco listing is not an owner, purchasing manager, current-license check or store category. NC needs a permitted file; no restricted interface is scraped.

**Earlier baseline:** fifty actual records were prepared (25 Nevada/25 Charlotte), not researched by a metered provider. Both keys were absent during that phase; the first supplied-key account check later reported 250 remaining searches and zero monthly usage. Openmart remains unconfigured. The separate real Nevada importer validated fifty normalized records and three strict name/address matches. No contact gain is inferred from those licensing matches. Run `npm run live-research:validate -- --report-only` to read that saved report; `--prepare` uses actual API/previous Charlotte exports, and `--import-nevada` validates the fixed public source in an isolated DB. These commands never run paid lookup calls. See [implementation/results](docs/LIVE_RESEARCH.md).

## PostgreSQL/PostGIS + Redis/BullMQ mode

Install Docker Desktop (not available on the original development machine), then:

```powershell
docker compose up -d --wait
```

Change `.env` to `RUNTIME_MODE=postgres`; keep the example DATABASE_URL/REDIS_URL for local Compose. Run `npm run dev`. The API owns migration/seed startup and outbox dispatch; a separate BullMQ worker waits for API readiness. Redis uses AOF persistence and `noeviction`; PostgreSQL data uses a named volume. Changing POSTGRES_PASSWORD requires updating DATABASE_URL too.

For an existing PostgreSQL deployment, use a migration owner for migrations and a distinct, non-superuser application role for runtime. Grant only the required tables/sequences. RLS uses transaction-local `app.workspace_id` and is forced on tenant tables. The Compose user is a **local development superuser**, not a production role.

## Commands

| Command                                | Purpose                                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `npm run dev`                          | Next.js + API; additionally starts a worker in postgres mode                              |
| `npm run check`                        | Type checking, lint, unit/integration tests, fresh migration validation                   |
| `npm run build`                        | Production Next.js build                                                                  |
| `npm run test:e2e`                     | Isolated local server on 3100/4100 and browser tests                                      |
| `npx playwright install chromium`      | Install browser if missing                                                                |
| `npm run db:migrate`                   | Apply checksummed migrations; stop portable API first                                     |
| `npm run db:seed`                      | Idempotent configuration seeds                                                            |
| `npm run db:validate`                  | Fresh in-memory PostgreSQL migration/seed/reapply validation                              |
| `npm run test:infrastructure`          | Opt-in PostgreSQL/PostGIS + Redis/BullMQ integration test                                 |
| `npm run discovery:live`               | Bounded Charlotte OSM evaluation in a separate validation DB; may report upstream failure |
| `npm run discovery:live -- --overture` | Bounded Charlotte Overture evaluation, plus San Diego geography validation                |
| `npm start`                            | Production-mode launcher after build; requires real secrets/auth configuration            |

Do not expose the application to the internet in local demo mode. For production-mode execution, set `LOCAL_DEMO=false`, `SESSION_SECRET` and `INTERNAL_API_TOKEN` to independent random values of at least 32 characters, `APP_ORIGIN` to the exact HTTPS application origin, and `APP_ACCESS_TOKEN` to a strong administrator token. Bootstrap sign-in uses a signed, expiring HttpOnly cookie and a single seeded administrator. Multiuser OIDC, invitations, account administration, distributed login throttling, and deployment hardening remain future work. Run behind HTTPS; Secure cookies are required in production.

## Layout

```text
apps/
  web/           Next.js App Router, responsive UI, authenticated API proxy
  server/        TypeScript API, workspace service, workflow runner, outbox
  worker/        BullMQ consumer (infrastructure mode)
packages/
  core/          Zod contracts, state machine, dedup/scoring/CSV functions
  db/            Drizzle typed tables, SQL migrations, seeds, DB adapters
  agents/        Agent registry, permission-checked harness, model contracts
  providers/     Discovery and enrichment adapter contracts, mock fixtures
scripts/         Cross-platform local process launcher
tests/           Unit, database integration, infrastructure, Playwright E2E
docs/            Specification, architecture, status, roadmap, decisions
```

The API and worker share application code; this is a modular monolith with a worker process. Frontend primitives follow shadcn/ui’s source-owned Radix/CVA pattern; results use TanStack Table and charts use Recharts. Phase 2 adds paged discovery, Census/FIPS geography, DuckDB extraction, and source management. Phase 3 adds bounded website contact/role research, syntax/MX checks, persistent contact jobs and human evidence review. Phase 4 adds source settings/imports, conservative identity matching, permitted rendering, source attribution and actionable field coverage. Restricted SmokeShops.com crawling, paid enrichment/verification, commerce/SEO operations and communications remain out of scope.

Validation collected **27 real Charlotte-area businesses** through four Overture queries, explicitly marked partial coverage. Repeating the sample matched all 27 and inserted zero new locations. San Diego’s Census boundary was resolved and partitioned. OSM collected zero records because its public endpoint returned HTTP 502. See [live validation](docs/LIVE_VALIDATION.md) and [source audit](docs/SOURCE_ACCESS_AUDIT.md) for exact evidence and limitations.

See [phase status](docs/PHASE_STATUS.md), [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md), and [provider integrations](docs/PROVIDER_INTEGRATIONS.md) for exact implementation and verification boundaries.
