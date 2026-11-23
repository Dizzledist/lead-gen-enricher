'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  type SourcePanelData,
  type CoverageReport,
  type ProviderId,
  PAID_RESEARCH,
  STATES,
} from '@businessos/core';
import { Button } from './ui/button';
import { Database, ShieldCheck, FileSearch } from 'lucide-react';
async function call<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? 'Research request failed.');
  return result;
}
export function ResearchSources({
  workspaceId,
  onDetail,
  onFilter,
}: {
  workspaceId: string;
  onDetail: (locationId: string) => void;
  onFilter: (filter: string) => void;
}) {
  const base = `/workspaces/${workspaceId}`,
    [data, setData] = useState<SourcePanelData | null>(null),
    [report, setReport] = useState<CoverageReport | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [state, setState] = useState('NC'),
    [importProvider, setImportProvider] = useState('identity'),
    [sourceName, setSourceName] = useState(''),
    [sourceUrl, setSourceUrl] = useState(''),
    [license, setLicense] = useState(''),
    [content, setContent] = useState(''),
    [format, setFormat] = useState('json'),
    [reviewed, setReviewed] = useState(false),
    [reviewNote, setReviewNote] = useState('');
  const load = useCallback(async () => {
    try {
      const [settings, coverage] = await Promise.all([
        call<SourcePanelData>(base + '/research-settings'),
        call<CoverageReport>(base + '/research-report'),
      ]);
      setData(settings);
      setReport(coverage);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base]);
  useEffect(() => {
    void load();
  }, [load]);
  const act = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setNotice('');
    try {
      await fn();
      await load();
      setNotice(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const change = (key: keyof SourcePanelData['settings'], value: unknown) => {
    if (data) setData({ ...data, settings: { ...data.settings, [key]: value } });
  };
  const move = (id: ProviderId, delta: number) => {
    if (!data) return;
    const order = [...data.settings.order],
      i = order.indexOf(id),
      j = i + delta;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    change('order', order);
  };
  if (!data)
    return <p role={error ? 'alert' : undefined}>{error || 'Loading research sources...'}</p>;
  return (
    <section className="research-coverage">
      <div className="card coverage-header">
        <div>
          <span className="eyebrow">SOURCE COVERAGE</span>
          <h2>Research Sources</h2>
          <p>Choose permitted sources, set limits, and keep every unresolved field actionable.</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          Refresh coverage
        </Button>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="preview-result">
          {notice}
        </p>
      )}
      <div className="coverage-metrics">
        {[
          ['Businesses researched', report?.metrics.attempted, ''],
          ['Person-associated email', report?.metrics.person_email_businesses, 'owner-email'],
          ['Emails pending verification', report?.metrics.pending_verification, ''],
          ['Awaiting configuration', report?.metrics.awaiting_configuration, 'unresolved'],
          ['Human review required', report?.metrics.review_required, 'unresolved'],
          ['Source failures', report?.metrics.source_failures, ''],
          ['Unique published emails', report?.metrics.unique_emails, ''],
        ].map(([label, value, filter]) => (
          <button
            key={String(label)}
            className="card research-stat"
            onClick={() =>
              filter
                ? onFilter(String(filter))
                : document
                    .getElementById('research-performance')
                    ?.scrollIntoView({ behavior: 'smooth' })
            }
          >
            <span>{label}</span>
            <strong>{value ?? 0}</strong>
          </button>
        ))}
      </div>
      <details className="card research-configuration">
        <summary>
          <Database size={17} /> Configure research waterfall{' '}
          <span>{data.settings.enabled.length} enabled sources</span>
        </summary>
        <p>
          Paid providers stay off. Verification follows contact research. Website research runs
          before rendering is considered; access challenges are never retried with a browser.
        </p>
        <div className="research-table-scroll">
          <table className="research-source-table">
            <thead>
              <tr>
                {[
                  'Order',
                  'Provider',
                  'Enabled',
                  'Configured',
                  'Coverage / fields',
                  'Last attempt',
                  'Success / failure',
                  'Unique contacts',
                  'Public fees',
                ].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.settings.order.map((id, index) => {
                const provider = data.providers.find((p) => p.id === id)!,
                  performance = report?.performance.find((p) => p.provider === id),
                  paid = PAID_RESEARCH.has(id);
                return (
                  <tr key={id}>
                    <td>
                      <div className="source-order">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={id === 'verification' || index === 0}
                          aria-label={'Move ' + provider.name + ' earlier'}
                          onClick={() => move(id, -1)}
                        >
                          Earlier
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={
                            id === 'verification' || index >= data.settings.order.length - 2
                          }
                          aria-label={'Move ' + provider.name + ' later'}
                          onClick={() => move(id, 1)}
                        >
                          Later
                        </Button>
                      </div>
                    </td>
                    <td>
                      <strong>{provider.name}</strong>
                      <small>{provider.access}</small>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'Enable ' + provider.name}
                        disabled={paid}
                        checked={data.settings.enabled.includes(id)}
                        onChange={(e) =>
                          change(
                            'enabled',
                            e.target.checked
                              ? [...data.settings.enabled, id]
                              : data.settings.enabled.filter((p) => p !== id),
                          )
                        }
                      />
                      {paid && (
                        <small>
                          {provider.meteredReady
                            ? 'Bounded metered approval; manage in Live research providers'
                            : 'Configure and approve supported metered providers above'}
                        </small>
                      )}
                    </td>
                    <td>
                      {provider.configured
                        ? 'Ready'
                        : provider.credentialsConfigured
                          ? 'Credentials present; disabled'
                          : 'Not configured'}
                      <small>{provider.records} imported records</small>
                    </td>
                    <td>
                      {provider.coverage.length} states<small>{provider.fields.join(', ')}</small>
                    </td>
                    <td>
                      {performance?.last_attempt
                        ? new Date(performance.last_attempt).toLocaleString()
                        : 'Never'}
                    </td>
                    <td>
                      {performance?.successes ?? 0} / {performance?.failures ?? 0}
                    </td>
                    <td>{performance?.unique_contacts ?? 0}</td>
                    <td>${((performance?.cost_cents ?? 0) / 100).toFixed(2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="research-filters coverage-budget-controls">
          {[
            ['maxRequestsPerBusiness', 'Maximum requests per business', 2, 100],
            ['maxRequestsPerJob', 'Maximum requests per job', 2, 2000],
            ['maxRequestsPerProvider', 'Maximum records per provider', 1, 100],
            ['maxRetries', 'Maximum transient retries', 0, 2],
            ['maxSearches', 'Maximum searches per business', 1, 10],
            ['maxResults', 'Maximum supporting pages reviewed', 1, 20],
          ].map(([key, label, min, max]) => (
            <label key={String(key)}>
              {label}
              <input
                aria-label={String(label)}
                type="number"
                min={Number(min)}
                max={Number(max)}
                value={data.settings[key as keyof typeof data.settings] as number}
                onChange={(e) => change(key as keyof typeof data.settings, Number(e.target.value))}
              />
            </label>
          ))}
          {[
            ['perBusinessBudgetCents', 'Maximum provider cost per business'],
            ['jobBudgetCents', 'Maximum provider cost per job'],
            ['providerBudgetCents', 'Maximum cost per provider'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input aria-label={label} value="$0.00" readOnly />
              <small>
                Public-source monetary budget. Metered limits and estimates are managed separately
                above.
              </small>
            </label>
          ))}
        </div>
        <div className="research-filters">
          {(
            [
              ['business_email', 'Business email confidence'],
              ['owner', 'Owner evidence confidence'],
              ['buyer', 'Buyer evidence confidence'],
              ['owner_email', 'Person-email association confidence'],
            ] as const
          ).map(([field, label]) => (
            <label key={field}>
              {label}
              <input
                aria-label={label}
                type="number"
                min={field === 'business_email' ? 65 : 75}
                max={100}
                value={data.settings.thresholds[field]}
                onChange={(e) =>
                  change('thresholds', {
                    ...data.settings.thresholds,
                    [field]: Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
        </div>
        <label className="render-toggle">
          <input
            type="checkbox"
            checked={data.settings.allowRendering}
            onChange={(e) => change('allowRendering', e.target.checked)}
          />{' '}
          Use bounded Playwright rendering for permitted sparse HTML
        </label>
        <Button
          disabled={busy}
          onClick={() =>
            void act(
              () =>
                call(base + '/research-settings', {
                  method: 'POST',
                  body: JSON.stringify({ settings: data.settings, revision: data.revision }),
                }),
              'Workspace research settings saved.',
            )
          }
        >
          Save Research Sources
        </Button>
      </details>
      <details className="card research-configuration">
        <summary>
          <FileSearch size={17} /> Import permitted business datasets
        </summary>
        <p>
          Import official CSV/JSON exports or permitted public business directories. Legal entities
          stay separate from store locations. Registered agents and officers are not assumed to be
          owners.
        </p>
        <div className="research-filters">
          <label>
            Source category
            <select
              aria-label="Dataset source category"
              value={importProvider}
              onChange={(e) => setImportProvider(e.target.value)}
            >
              {[
                ['identity', 'Business registration'],
                ['licensing', 'Licensing'],
                ['directory', 'Business directory / announcement'],
                ['profile', 'Authorized business profile export'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Source name
            <input
              aria-label="Dataset source name"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
            />
          </label>
          <label>
            Original source URL
            <input
              aria-label="Dataset source URL"
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </label>
          <label>
            Usage permission / license
            <input
              aria-label="Dataset license"
              value={license}
              onChange={(e) => setLicense(e.target.value)}
            />
          </label>
          <label>
            Format
            <select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="json">JSON</option>
              <option value="csv">CSV</option>
            </select>
          </label>
          <label>
            Dataset file
            <input
              aria-label="Research dataset file"
              type="file"
              accept=".csv,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  if (file.size > 450000) {
                    setError('Dataset exceeds 450 KB.');
                    return;
                  }
                  setFormat(file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json');
                  void file.text().then(setContent);
                }
              }}
            />
          </label>
        </div>
        <label className="dataset-content">
          Dataset content
          <textarea
            aria-label="Research dataset content"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder='[{"id":"record-id","legalName":"Published legal name","tradeNames":[],"state":"NC","sourceUrl":"https://publisher.example/record","observedAt":"2026-11-21T00:00:00Z"}]'
          />
        </label>
        <label className="render-toggle">
          <input
            aria-label="Dataset access reviewed"
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
          />{' '}
          I reviewed access permission and the records contain public business information.
        </label>
        <Button
          disabled={busy || !reviewed || !content || !sourceName || !sourceUrl || !license}
          onClick={() =>
            void act(
              () =>
                call(base + '/research-import', {
                  method: 'POST',
                  body: JSON.stringify({
                    provider: importProvider,
                    sourceName,
                    sourceUrl,
                    license,
                    accessReviewed: reviewed,
                    format,
                    content,
                  }),
                }),
              'Dataset imported. Run Full Enrichment to match it with leads.',
            )
          }
        >
          Import Dataset
        </Button>
        <details>
          <summary>Field mapping and source registry</summary>
          <p>
            Required fields: id, legalName, state, sourceUrl, observedAt. Optional: tradeNames,
            entityId, address, city, zip, website, phone, email, people. CSV tradeNames and people
            columns contain JSON arrays. A person needs a name, documented role, and supporting
            evidence text. Up to 500 records / 450 KB per import.
          </p>
          <label>
            State registry coverage
            <select value={state} onChange={(e) => setState(e.target.value)}>
              {STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {data.registry
            .filter((r) => r.coverage.includes(state))
            .map((r) => (
              <div className="registry-row" key={r.id}>
                <strong>{r.name}</strong>
                <span>{r.access}</span>
                <small>
                  {r.fields.join(', ')} · Updates: {r.updateFrequency}
                </small>
                <small>{r.restrictions}</small>
                {r.sourceUrl && (
                  <a href={r.sourceUrl} target="_blank" rel="noreferrer">
                    Publisher access information
                  </a>
                )}
              </div>
            ))}
        </details>
      </details>
      <details id="research-performance" className="card research-configuration" open>
        <summary>
          <ShieldCheck size={17} /> Source Performance & coverage diagnostics
        </summary>
        <p>
          Each normalized email or person is attributed once within the workspace. A repeated
          address from another source adds evidence, not another new contact. Public-source fees
          exclude the metered reservations shown above.
        </p>
        <div className="research-table-scroll">
          <table className="research-source-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Attempts</th>
                <th>Success / failure</th>
                <th>Unique contacts contributed</th>
                <th>Incremental cost</th>
                <th>Public fees per contact</th>
              </tr>
            </thead>
            <tbody>
              {report?.performance.map((p) => (
                <tr key={p.provider}>
                  <td>{p.provider}</td>
                  <td>{p.attempts}</td>
                  <td>
                    {p.successes} / {p.failures}
                  </td>
                  <td>
                    <button
                      onClick={() =>
                        document
                          .getElementById('source-contributions')
                          ?.scrollIntoView({ behavior: 'smooth' })
                      }
                    >
                      {p.unique_contacts}
                    </button>
                  </td>
                  <td>${(p.cost_cents / 100).toFixed(2)}</td>
                  <td>
                    {p.unique_contacts
                      ? '$' + (p.cost_cents / 100 / p.unique_contacts).toFixed(2)
                      : 'No new contacts'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Website attempts and failure reasons</summary>
          <div className="research-table-scroll">
            <table className="research-source-table">
              <thead>
                <tr>
                  {[
                    'Business',
                    'Original / final URL',
                    'Failure category',
                    'HTTP',
                    'Pages / contacts',
                    'Retry eligible',
                    'Last checked',
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report?.sites.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <button onClick={() => onDetail(s.location_id)}>{s.name}</button>
                    </td>
                    <td>
                      <a href={s.original_url} target="_blank" rel="noreferrer">
                        {s.original_url}
                      </a>
                      <small>{s.final_url ?? 'No permitted final page recorded'}</small>
                    </td>
                    <td>{s.failure_category.replaceAll('_', ' ')}</td>
                    <td>{s.http_status ?? 'Unknown'}</td>
                    <td>
                      {s.pages_processed} / {s.contacts_discovered}
                    </td>
                    <td>
                      {s.retry_eligible ? 'Transient retry after cooldown' : 'No automatic retry'}
                    </td>
                    <td>{new Date(s.observed_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </details>
      <details className="card research-configuration">
        <summary>Field-level research report</summary>
        {report?.fields.map((row) => (
          <div className="field-report" key={row.location_id}>
            <button onClick={() => onDetail(row.location_id)}>
              <strong>{row.name}</strong> · {row.state} {row.is_example ? '· EXAMPLE' : ''}
            </button>
            <div className="research-table-scroll">
              <table className="research-source-table">
                <thead>
                  <tr>
                    {[
                      'Missing field / state',
                      'Attempted',
                      'Unavailable / unconfigured',
                      'Blocked / remaining',
                      'Next permissible action',
                    ].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(row.fields).map(([field, f]) => (
                    <tr key={field}>
                      <td>
                        {field.replaceAll('_', ' ')}
                        <small>{f.state?.replaceAll('_', ' ')}</small>
                      </td>
                      <td>{f.attempted?.join(', ') || f.providers?.join(', ') || 'None'}</td>
                      <td>
                        {[...(f.unavailable ?? []), ...(f.unconfigured ?? [])].join(', ') || 'None'}
                      </td>
                      <td>{[...(f.blocked ?? []), ...(f.remaining ?? [])].join(', ') || 'None'}</td>
                      <td>
                        {f.nextAction ?? f.reason}
                        <small>
                          {f.lastChecked ? new Date(f.lastChecked).toLocaleString() : ''} · $
                          {((f.budgetRemainingCents ?? 0) / 100).toFixed(2)} provider budget
                          remaining
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </details>
      <details className="card research-configuration">
        <summary>Legal entity and association review</summary>
        <label className="dataset-content">
          Review note
          <input
            aria-label="Identity review note"
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
          />
        </label>
        {report?.entities.map((e) => (
          <div className="registry-row" key={e.id}>
            <strong>{e.record.legalName}</strong>
            <span>
              Legal entity: {e.record.entityId ?? 'Not published'} · {e.decision} · Identity
              confidence {e.confidence}
            </span>
            <small>
              {e.record.address}, {e.record.city}, {e.record.state}
            </small>
            <small>{e.reasons.join('; ')}</small>
            <a href={e.record.sourceUrl} target="_blank" rel="noreferrer">
              {e.source_name} evidence
            </a>
            {e.decision === 'review' && (
              <div className="research-actions">
                <Button
                  disabled={busy || reviewNote.length < 5}
                  size="sm"
                  onClick={() =>
                    void act(
                      () =>
                        call(base + '/research-identity-review', {
                          method: 'POST',
                          body: JSON.stringify({ id: e.id, decision: 'matched', note: reviewNote }),
                        }),
                      'Association reviewed. Run enrichment again to apply the permitted record.',
                    )
                  }
                >
                  Confirm business association
                </Button>
                <Button
                  disabled={busy || reviewNote.length < 5}
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void act(
                      () =>
                        call(base + '/research-identity-review', {
                          method: 'POST',
                          body: JSON.stringify({
                            id: e.id,
                            decision: 'rejected',
                            note: reviewNote,
                          }),
                        }),
                      'Association rejected.',
                    )
                  }
                >
                  Reject association
                </Button>
              </div>
            )}
          </div>
        ))}
      </details>
      <details id="source-contributions" className="card research-configuration">
        <summary>New contacts by source</summary>
        {report?.contributions.map((c) => (
          <div className="registry-row" key={c.id}>
            <button onClick={() => onDetail(c.location_id)}>
              <strong>{c.normalized_value}</strong>
            </button>
            <span>
              {c.kind} · {c.first_provider} · {c.name} {c.is_example ? '· EXAMPLE' : ''}
            </span>
          </div>
        ))}
      </details>
    </section>
  );
}
