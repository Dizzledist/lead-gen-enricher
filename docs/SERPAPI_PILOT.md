# SerpApi five-lead pilot - November 25, 2026

The user explicitly approved at most **ten SerpApi searches across five existing Las Vegas leads**, using existing credits, with no provider purchases or outreach. Work remains limited to lead generation and enrichment.

## Measured outcome

The actual account reported **Free Plan, $0 monthly price, 249 searches remaining and one already used** before this pilot. The app persisted a selected-location, one-hour approval and a provider-wide ten-request cap. Both the reviewed per-lookup estimate and fee budget were $0; credit units and request limits remained positive and enforced.

The app completed **ten successful searches**, two per location. The account check afterward reported **239 remaining and eleven used**, consistent with ten pilot credits. The approval was then revoked. SerpApi remains configured/enabled, but there is no active authorization for further searches and the cumulative pilot ceiling is exhausted. Openmart and other commercial sources were not used.

The two-query allowance was consumed by website/email strategies. Owner/buyer goals remained requested, but further queries were limited by the shared cap; supporting pages could still supply explicit roles if accessible. This is not exhaustive owner/buyer research or a fifty-store pilot.

| Measure                                              | Result                                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| Existing real locations researched                   | 5                                                                      |
| SerpApi searches / successful responses              | 10 / 10                                                                |
| Additional searches during cache-only follow-up      | 0                                                                      |
| New supported business emails                        | 0                                                                      |
| New supported owners / buyers / person-email matches | 0 / 0 / 0                                                              |
| New email candidates retained                        | 0                                                                      |
| Official websites recovered after quality review     | 0                                                                      |
| Incorrect directory-to-website substitution          | 1, detected and rolled back                                            |
| Incremental provider purchases / fees                | No purchases; $0 under the observed Free Plan                          |
| Metered fee reservations                             | $0; vendor invoice reconciliation remains unimplemented                |
| Research operations                                  | 81 cumulative in the main workflow, plus 5 in the correction follow-up |
| Model fees / compute costs                           | $0 / unmeasured                                                        |

Logical research operations are not a measured total of all DNS, HTTP-range, or browser-internal network traffic. Completion describes execution and does not verify current store operation, category, ownership or email deliverability.

## Per-location result

| Existing candidate               | Observed limitations                                                                                                                                                                                                                                      | Final result                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| CBD Emporium                     | Saved page produced insufficient usable HTML. The indexed BtrBrands candidate and several directories prohibited access; another profile returned 403.                                                                                                    | Original URL retained; no supported contacts.                                       |
| Dr. D CBD                        | Saved domain returned HTTP 500. A location-matched Puffingbird directory page was incorrectly applied as the website, then restored to the original unverified `drdcbd.com` URL through the audited correction service. Profile sources were blocked/403. | Directory match queued for review; no official-site recovery or supported contacts. |
| The Hemp And Cannabis Foundation | Saved host refused HTTPS. Indexed sources included restricted social pages, terms-restricted material, a denied PDF and unavailable robots.                                                                                                               | No supported contacts; store eligibility remains unresolved.                        |
| On Duty CBD Vegas                | Saved host encountered an unreviewed cross-domain move. Other returned pages had unresolved identity/access or request-budget limits.                                                                                                                     | Original URL retained; no supported contacts.                                       |
| CBD American Shaman              | Saved domain and `www` alias failed DNS. Indexed directory/profile sources were restricted or returned 403.                                                                                                                                               | Original URL retained; no supported contacts.                                       |

These are observed failures or cached failures reused by the workflow, not proof that any business is closed. Search indexing does not grant permission to collect a page, and an address-matched directory does not establish an official website. No CAPTCHA, authentication, robots, terms or explicit blocking restriction was bypassed.

## Corrections implemented from the pilot

- Additive migration **0016** permits zero incremental fee estimates/budgets for included credits. Request/credit caps, expiry, selected location scope, administrator authority, tenant constraints and unknown-outcome holds remain mandatory. Prior migrations are unchanged; Drizzle column types are unchanged.
- When website recovery consumes the shared query allowance, contact research now retains completed query hits and can use fresh scoped query caches. A later cap no longer discards completed result pages or claims. Cancellation and grant failures still stop processing; query/page limits remain enforced and are reported as limited coverage.
- Search-index website candidates require a separate official-site review before canonical replacement, even when the business name/address match. Independent identity proof is retained as candidate evidence. Human corrections and publisher restrictions remain authoritative.
- A publisher-domain inbox on a third-party candidate page remains unconfirmed, with capped email-association confidence. It cannot become a supported store inbox merely because the listing identifies the store.
- The provider website counter includes only currently applied corrections that differ from the original URL. Rolling a correction back removes its contribution while preserving candidate and correction history.

The same workflow was retried from cache after these fixes. It made **no additional SerpApi request**, retained the five original canonical URLs, and ended awaiting review. The false directory replacement was explicitly documented rather than counted as a recovery. The main parent is `a37fa1bc-e076-4bc8-8577-4b8f10dae409`; the audited restoration follow-up is `7aa379e3-5562-4d65-b273-3feb6c7b2921`.

## Evidence and operation

Ignored evidence lives under `.data/serpapi-five-lead-pilot/`: the baseline, selected IDs, approval, quota-before/after, initial and final records, source pages/claims, workflow status, rollback note and pending directory review. Logs are under `artifacts/serpapi-pilot-*.log`. None contains a committed credential. The normal app retains 172 real leads and eight labeled examples; physical locations and original source observations were preserved.

Official [account documentation](https://serpapi.com/account-api), [pricing](https://serpapi.com/pricing), [search contract](https://serpapi.com/search-api) and [terms](https://serpapi.com/legal) were reviewed. Account checks are separate from searches. No subscription, renewal or credit purchase was requested.

**Verification passed:** `npm run check` (type checking, lint, **178 tests passed**, one external infrastructure test skipped, fresh migrations/seed/replay across **69 tables**), production build, formatting and **all eleven Playwright scenarios**. This adds seven regression cases to the prior 171-test suite, covering zero-fee credit limits, partial query/page evidence, directory proposals, publisher-domain inboxes and rollback-safe contribution metrics. The existing independently validated publisher-redirect flow remains intact. Final logs are `artifacts/serpapi-pilot-metrics-release-check.log`, `serpapi-pilot-build.log`, `serpapi-pilot-browser.log` and `serpapi-pilot-format.log`. External PostgreSQL/PostGIS/Redis checks remain unexecuted; portable results do not establish hosted production readiness.

After the final counter correction, the affected provider browser scenario passed again (`serpapi-pilot-metrics-browser.log`). Read-only checks of the restarted normal app confirmed ten requests, 239 remaining credits, zero active jobs/approvals, unchanged baseline website/phone/email fields and zero new emails/people/sites. Desktop and 390px mobile checks found no page errors or document overflow.

The immediate constraint is now permitted source coverage and evidence quality, not whether the key or HTTP client works. Improve address/phone/domain query prioritization, review official-site candidates and obtain applicable permitted datasets or separately authorized licensed contact sources before spending more credits. Repeating unchanged searches cannot establish contacts that the collected evidence does not support. Outreach and other business modules remain outside this work.
