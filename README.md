# BusinessOS

A working Phase 1 foundation for a multi-business operating system, starting with Dizzle Distribution’s **mock Lead Engine**. All discovered locations are synthetic examples. No provider API calls or live outreach occur.

## Run locally

Prerequisite: Node.js 22.14+ (developed on Node 24) and npm.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Open **http://127.0.0.1:3000**. The launcher starts Next.js and the local API. The API automatically applies migrations and seeds three workspaces. Local demo authentication is enabled only outside production. Use the exact loopback origin printed above.

Open **Dizzle Distribution → Lead Engine**, keep Charlotte / North Carolina / Smoke shops + Vape shops / Research only, preview, then start. The job produces **10 source fixtures → 8 distinct example locations**, with source evidence and separate scores. Pause/resume/cancel are available while running; completed jobs link to a filterable table and CSV export. Close the tab and reopen Workflows: the API continues processing independently.

Portable mode stores PostgreSQL data in `.data/postgres`. One API process must own that directory; stop it before running database CLI commands against the same directory. Portable execution is for local development, not multi-instance production. On a crash, a running job resumes once its 30-second lease expires. Stopping all services suspends work; queued jobs persist on disk.

## PostgreSQL/PostGIS + Redis/BullMQ mode

Install Docker Desktop (not available on the original development machine), then:

```powershell
docker compose up -d --wait
```

Change `.env` to `RUNTIME_MODE=postgres`; keep the example DATABASE_URL/REDIS_URL for local Compose. Run `npm run dev`. The API owns migration/seed startup and outbox dispatch; a separate BullMQ worker waits for API readiness. Redis uses AOF persistence and `noeviction`; PostgreSQL data uses a named volume. Changing POSTGRES_PASSWORD requires updating DATABASE_URL too.

For an existing PostgreSQL deployment, use a migration owner for migrations and a distinct, non-superuser application role for runtime. Grant only the required tables/sequences. RLS uses transaction-local `app.workspace_id` and is forced on tenant tables. The Compose user is a **local development superuser**, not a production role.

## Commands

| Command                           | Purpose                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`                     | Next.js + API; additionally starts a worker in postgres mode                   |
| `npm run check`                   | Type checking, lint, unit/integration tests, fresh migration validation        |
| `npm run build`                   | Production Next.js build                                                       |
| `npm run test:e2e`                | Isolated local server on 3100/4100 and browser tests                           |
| `npx playwright install chromium` | Install browser if missing                                                     |
| `npm run db:migrate`              | Apply checksummed migrations; stop portable API first                          |
| `npm run db:seed`                 | Idempotent configuration seeds                                                 |
| `npm run db:validate`             | Fresh in-memory PostgreSQL migration/seed/reapply validation                   |
| `npm run test:infrastructure`     | Opt-in PostgreSQL/PostGIS + Redis/BullMQ integration test                      |
| `npm start`                       | Production-mode launcher after build; requires real secrets/auth configuration |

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

The API and worker share application code; this is a modular monolith with a worker process, not a network of autonomous microservices. Frontend primitives follow shadcn/ui’s source-owned Radix/CVA pattern; results use TanStack Table and charts use Recharts. Actual crawlers, DuckDB extraction, provider SDKs, and commerce/SEO operations are deferred to Phase 2+.

See [phase status](docs/PHASE_STATUS.md), [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md), and [provider integrations](docs/PROVIDER_INTEGRATIONS.md) for exact implementation and verification boundaries.
