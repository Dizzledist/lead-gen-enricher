# Recommended next development prompt ? Phase 4 reliability and research coverage

Continue from the committed Phase 3 branch. Read AGENTS.md, PHASE3_SPEC.md, PHASE_STATUS.md, LIVE_VALIDATION.md, SOURCE_ACCESS_AUDIT.md, ARCHITECTURE.md and DATA_MODEL.md; inspect actual code and preserve user changes. Keep public discovery and contact research runnable.

1. Provision PostgreSQL/PostGIS and Redis in CI/a test environment. Test enrichment outbox delivery, stale leases, fencing, worker restarts, races, Redis loss and real RLS using a non-superuser role. Do not claim these paths tested until executed.
2. Measure contact queries, pagination/counts, export memory, per-host throughput, resource limits and restart recovery with a synthetic nationwide dataset. Preserve EXAMPLE provenance. Harden precise transport byte/request telemetry, provider cooldown controls and per-field retry/budget UX.
3. Add a review queue for cross-domain canonical website moves, ambiguous roles, corporate-vs-location contacts, multiple owners, blocked/JavaScript-only pages and conflicting evidence. Any rendered-browser transport must enforce the same DNS pinning, robots, redirects, response budgets and cancellation on every subrequest; never bypass challenges.
4. Improve deterministic extraction and associations using controlled fixtures. Evaluate a schema-validated AI ambiguity tool only if separately authorized/configured. Keep identity, association, deliverability and consent separate.
5. Select at most one optional permitted search/identity provider for a concrete proposed integration. Review actual access terms; implement preflight quote/spend reservation, explicit enablement/approval and accounting before any live paid request. Keep every other commercial provider disabled. Do not scrape search engines or restricted registries.
6. Run all existing tests, browser tests, type/lint/format/migration/build checks. Repeat a small permitted live sample only when needed, with source-level measured outcomes and clear limits. Update docs and commit on a new feature branch.

No outreach, campaigns, emails, SMS, calls, AI voice, postcards, CRM/invoice changes, Zoho/ShipStation changes or Cheddr/HITT implementation are included. SmokeShops.com remains blocked. Nationwide capability is not exhaustive geographic coverage.
