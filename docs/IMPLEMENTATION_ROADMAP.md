# Implementation roadmap

December 3, 2026 update: [the development handoff and ordered next phases](../chat.md) records the current roadmap. The five-lead SerpApi pilot completed with ten searches and zero supported new contacts/official websites; its approval is revoked. Prior configuration-blocked descriptions below are historical. Improve discovery/site precision, permitted data coverage and contact quality, then run a newly approved measured comparison and verify external infrastructure before scale/hosting. Outreach remains deferred. See [the pilot report](SERPAPI_PILOT.md).

Current status: guarded real research clients and official state-source coverage extend contact recovery. See LIVE_RESEARCH.md for the configuration-blocked pilot and actual Nevada validation. One Start Search hands canonical discoveries to existing enrichment workers, with persistent progress, evidence and backfill. See [phase status](PHASE_STATUS.md) and [live validation](LIVE_VALIDATION.md) for measured results and limits.

## Implemented foundation

Phases 1-2 provide workspace isolation, deterministic agent/tool grants, persistent jobs/outboxes/checkpoints, public Overture/OSM discovery, geographic scope, conservative location deduplication, provenance, review and CSV export. Mock examples remain separate. OSM reliability is limited; SmokeShops.com remains blocked.

Phase 3 adds permitted public website/role/contact research, syntax/MX checks, phone formatting, confidence dimensions, cached evidence and human review. Phase 4 adds saved research sources, reviewed dataset imports, conservative legal-entity matching, bounded permitted rendering, source attribution and actionable field coverage. No purchased provider or model transport is active.

The unified extension adds a persistent parent state machine, default discovery plus enrichment, selected research goals/providers, total request budgets, real-lead backfill and dashboard/evidence drill-down. It reuses existing workers and keeps category review, incomplete fields and access restrictions visible.

## Next: infrastructure and contact coverage

1. Provision isolated PostgreSQL/PostGIS and Redis tests with constrained runtime roles. Validate forced RLS, competing workers, lock order, stale-token rejection, outbox replay, worker restarts and Redis outages. Portable mode is not distributed production proof.
2. Website correction/review and the Colorado historical licensing API are implemented. Next obtain current permitted Nevada/North Carolina identity/license data, review ambiguous corporate/location evidence and evaluate separately authorized live search. Preserve distinct locations and registered-agent/officer roles.
3. Improve cursor pagination, exact full-selection counts, dataset matching beyond the 500-row source window, large target scans and synthetic national throughput. Retain fixture provenance; no national live crawl is implied.
4. Guarded SerpApi/Openmart transports, approvals and reservations are implemented. Configure reviewed accounts and permitted NC data, approve a small pilot, measure real useful contacts and reconcile actual billing before wider use. Other commercial transports remain disabled.
5. Complete multiuser identity, deployment hardening, telemetry, backup/restore and retention before hosted production use.

## Deferred outreach and business modules

Outreach preparation, campaigns and live email/SMS/calls/AI voice/postcards remain unimplemented and disabled. Any later outreach phase needs its own explicit scope, provider/jurisdiction eligibility, suppression, consent where required, approval binding and spend controls. No current workflow enables it.

CRM/accounting/invoice integrations and Cheddr/HITT operations remain unchanged. Scheduling, general autonomous planning, SEO/content/commerce modules and additional business tools are future work.
