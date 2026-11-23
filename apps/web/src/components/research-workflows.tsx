'use client';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  PipelineOptions,
  PIPELINE_ACTIVE,
  PAID_RESEARCH,
  type PipelineJob,
  type SourcePanelData,
} from '@businessos/core';
import { Button } from './ui/button';
async function request<T>(path: string, body?: unknown) {
  const r = await fetch(
    '/api' + path,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const v = await r.json();
  if (!r.ok) throw new Error(v.error?.message ?? 'Research request failed.');
  return v as T;
}
export function ResearchOptions({
  workspaceId,
  value,
  onChange,
  disabled = false,
}: {
  workspaceId: string;
  value: PipelineOptions;
  onChange: (value: PipelineOptions) => void;
  disabled?: boolean;
}) {
  const [sources, setSources] = useState<SourcePanelData | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void request<SourcePanelData>(`/workspaces/${workspaceId}/research-settings`)
      .then((v) => {
        if (active) setSources(v);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);
  const change = (patch: Partial<PipelineOptions>) => onChange({ ...value, ...patch });
  useEffect(() => {
    if (sources && value.maxRequests > sources.settings.maxRequestsPerJob)
      onChange({ ...value, maxRequests: sources.settings.maxRequestsPerJob });
  }, [sources, value, onChange]);
  const selected = (
    value.providers ??
    sources?.settings.enabled ?? ['website', 'verification']
  ).filter(
    (id) => !PAID_RESEARCH.has(id) || sources?.providers.some((p) => p.id === id && p.meteredReady),
  );
  return (
    <fieldset className="unified-options" disabled={disabled}>
      <legend>Contact research settings</legend>
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <p className="muted">
        Enabled public sources and explicitly approved metered providers run within their limits.
        Unconfigured sources remain visible as gaps. Outreach is disabled.
      </p>
      <div className="unified-source-options">
        {sources?.providers.map((p) => {
          const available =
            p.enabled && p.configured && (!PAID_RESEARCH.has(p.id) || p.meteredReady);
          const checked =
            available &&
            selected.includes(p.id) &&
            (p.id !== 'website' || value.website) &&
            (p.id !== 'verification' || value.verifyEmail);
          return (
            <label key={p.id}>
              <input
                type="checkbox"
                aria-label={'Workflow source: ' + p.name}
                checked={checked}
                disabled={!available}
                onChange={(e) =>
                  change({
                    providers: e.target.checked
                      ? [...new Set([...selected, p.id])]
                      : selected.filter((id) => id !== p.id),
                    ...(p.id === 'website'
                      ? { website: e.target.checked }
                      : p.id === 'verification'
                        ? { verifyEmail: e.target.checked }
                        : {}),
                  })
                }
              />
              <span>
                {p.name}
                <small>
                  {PAID_RESEARCH.has(p.id)
                    ? p.meteredReady
                      ? 'Metered: bounded administrator approval'
                      : 'Metered use requires configuration and approval'
                    : !p.enabled
                      ? 'Disabled in workspace'
                      : !p.configured
                        ? 'Not configured'
                        : p.id === 'verification'
                          ? 'Syntax/MX only; deliverability remains unknown'
                          : 'Ready'}
                </small>
              </span>
            </label>
          );
        })}
      </div>
      <div className="unified-goals">
        {(
          [
            ['business_email', 'Find published business emails'],
            ['owner', 'Research owner identity'],
            ['manager', 'Research manager identity'],
            ['buyer', 'Research purchasing contacts'],
            ['owner_email', 'Find person-associated business emails'],
          ] as const
        ).map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={value.requestedFields.includes(key)}
              onChange={(e) => {
                const fields = e.target.checked
                  ? [...value.requestedFields, key]
                  : value.requestedFields.filter((f) => f !== key);
                if (fields.length) change({ requestedFields: fields });
              }}
            />
            {label}
          </label>
        ))}
        <label>
          <input
            type="checkbox"
            checked={value.phoneChecks}
            onChange={(e) => change({ phoneChecks: e.target.checked })}
          />
          Check phone format; line type remains unknown
        </label>
        <label>
          <input
            type="checkbox"
            checked={value.excludeCustomers}
            onChange={(e) => change({ excludeCustomers: e.target.checked })}
          />
          Skip saved customers during enrichment
        </label>
      </div>
      <div className="unified-limits">
        {(
          [
            ['maxLeads', 'Maximum locations to research', 1, 10000],
            ['batchSize', 'Locations per batch', 1, 100],
            ['maxPages', 'Pages per website', 2, 15],
            [
              'maxRequests',
              'Total research request limit',
              2,
              sources?.settings.maxRequestsPerJob ?? 400,
            ],
          ] as const
        ).map(([key, label, min, max]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min={min}
              max={max}
              value={value[key]}
              onChange={(e) => change({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
        <label>
          Public-source fee budget
          <input aria-label="Maximum research spending" value="$0.00" readOnly disabled />
          <small>Metered limits require separate admin configuration and bounded approval.</small>
        </label>
      </div>
    </fieldset>
  );
}
const stateLabel = (s: string) => s.replaceAll('_', ' ');
export function ResearchWorkflows({
  workspaceId,
  jobs,
  refresh,
  showBackfill = false,
  selectedIds = [],
  searchId,
}: {
  workspaceId: string;
  jobs?: PipelineJob[];
  refresh?: () => Promise<void>;
  showBackfill?: boolean;
  selectedIds?: string[];
  searchId?: string | null;
}) {
  const [loaded, setLoaded] = useState<PipelineJob[]>([]),
    [scope, setScope] = useState('all'),
    [options, setOptions] = useState(() => PipelineOptions.parse({})),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [details, setDetails] = useState<{
      job: { name: string };
      leads: {
        location_id: string;
        name: string;
        is_example: boolean;
        state: string;
        status: string | null;
        website_status: string | null;
        fields: Record<string, { state: string; nextAction?: string }>;
        reused: boolean;
      }[];
    } | null>(null);
  const load = useCallback(async () => {
    if (refresh) await refresh();
    else setLoaded(await request<PipelineJob[]>(`/workspaces/${workspaceId}/research-workflows`));
  }, [refresh, workspaceId]);
  useEffect(() => {
    if (jobs) return;
    let active = true;
    const tick = () => {
      void request<PipelineJob[]>(`/workspaces/${workspaceId}/research-workflows`)
        .then((v) => {
          if (active) setLoaded(v);
        })
        .catch((e) => {
          if (active) setError(e.message);
        });
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [jobs, workspaceId]);
  async function act(run: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await run();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="unified-research">
      {showBackfill && (
        <details className="panel unified-backfill">
          <summary>Enrich Existing Leads</summary>
          <p>
            Creates a resumable research workflow for saved leads. Real records are selected by
            default. Saved reviews and source evidence are retained.
          </p>
          <label>
            Existing lead selection
            <select
              aria-label="Existing lead selection"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
            >
              <option value="all">All real leads</option>
              <option value="selected" disabled={!selectedIds.length}>
                Selected leads ({selectedIds.length})
              </option>
              <option value="missing_email">Leads missing emails</option>
              <option value="missing_owner">Leads missing owners</option>
              <option value="missing_buyer">Leads missing buyers</option>
              <option value="verification">Leads needing verification</option>
            </select>
          </label>
          {searchId && <p className="muted">Selection is restricted to this discovery search.</p>}
          <label>
            <input
              type="checkbox"
              checked={options.includeExamples}
              onChange={(e) => setOptions({ ...options, includeExamples: e.target.checked })}
            />
            Research EXAMPLE records only (simulation; excludes real records)
          </label>
          <ResearchOptions workspaceId={workspaceId} value={options} onChange={setOptions} />
          <Button
            disabled={busy || (scope === 'selected' && !selectedIds.length)}
            onClick={() =>
              void act(async () => {
                await request(`/workspaces/${workspaceId}/research-workflows`, {
                  scope,
                  locationIds: scope === 'selected' ? selectedIds : undefined,
                  searchId: searchId ?? undefined,
                  enrichment: options,
                });
                setMessage('Research workflow created. It continues in the background.');
              })
            }
          >
            Start Existing Lead Enrichment
          </Button>
        </details>
      )}
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="success-banner">
          {message}
        </p>
      )}
      <div className="pipeline-grid">
        {(jobs ?? loaded.slice(0, 5)).map((job) => (
          <section className="panel pipeline-card" key={job.id} data-pipeline-id={job.id}>
            <div className="panel-heading">
              <h3>{job.name}</h3>
              <span className={'status status-' + job.state}>{stateLabel(job.state)}</span>
            </div>
            <p className="muted">
              Unified lead research ·{' '}
              {job.config.enrichment.includeExamples
                ? 'EXAMPLE simulation'
                : job.config.exampleDiscovery
                  ? 'EXAMPLE discovery; examples excluded from real research'
                  : 'real records selected for research'}{' '}
              · execution completion does not guarantee every contact was found.
            </p>
            <div className="pipeline-counts">
              {(
                [
                  ['discovered', 'Businesses discovered'],
                  ['new_unique', 'New unique businesses'],
                  ['eligible', 'Eligible for research'],
                  ['enriched', 'Businesses researched'],
                  ['reused', 'Previous research reused'],
                  ['business_emails', 'Supported business emails'],
                  ['owners', 'Owners identified'],
                  ['buyers', 'Buyers identified'],
                  ['verified_person_emails', 'Deliverable person-associated emails'],
                  ['missing_email', 'Without an email candidate'],
                  ['verification_pending', 'Emails pending deliverability verification'],
                  ['research_failures', 'Research errors or access blocks'],
                  ['source_failures', 'Source failures'],
                  ['category_reviews', 'Category review candidates'],
                  ['unconfigured_sources', 'Unconfigured enrichment sources'],
                  ['skipped_budget', 'Not researched: request budget'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <span>{label}</span>
                  <strong>{job.counts[key] ?? 0}</strong>
                </div>
              ))}
            </div>
            <ol className="pipeline-stages">
              {['discovery', 'deduplication', 'enrichment', 'verification', 'scoring']
                .filter((key) => job.stages[key])
                .map((key) => {
                  const s = job.stages[key];
                  return (
                    <li key={key}>
                      <strong>{stateLabel(key)}</strong>
                      <span>
                        {s.done} / {s.total} · {stateLabel(s.state)}
                      </span>
                    </li>
                  );
                })}
            </ol>
            <p className="muted">
              {job.requests} new research operations · ${(job.cost_cents / 100).toFixed(2)} public
              provider fees.{' '}
              {!!job.counts.metered_reserved_cents && (
                <>
                  Metered reservations: ${(job.counts.metered_reserved_cents / 100).toFixed(2)};
                  actual billing unconfirmed.{' '}
                </>
              )}
              Syntax/MX checks do not prove deliverability.
            </p>
            {!!job.warnings.length && (
              <details>
                <summary>Research gaps and skipped sources ({job.warnings.length})</summary>
                {job.warnings.map((warning, i) => (
                  <p className="coverage-warning" key={i}>
                    {warning}
                  </p>
                ))}
              </details>
            )}
            {job.error && <p className="error-text">{job.error}</p>}
            <div className="job-controls">
              {(PIPELINE_ACTIVE.includes(job.state as (typeof PIPELINE_ACTIVE)[number])
                ? ['pause', 'cancel']
                : job.state === 'paused'
                  ? ['resume', 'cancel']
                  : ['failed', 'partially_completed', 'awaiting_review'].includes(job.state)
                    ? ['retry']
                    : []
              ).map((action) => (
                <Button
                  key={action}
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      request(
                        `/workspaces/${workspaceId}/research-workflows/${job.id}/${action}`,
                        {},
                      ),
                    )
                  }
                >
                  {action}
                </Button>
              ))}
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void act(async () => {
                    setDetails(
                      await request(
                        `/workspaces/${workspaceId}/research-workflow-detail?jobId=${job.id}`,
                      ),
                    );
                  })
                }
              >
                View research gaps
              </Button>
              <Button asChild size="sm">
                <Link
                  href={`/workspaces/${workspaceId}/enrichment${job.discovery_job_id ? '?jobId=' + job.discovery_job_id : ''}`}
                >
                  Contacts and source evidence
                </Link>
              </Button>
              {job.discovery_job_id && (
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/workspaces/${workspaceId}/leads?jobId=${job.discovery_job_id}`}>
                    Discovered businesses
                  </Link>
                </Button>
              )}
            </div>
          </section>
        ))}
      </div>
      {details && (
        <section className="panel pipeline-detail">
          <div className="panel-heading">
            <h3>{details.job.name}: research outcomes</h3>
            <Button variant="ghost" size="sm" onClick={() => setDetails(null)}>
              Close research outcomes
            </Button>
          </div>
          <p className="muted">
            Business discovery, published contacts, identity and deliverability are separate
            outcomes. Unconfigured sources do not count as exhausted.
          </p>
          <div className="research-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Research status</th>
                  <th>Field outcomes / next action</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {details.leads.map((l) => (
                  <tr key={l.location_id}>
                    <td>
                      {l.name}
                      {l.is_example && ' · EXAMPLE'}
                      {l.reused && ' · existing research reused'}
                    </td>
                    <td>
                      {stateLabel(l.status ?? l.state)}
                      <p>Website research: {stateLabel(l.website_status ?? 'not_attempted')}</p>
                    </td>
                    <td>
                      {Object.entries(l.fields ?? {}).map(([field, v]) => (
                        <p key={field}>
                          <strong>
                            {field === 'owner_email'
                              ? 'person-associated email'
                              : stateLabel(field)}
                            :
                          </strong>{' '}
                          {stateLabel(v.state)}
                          {v.nextAction && ' · ' + v.nextAction}
                        </p>
                      ))}
                    </td>
                    <td>
                      <Link
                        href={`/workspaces/${workspaceId}/enrichment?locationId=${l.location_id}`}
                      >
                        Contact evidence
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}

export function PipelineDashboard({ workspaceId }: { workspaceId: string }) {
  const [metrics, setMetrics] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    let active = true;
    const load = () =>
      void request<Record<string, number>>(`/workspaces/${workspaceId}/research-dashboard`)
        .then((v) => {
          if (active) setMetrics(v);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [workspaceId]);
  if (!metrics) return null;
  return (
    <section className="panel pipeline-card">
      <h3>Lead research dashboard</h3>
      <p className="muted">
        Real records only. Published email candidates, identity evidence and mailbox deliverability
        remain separate.
      </p>
      <div className="pipeline-counts">
        {(
          [
            ['businesses', 'Businesses discovered'],
            ['new_unique', 'New in latest automated search'],
            ['enriched', 'Businesses researched'],
            ['business_emails', 'Published email candidates'],
            ['owners', 'Owners identified'],
            ['buyers', 'Buyers identified'],
            ['verified_person_emails', 'Deliverable person-associated emails'],
            ['missing_email', 'Businesses without email'],
            ['research_failures', 'Research failures or access blocks'],
            ['unconfigured_sources', 'Unconfigured enrichment sources'],
          ] as const
        ).map(([key, label]) => (
          <div key={key}>
            <span>{label}</span>
            <strong>{metrics[key] ?? 0}</strong>
          </div>
        ))}
        <div>
          <span>Research provider fees</span>
          <strong>${((metrics.cost_cents ?? 0) / 100).toFixed(2)}</strong>
        </div>
      </div>
      <Link href={`/workspaces/${workspaceId}/enrichment`}>
        Review contacts, confidence and source evidence
      </Link>
    </section>
  );
}
