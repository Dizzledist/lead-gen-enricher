# Recommended next development prompt

Continue BusinessOS from `feat/businessos-phase-1`. Read AGENTS.md, docs/PROJECT_SPEC.md, docs/PHASE_STATUS.md, and docs/DECISIONS.md first.

First run and fix the PostgreSQL/PostGIS + Redis/BullMQ integration suite on provisioned infrastructure. Verify least-privilege runtime RLS, queue outage/restart recovery, transactional outbox delivery, migration serialization, and backup/restore. Keep portable mode working. Replace bootstrap authentication with an appropriate multiuser identity/session flow before any hosted production release.

Then implement Phase 2 permitted discovery adapters. Inspect and document SmokeShops.com’s actual access rules, terms, public listing fields, and permitted collection scope before writing its crawler; keep it disabled if permission is unclear or access is blocked. Implement Overture Places geographically filtered extraction against a pinned release and an attributed, rate-limited OSM adapter. Support nationwide/state/multi-state/city/county/ZIP/radius selection with real geography. Add safe egress/SSRF controls, resource limits, durable source-page cursors, robots/rate-limit handling, per-field provenance, and source-specific license metadata.

Preserve physical locations, workspace isolation, idempotent checkpoints, ambiguous duplicate review, explicit mock labeling, and separate scores. Do not invent email addresses, owners, verification, or provider results. Add realistic recorded fixtures and integration/browser tests. Update all affected documentation with implemented, blocked, simulated, and verified status.

Do not activate paid APIs, commercial enrichment, or any live email, SMS, call, AI voice, or postcard outreach. Cheddr/HITT operational modules remain out of scope.
