# Agent harness

The reusable harness lives in `packages/agents`. It is intentionally small: registry/configuration, validated tools, authorization, model contracts, and workflow-facing functions. The workflow service owns durable state rather than hiding execution inside an LLM conversation.

## Current hierarchy

```text
Master Orchestrator
├── Dizzle Business Agent
│   ├── Lead Discovery Agent       grants: discovery.mock / discovery.osm / discovery.overture
│   └── Contact Enrichment Agent   configured: no live tools
├── Cheddr Business Agent          planned
└── HITT Business Agent            planned
```

Future sales research, outreach, SEO, and analytics agents use the same contracts. Their operational tools are not implemented. Master/business agents have delegation capability metadata; model-based autonomous planning/delegation execution remains planned.

## Tool execution

Tools declare ID, Zod input/output schemas, approval requirement, and an execution function. The context includes the business workspace, agent, registered workflow key, abort signal, and tools granted to that workflow. The harness requires the intersection of these scopes. A tool can never grant itself access, and a caller-supplied approval ID does not authorize a restricted action. Approval-required execution is disabled until an approval store, expiration, action hash, and decision checks are implemented.

The worker checks enabled database agent/tool grants before invoking the harness. There are no arbitrary database, shell, filesystem, secret-reading, credential, email, SMS, or voice tools. Provider adapters receive structured inputs, not general infrastructure access. Future tools must support per-source egress allowlists, limits, budget reservations, audit receipts, and cancellation.

Phase 2 adds validated paged discovery tools. Each call receives a Census boundary, unique partition, source cursor, bounded page size, pinned release where applicable, and AbortSignal. The workflow checks both database tool grants and per-workspace source enablement. Job and provider leases renew during network steps; stale/pause/cancel tokens cannot commit a page. Raw/normalized observations, source counters and cursors commit together. The master agent has no bypass.

## Persistent infrastructure

`tasks`, `workflow_executions`, `discovery_jobs`, `agent_runs`, and `audit_events` record work. Progress and output commit at bounded checkpoints. Attempts, leases, and fencing handle interruption; failures are visible and retryable. The UI polls persisted state rather than depending on a browser-owned process. `ai_usage`, `approvals`, `scheduled_jobs`, and workflow definitions provide expansion points. AI cost/token rows are not fabricated for deterministic workflows; actual token counts and costs must be recorded when model transports are enabled.

## Model contracts

`ModelAdapter.generate` accepts system instructions, structured input/schema, output-token limit, timeout, and AbortSignal. It returns structured output plus provider/model identity, token usage, and cost in integer micro-units. `MockModelAdapter` is deterministic. `ConfigurableModelAdapter` supports either OpenAI or Anthropic through an injected transport; both live transports are currently disabled. Credentials must be resolved server-side only. A model response must pass the caller’s Zod schema before it can affect persistent state or invoke another tool.

## Implemented vs designed

Implemented: registry, business scope, grants, validated mock tool execution, task/run history, six-step workflow, retries, timeout, pause/resume/cancel, checkpoints, audit events, and visible workflow counts.

Designed/schema-only: general autonomous delegation, knowledge retrieval, model-backed research, token budget reservations/ledgers, recurring schedules, arbitrary workflow builders, approval execution/escalation, and provider performance dashboards. These are not live features.

## Phase 3 enrichment harness

`contact-enrichment-v1` extends the same `executeTool` boundary used by discovery. The Enrichment Orchestrator evaluates existing source claims; Website Research uses `research.website`; Contact Verification uses `research.verify`; Evidence/Owner evaluators use `research.evaluate`. Search and Business Identity agent definitions have no live tools. DB instance enablement and per-workspace/workflow grants intersect with registry tools, validated inputs and Zod outputs. No master bypass or arbitrary SQL/network/credential tool is exposed.

Execution is deterministic. No AI provider is contacted; ambiguity remains a human review task. Claims retain independent identity/association confidence and cannot acquire deliverability from model output. Optional future model output must pass the structured schemas and the same authorization boundary.

## Phase 4 research tools

The existing search specialist receives `research.search`; identity receives `research.identity` and `research.directory`. The same workspace/agent/workflow grant intersection and strict input/output schemas apply. The orchestrator has no unrestricted SQL, filesystem, credentials or communications tool. Network text is evidence, never executable instructions. Deterministic code handles query generation, matching, caching and scheduling; no model call is activated. Production paid search remains hard denied, while controlled EXAMPLE runtime injection tests query/cache/supporting-page behavior. Source failures persist diagnostics and independent stages may continue under the existing lease/fence.

## Unified research coordination

Unified lead research adds a deterministic parent coordinator around existing discovery and contact workers. It exposes no SQL, filesystem, secret or communication tool to agents. Parent planning snapshots workspace settings, checks current permission, atomically creates existing child jobs/outbox entries and reports persisted progress. Children still use the validated tool/grant intersection, active-token fence, source restrictions and evidence contracts. Agent instances are resolved by workspace and definition, rather than assuming a shared instance ID. No model transport or outreach was enabled.

## Contact recovery boundary

Website resolution executes inside `contact-enrichment-v1` using the existing validated website/evaluation tools and current agent/workspace/workflow grants. Candidate lookup, scheduling, extraction and matching are deterministic. New proposal/approval actions create the same durable parent/child jobs and outboxes; no independent agent runner, model call or unrestricted tool was introduced. Host budgets, cancellation and worker fences remain authoritative. Fixture-only search exercises the existing search boundary; no credential or preparation setting unlocks live paid calls. The reviewed Colorado import is an authenticated fixed-source service operation, not a general agent downloader. External distributed execution remains unverified.

## Live research authority

The implemented SerpApi/Openmart paths run inside existing `research.search`/`research.identity` grants, validated input/output and fenced job contexts. Supporting pages separately require `research.website`. Deterministic query planning, matching, scheduling and extraction remain; no model, unrestricted network/SQL/filesystem/credential or communications tool was added. `MeteredService` adds a durable economic authorization boundary around allowed provider operations; a key, UI toggle or legacy budget object alone is insufficient. Its explicit fixture mode requires an injected marked fixture transport outside production and cannot dispatch a real client. Pending external tasks persist their IDs and requeue current jobs; no independent agent runner exists. Fixed official state imports are authenticated user/service operations, not arbitrary agent downloads.
