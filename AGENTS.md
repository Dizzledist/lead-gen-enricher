# BusinessOS engineering rules

Read docs/PROJECT_SPEC.md, docs/PHASE_STATUS.md, and docs/DECISIONS.md before changing scope.

- Work on a feature branch. Keep the application runnable. Do not overwrite user changes.
- Phase 4 permits configured public website research, DNS checks and reviewed licensed CSV/JSON imports alongside the Phase 2 public discovery adapters. Read docs/PHASE4_SPEC.md for the current scope. SerpApi/Openmart have implemented HTTP transports gated by server credentials, deliberate admin enablement, checked quota, reviewed cost ceilings and an explicit bounded database approval. Other commercial transports remain disabled. The user authorized one pilot of at most ten SerpApi searches across five selected Las Vegas leads using existing Free Plan credits, with no purchases or outreach. Its persisted location scope, cap and expiry remain authoritative; this is not approval for future or broader runs. Keep work focused on lead generation and enrichment. Preserve Phase 1 mock mode and keep it separate from real data. Never invent collected businesses, owners, emails, verification, or business performance. Keep `isExample`, EXAMPLE labels, reserved `.example` domains, and source evidence throughout UI and export for fixtures.
- The five-lead/ten-search pilot is complete and its approval is revoked. It used ten existing free credits and established no new supported contacts or official websites. Read docs/SERPAPI_PILOT.md before proposing further work; old approval does not authorize more searches.
- No unapproved metered provider calls. An environment variable alone must never enable a paid lookup; preserve durable reservations, scoped approvals, current permissions, deduplication and uncertain-outcome holds. Live emails, texts, calls, AI voice and postcards remain disabled.
- Never bypass source access restrictions, authentication, paywalls, CAPTCHAs, explicit blocking, or provider policies. Review actual access terms before building a crawler.
- Workspace membership and permissions must be checked at the service boundary. Every business query must have a workspace predicate and use a transaction-local RLS context. Use composite tenant foreign keys. Never trust workspace or actor identifiers from the browser.
- The master orchestrator follows the same tool boundary as department agents. No unrestricted SQL, filesystem, credential, or communication tools. Tool input and output must be validated.
- Prefer deterministic code for queries, API calls, scheduling, extraction, and duplicate detection. Add reasoning only where it improves an explicitly defined task.
- Persist jobs, checkpoints, audit events, and source evidence. Maintain leases, fencing, transactional writes, outbox delivery, and idempotency. Test recovery and races when changing execution.
- Preserve distinct physical locations. Shared names, phone numbers, or domains alone do not establish duplicates. Ambiguous matches require review.
- Separate store-fit from contact-confidence scores. Published store email is not a verified purchasing contact. Registered agent is not automatically an owner.
- Keep provider adapters and business module configuration reusable. Cheddr/HITT operations stay unimplemented until requested.
- Secrets belong in environment configuration. `.env`, runtime data, and build/test artifacts are ignored. Commit the dependency lockfile.
- SQL migrations are authoritative. Never edit an applied migration; add a migration. Drizzle types must stay aligned for implemented entities.
- Run `npm run check`, `npm run build`, and relevant Playwright tests. Infrastructure checks require PostgreSQL/PostGIS and Redis; do not report skipped checks as passing.
- Update the phase status, decisions, architecture, and integration documentation with material changes. Clearly label implemented, simulated, planned, blocked, and unverified behavior.
- The UI uses ordinary forms, filters, tables, and buttons. Conversational prompts must never be required to operate the system.

No automatic delegation is required for routine development. These are product architecture rules, not a request to create independent coding agents.
