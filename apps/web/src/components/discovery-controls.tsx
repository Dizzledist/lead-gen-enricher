'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Database, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react';
import type { SearchConfig, SourceSetting, DiscoveryJob, Lead } from '@businessos/core';
import { Button } from './ui/button';
async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    '/api' + path,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.error?.message || 'Request failed.');
  return value;
}
export function OriginBadge({ lead }: { lead: Pick<Lead, 'isExample' | 'dataOrigin'> }) {
  const origin = lead.isExample ? 'mock' : (lead.dataOrigin ?? 'real');
  return (
    <span className={'label-mini origin-' + origin}>
      {origin === 'mock'
        ? 'EXAMPLE'
        : origin === 'real'
          ? 'REAL · SOURCE-BACKED'
          : origin.toUpperCase()}
    </span>
  );
}
export function SourceSelector({
  workspaceId,
  sources,
  onChange,
}: {
  workspaceId: string;
  sources: SearchConfig['sources'];
  onChange: (sources: SearchConfig['sources']) => void;
}) {
  const [settings, setSettings] = useState<SourceSetting[]>([]),
    [error, setError] = useState('');
  useEffect(() => {
    void call<SourceSetting[]>(`/workspaces/${workspaceId}/sources`)
      .then(setSettings)
      .catch((e) => setError(e.message));
  }, [workspaceId]);
  return (
    <>
      {settings.map((source) => (
        <label
          className={'source-option ' + (!source.enabled || !source.configured ? 'disabled' : '')}
          key={source.id}
        >
          <input
            aria-label={source.name}
            type="checkbox"
            disabled={!source.enabled || !source.configured}
            checked={sources.includes(source.id as SearchConfig['sources'][number])}
            onChange={(event) => {
              const id = source.id as SearchConfig['sources'][number];
              onChange(
                event.target.checked
                  ? id === 'mock'
                    ? ['mock']
                    : [...sources.filter((s) => s !== 'mock'), id]
                  : sources.filter((s) => s !== id),
              );
            }}
          />
          <div>
            <strong>
              {source.name}
              {source.id === 'mock' && <span className="label-mini">SIMULATED</span>}
            </strong>
            <small>
              {source.enabled && source.configured
                ? source.description
                : source.description + ' · Disabled'}
            </small>
          </div>
          {!source.configured && <LockKeyhole size={15} />}
        </label>
      ))}
      {error && (
        <p role="alert" className="error-text">
          {error}
        </p>
      )}
      <Link href={`/workspaces/${workspaceId}/sources`} className="text-link source-settings-link">
        Manage source access & request limits
      </Link>
    </>
  );
}
export function JobSourceStats({ job }: { job: DiscoveryJob }) {
  if (!job.sourceStats?.length) return null;
  return (
    <div className="source-run-stats">
      {job.coveragePartial && (
        <div className="coverage-warning">
          <strong>
            {job.state === 'completed'
              ? 'Completed with partial coverage'
              : 'Partial coverage reported'}
          </strong>
          <p>
            Some sources or geographic partitions failed or reached configured limits. Results from
            working sources remain available; this search does not establish complete coverage.
          </p>
          {job.warnings?.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </div>
      )}
      {job.state === 'completed' && job.recordsFound === 0 && (
        <div className="coverage-warning">
          <strong>No matching businesses returned</strong>
          <p>
            No matches were returned for the selected categories and geographic scope. This does not
            establish that no such businesses exist. Review source failures, category evidence and
            scope before retrying.
          </p>
        </div>
      )}
      {job.sourceStats.map((source) => (
        <details key={source.sourceId} open={!!source.lastError}>
          <summary>
            {source.sourceId} · {source.state}
          </summary>
          <dl>
            <dt>Adapter requests</dt>
            <dd>{source.requests}</dd>
            <dt>Listings returned</dt>
            <dd>{source.listings}</dd>
            <dt>Inserted / matches</dt>
            <dd>
              {source.inserted} / {source.matched}
            </dd>
            <dt>Needs review</dt>
            <dd>{source.reviewCount}</dd>
            <dt>Errors</dt>
            <dd>{source.errorCount}</dd>
            <dt>Elapsed processing</dt>
            <dd>{(Number(source.elapsedMs) / 1000).toFixed(1)}s</dd>
            <dt>Provider fee</dt>
            <dd>${(source.costCents / 100).toFixed(2)}</dd>
            {source.release && (
              <>
                <dt>Release</dt>
                <dd>{source.release}</dd>
              </>
            )}
          </dl>
          {source.lastError && <p className="error-text">{source.lastError}</p>}
        </details>
      ))}
      <p className="muted">
        Coverage is limited to the sources, area and limits shown. Source failures remain in this
        job’s history; reopening it does not run another search.
      </p>
    </div>
  );
}
export function SourceManager({
  workspaceId,
  notify,
}: {
  workspaceId: string;
  notify: (message: string) => void;
}) {
  const [settings, setSettings] = useState<SourceSetting[]>([]),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const load = () =>
    call<SourceSetting[]>(`/workspaces/${workspaceId}/sources`)
      .then(setSettings)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void call<SourceSetting[]>(`/workspaces/${workspaceId}/sources`)
      .then(setSettings)
      .catch((e) => setError(e.message));
  }, [workspaceId]);
  async function save(source: SourceSetting, enabled: boolean, maxRequests = source.maxRequests) {
    setBusy(source.id);
    try {
      await call(`/workspaces/${workspaceId}/sources`, {
        sourceId: source.id,
        enabled,
        maxRequests,
      });
      await load();
      notify(`${source.name} settings saved.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  return (
    <>
      <div className="page-title">
        <div>
          <div className="eyebrow">DISCOVERY SOURCE MANAGEMENT</div>
          <h1>Know where your pipeline comes from.</h1>
          <p>Enable approved sources, inspect availability, and set bounded request limits.</p>
        </div>
        <Button variant="secondary" onClick={() => void load()}>
          <RefreshCw size={16} />
          Refresh status
        </Button>
      </div>
      {error && (
        <div role="alert" className="error-banner">
          {error}
        </div>
      )}
      <div className="integration-grid">
        {settings.map((source) => (
          <section className="panel integration-card" key={source.id}>
            <div className="integration-top">
              <div className="form-icon">
                <Database size={21} />
              </div>
              <span className="status">
                {source.enabled ? 'Enabled' : 'Disabled'} ·{' '}
                {source.configured ? 'Configured' : 'Not configured'}
              </span>
            </div>
            <h2>{source.name}</h2>
            <p>{source.description}</p>
            <dl className="source-setting-details">
              <dt>Availability</dt>
              <dd>
                {source.lastError
                  ? 'Last run reported an error'
                  : source.availability.replaceAll('_', ' ')}
              </dd>
              <dt>Locations collected</dt>
              <dd>{source.collected}</dd>
              <dt>Last successful run</dt>
              <dd>
                {source.lastSuccessAt
                  ? new Date(source.lastSuccessAt).toLocaleString()
                  : 'No successful run recorded'}
              </dd>
              <dt>Last error</dt>
              <dd>{source.lastError || 'None recorded'}</dd>
            </dl>
            <div className="source-setting-controls">
              <label>
                Maximum adapter requests per search
                <input
                  aria-label={`${source.name} request limit`}
                  type="number"
                  min={1}
                  max={1000}
                  value={source.maxRequests}
                  onChange={(event) =>
                    setSettings((values) =>
                      values.map((s) =>
                        s.id === source.id ? { ...s, maxRequests: Number(event.target.value) } : s,
                      ),
                    )
                  }
                />
              </label>
              <Button
                variant="secondary"
                disabled={!source.configured || busy === source.id}
                onClick={() => void save(source, source.enabled)}
              >
                Save limit
              </Button>
              <Button
                variant={source.enabled ? 'secondary' : 'default'}
                disabled={!source.configured || busy === source.id}
                onClick={() => void save(source, !source.enabled)}
              >
                {source.enabled ? 'Disable' : 'Enable'}
              </Button>
            </div>
            <div className="integration-license">{source.attribution}</div>
          </section>
        ))}
      </div>
      <div className="info-panel">
        <ShieldCheck size={22} />
        <div>
          <h3>Public listings do not verify a purchasing contact</h3>
          <p>
            Store contact fields are stored only when supplied by a source. Source availability can
            change. SmokeShops.com stays disabled while access permission is unverified; paid
            enrichment and all live outreach remain disabled.
          </p>
          <p>
            © OpenStreetMap contributors. OSM data is available under the ODbL. Combined database
            reuse may carry share-alike obligations. Overture source-specific license metadata is
            retained with every observation.
          </p>
        </div>
      </div>
    </>
  );
}
export function DuplicateReview({
  workspaceId,
  notify,
  onChanged,
}: {
  workspaceId: string;
  notify: (message: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [reviews, setReviews] = useState<
      {
        id: string;
        name_a: string;
        name_b: string;
        address_a: string;
        address_b: string;
        reason: string;
        confidence: number;
      }[]
    >([]),
    [error, setError] = useState('');
  const load = () =>
    call<typeof reviews>(`/workspaces/${workspaceId}/duplicates`)
      .then(setReviews)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void call<typeof reviews>(`/workspaces/${workspaceId}/duplicates`)
      .then(setReviews)
      .catch((e) => setError(e.message));
  }, [workspaceId]);
  const decide = async (id: string, decision: 'merge' | 'distinct') => {
    try {
      await call(`/workspaces/${workspaceId}/duplicates`, { id, decision });
      await load();
      await onChanged();
      notify(
        decision === 'merge'
          ? 'Locations merged; source evidence retained.'
          : 'Locations kept separate.',
      );
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="panel duplicate-review" id="duplicate-review">
      <div className="panel-heading">
        <div>
          <h2>Duplicate review queue</h2>
          <p>Ambiguous matches stay separate until you decide. {reviews.length} pending.</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          Refresh queue
        </Button>
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {!reviews.length ? (
        <p className="review-empty">No ambiguous matches awaiting review.</p>
      ) : (
        reviews.map((review) => (
          <div className="duplicate-review-row" key={review.id}>
            <div>
              <strong>
                {review.name_a} / {review.name_b}
              </strong>
              <p>
                {review.address_a} / {review.address_b}
              </p>
              <p>
                {review.reason} · {review.confidence}/100 matching confidence
              </p>
            </div>
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void decide(review.id, 'distinct')}
              >
                Keep separate
              </Button>
              <Button size="sm" onClick={() => void decide(review.id, 'merge')}>
                Merge locations
              </Button>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
