# Provider integrations

No paid APIs, real discovery integrations, crawling, contact verification, or outreach are activated in Phase 1. The only operational discovery adapter returns deterministic **synthetic fixtures**. Future provider configuration must live server-side and be authorized by workspace, workflow, agent grant, source permission, and budget.

| Provider                                                                                      | Status                                | Enablement requirements                                                                                                                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Example directory                                                                             | Implemented, simulated                | Always clearly label fixtures; reserved domains, no identity/deliverability claims                                                                    |
| SmokeShops.com                                                                                | Blocked pending source/access review  | Inspect actual robots rules, terms, permitted listing pages/fields, pagination and URLs before full Playwright/Crawlee collection; no paid contact DB |
| Overture Maps                                                                                 | Adapter contract/planned              | Pin Places release, inspect schema and source-specific licenses; bounded geographic extraction via DuckDB; record release/source attribution          |
| OpenStreetMap                                                                                 | Adapter contract/planned              | Permitted extract/API use, fair-use limits, attribution and applicable ODbL requirements                                                              |
| Business websites                                                                             | Planned                               | Public pages only; robots/terms, safe HTTP egress and content/page limits; source URL/time per field                                                  |
| Search / SerpApi-equivalent                                                                   | Planned                               | Explicit API configuration, targeted queries, provenance, budget and provider policy review                                                           |
| Openmart / OpenCorporates / state registries                                                  | Planned                               | State/source capability mapping and identity-role evidence; registered agent ≠ owner/buyer                                                            |
| State tobacco/vape licensing                                                                  | Planned                               | Jurisdiction-specific access/terms, release dates and identity interpretation                                                                         |
| Data Axle / Salesgenie / Clay / FullEnrich / Apollo / People Data Labs / Hunter / RocketReach | Planned, paid disabled                | Explicit activation and credentials, cost quote/reservation, permitted use, confidence/field stop rules                                               |
| Email and phone verification                                                                  | Planned                               | Verification evidence/status/time; separate deliverability from person/business identity; classify mobile/landline/VoIP without assuming consent      |
| OpenAI / Anthropic                                                                            | Interfaces/configurable adapters only | Injected live transport, explicit configuration, output validation, model/version choice, budgets and actual usage logging                            |
| Email / SMS / calls / AI voice / postcard                                                     | Disabled                              | Product/jurisdiction eligibility, suppression/consent/policy checks, exact approval, spend/time-zone controls; no Phase 1 activation                  |

## Source adapter contract

Discovery providers expose ID, kind, enabled state, and `discover(config, signal)`. The job persists configuration and source observations. Phase 2 should extend this to bounded pages with durable cursors before using long crawls. Keep provider-specific parsing outside the workflow engine. An unavailable source should produce a recorded limitation; other configured, approved sources should continue under explicit failure policy.

Capture source ID, external listing ID, listing URL, observation timestamp, license/release metadata, raw payload, and per-field evidence. Phone/email visibility does not imply ownership, deliverability, consent, or outreach eligibility. Social profiles and optional contact fields should be retained only when actually returned by the source.

## Research waterfall

Public business website → search → identity records → optional commercial providers. `EnrichmentProvider` and `enrichmentWaterfall` define a minimal field-resolution contract; the helper skips paid providers, checks capabilities, and stops after fields resolve. Confidence-based termination, upfront paid quotes/reservations, public-page crawlers, real providers, and research-exhausted execution remain planned. Do not activate a paid provider with the helper’s current post-result budget check.

## Outreach design boundary

`outreachPlan` represents all five touches and relative timing. `outreachEligibility()` always denies. Environment flags attempting to enable live providers or live outreach are rejected on startup. A simulated “prepare outreach” search creates a pending review record; it cannot enroll a lead or send anything. The system does not claim that a general-purpose communications provider accepts hemp, kratom, or vape promotions.

The current phase makes no legal/policy eligibility determination. Source terms and communications authorization must be reviewed against actual providers, jurisdictions, products, use, and current requirements during implementation.
