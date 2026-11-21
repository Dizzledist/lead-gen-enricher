# Architecture

BusinessOS is a TypeScript modular monolith with a Next.js frontend and a durable workflow service. Infrastructure mode adds a separate queue worker. Business workspaces, permissions, agent definitions, and module configuration are database records; adding a workspace does not create a new application.

```mermaid
flowchart LR
  User[Forms / tables / controls] --> Web[Next.js App Router]
  Web -->|Signed session + internal credential| API[Workspace API]
  API -->|Membership / role / scope checks| DB[(PostgreSQL)]
  API --> Outbox[Transactional outbox]
  Outbox --> Redis[(Redis / BullMQ)]
  Redis --> Worker[Workflow worker]
  Worker --> Harness[Agent harness]
  Harness --> Tools[Validated permission-checked tools]
  Tools --> Mock[Mock discovery adapter]
  Worker -->|Checkpoints / leases / audit / provenance| DB
  Harness -. future .-> Models[OpenAI / Anthropic adapter contracts]
```

The global master orchestrator delegates workflow definitions to business agents; business agents coordinate department tasks. It is a registry/configuration hierarchy in Phase 1, not autonomous model-to-model conversation. A deterministic `lead-discovery-v1` runner assigns work to Dizzle discovery and calls the approved mock tool. The enrichment agent is configured but has no live tools. No LLM is required for this predictable workflow.

The runner resolves the workspace’s assigned agent instance and database grants at execution time. A new business can reuse the discovery definition and workflow key by adding workspace, membership, workflow, agent-instance, and tool-grant records. An integration test executes exactly that configuration-only expansion without a business-specific code path.

## Responsibilities and boundaries

- **Web:** traditional controls, workspace navigation, state display, search validation, source/evidence inspection, and same-origin CSV delivery. Never receives service secrets or model credentials.
- **API:** authenticates a trusted session actor, checks membership/role permissions, validates input, creates jobs and outbox entries transactionally, enforces state transitions, scopes every query, and records audit events.
- **Workflow runner:** claims a job using an expiring token, advances six atomic steps, stores checkpoints and output, and rejects work from stale tokens after pause/cancel/recovery. The runner uses the same DB grants and tool registry as the harness.
- **Provider layer:** source-specific contracts. Phase 1 never makes an external discovery/enrichment/model call.
- **Data layer:** PostgreSQL constraints, composite workspace foreign keys, forced RLS, checksum-validated migrations, Drizzle operational types, and explicit SQL for transaction/lease operations.

## Persistence and recovery

Creation commits the workflow execution, task, discovery job, audit event, and outbox notification in one transaction. Idempotency keys are workspace-scoped and serialized with an advisory lock; reuse with another configuration returns a conflict. An outbox dispatcher publishes using the outbox ID as BullMQ job ID, then marks delivery. If delivery is uncertain, replay is safe. A reconciliation pass restores missing queue notifications. BullMQ retries transport failures; the domain runner caps its own attempts at three and records failures. Explicit retry resets the attempt count while preserving committed progress.

Each step commits data changes, its audit event, and checkpoint together under a row lock and lease-token check. Pause/cancel clears the token; a previously running worker cannot commit further steps. Resume requeues from the stored checkpoint. Lease expiration permits a fresh worker to recover. Adapter calls use a 15-second AbortSignal timeout; the current mock honors cancellation. Future providers must honor the same contract and support bounded page-level checkpoints. Long-running live steps will require lease heartbeats before enabling them.

Portable mode runs file-backed PGlite and a database-polling runner in the **same API process** because PGlite’s data directory must have one owner. It retains actual PostgreSQL constraints and transactions while avoiding required external services. It omits PostGIS, Redis, and multi-instance execution. Browser closure has no effect. This is an explicit development convenience, not a silent production fallback.

## Isolation and authentication

Next.js uses an HttpOnly, SameSite=Strict signed session (8-hour expiry) when local demo is off. A same-origin check protects writes. The loopback API requires an internal bearer credential and trusted actor header; arbitrary browser actor headers are never forwarded. Local demo impersonates a seeded administrator only in development. The bootstrap token login is a single-administrator foundation; production identity management is incomplete.

Each service query first checks workspace membership and a role permission, then opens a transaction with `set_config('app.workspace_id', ..., true)` and explicit workspace predicates. Forced RLS supplies defense in depth for non-superuser roles. Global configuration catalogs contain no private lead data. Tenant relationships use composite foreign keys to prevent cross-workspace links. Superuser connections bypass RLS and are for local/migration administration only.

## Scale path

Scale stateless Next/API replicas and BullMQ workers against PostgreSQL/Redis once production identity and operational hardening are completed. Add cursor-based API pagination, worker heartbeats, per-provider rate limiting, budget reservation, centralized telemetry, and source-safe egress for real data. Scheduled jobs and event schemas exist, but a scheduling UI/dispatcher and arbitrary workflow builder are not yet implemented.

References: [PGlite persistence](https://pglite.dev/docs/filesystems), [BullMQ idempotence](https://docs.bullmq.io/patterns/idempotent-jobs), [BullMQ production requirements](https://docs.bullmq.io/guide/going-to-production), [BullMQ shutdown](https://docs.bullmq.io/guide/workers/graceful-shutdown).
