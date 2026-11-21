# Recommended next development prompt

Continue BusinessOS from `feat/businessos-phase-2`. Read AGENTS.md, docs/PROJECT_SPEC.md, docs/PHASE2_SPEC.md, docs/PHASE_STATUS.md, docs/LIVE_VALIDATION.md, docs/SOURCE_ACCESS_AUDIT.md, and docs/DECISIONS.md first. Preserve the working Phase 1 mock mode and Phase 2 source-backed discovery.

First run and fix the PostgreSQL/PostGIS + Redis/BullMQ integration suite on provisioned infrastructure. Verify least-privilege runtime RLS, queue outage/restart recovery, transactional outbox delivery, migration serialization, and backup/restore. Keep portable mode working. Replace bootstrap authentication with an appropriate multiuser identity/session flow before any hosted production release.

Phase 3 should first provision and validate a reliable approved OSM endpoint, add larger-scale source operational tests and transport byte/request telemetry, improve resumable budget expansion and source retries, and validate more real geography boundaries without launching an unapproved nationwide extraction. Overture's bounded live sample works; do not replace it with fixtures or hardcode a release date. SmokeShops.com remains blocked unless a new source-access review establishes permission; do not evade its robots exclusions.

Then implement permitted public business-website contact research as a separate evidence-driven workflow: homepage/contact/about/team/wholesale/partnership pages, bounded safe egress, robots/terms handling, durable cursors, published business email/phone/person-role evidence, and field-level source/time attribution. Do not invent emails or equate a registered agent with an owner/buyer. Keep store contact, person identity confidence, and deliverability verification separate. Verification and Research Exhausted statuses must reflect actual completed checks.

Preserve physical locations, workspace isolation, idempotent checkpoints, ambiguous duplicate review, explicit mock labeling, and separate scores. Do not invent email addresses, owners, verification, or provider results. Add realistic recorded fixtures and integration/browser tests. Update all affected documentation with implemented, blocked, simulated, and verified status.

Do not activate Openmart, Clay, commercial enrichment, paid verification, or any live email, SMS, call, AI voice, or postcard outreach without a later explicit scope change. Cheddr/HITT operational modules remain out of scope. Commit completed, verified work to a new feature branch and document unrun infrastructure checks honestly.
