'use client';
import { useCallback, useEffect, useState } from 'react';
import { Button } from './ui/button';
type Provider = 'search' | 'openmart';
type Status = {
  providers: {
    provider: Provider;
    credentialsConfigured: boolean;
    settings: null | {
      revision: number;
      enabled: boolean;
      budget_cents: number;
      max_requests: number;
      quoted_request_cents: number;
      quota_units_per_request: number;
      quota_remaining: number | null;
      quota_checked_at: string | null;
      last_error: { code?: string } | null;
    };
  }[];
  authorizations: {
    id: string;
    provider: Provider;
    expires_at: string;
    revoked_at: string | null;
    max_requests: number;
    budget_cents: number;
    location_ids: string[];
  }[];
  metrics: {
    provider: string;
    requests: number;
    businesses: number;
    estimated_cents: number;
    reported_cents: number | null;
    unreconciled: number;
    failures: number;
    api_attempts: number;
    new_emails: number;
    new_people: number;
    new_owners: number;
    new_buyers: number;
    new_websites: number;
    rejected_claims: number;
    unique_contributions: number;
    estimated_cost_per_useful_contact_cents: number | null;
  }[];
  usage: {
    id: string;
    provider: string;
    state: string;
    operation: string;
    request: { query?: string };
    result: unknown;
    estimate_cents: number;
    created_at: string;
  }[];
};
async function api<T>(workspace: string, resource: string, body?: unknown) {
  const r = await fetch(
    `/api/workspaces/${workspace}/${resource}`,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error?.message ?? 'Research request failed.');
  return v as T;
}
export function LiveResearch({
  workspaceId,
  selectedIds,
}: {
  workspaceId: string;
  selectedIds: string[];
}) {
  const [open, setOpen] = useState(false),
    [data, setData] = useState<Status | null>(null),
    [provider, setProvider] = useState<Provider>('search'),
    [enabled, setEnabled] = useState(false),
    [budget, setBudget] = useState(100),
    [limit, setLimit] = useState(50),
    [quote, setQuote] = useState(0),
    [units, setUnits] = useState(0),
    [scope, setScope] = useState('selected'),
    [approvalLimit, setApprovalLimit] = useState(10),
    [approvalBudget, setApprovalBudget] = useState(20),
    [hours, setHours] = useState(24),
    [note, setNote] = useState(''),
    [reviewed, setReviewed] = useState(false),
    [approved, setApproved] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const load = useCallback(
    async () => setData(await api<Status>(workspaceId, 'metered-providers')),
    [workspaceId],
  );
  useEffect(() => {
    if (open) void load().catch((e) => setError(e.message));
  }, [open, load]);
  const current = data?.providers.find((p) => p.provider === provider),
    settings = current?.settings;
  useEffect(() => {
    setEnabled(settings?.enabled ?? false);
    setBudget(settings?.budget_cents ?? 100);
    setLimit(settings?.max_requests ?? 50);
    setQuote(settings?.quoted_request_cents ?? 0);
    setUnits(settings?.quota_units_per_request ?? 0);
  }, [settings]);
  async function act(body: unknown, success: string) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await api(workspaceId, 'metered-providers', body);
      await load();
      setMessage(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="panel research-sources-panel"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Live research providers & approvals</summary>
      <p>
        Keys stay in server environment configuration. A key alone cannot enable calls. Configure
        limits, test quota, deliberately enable the provider, then approve bounded metered use.
        Commercial results require independent association evidence.
      </p>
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
      <div className="form-grid">
        <label>
          Live research provider
          <select
            aria-label="Live research provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as Provider)}
          >
            <option value="search">SerpApi search</option>
            <option value="openmart">Openmart contacts</option>
          </select>
        </label>
        <p>
          API configured:{' '}
          <strong>{current?.credentialsConfigured ? 'Yes' : 'No — BLOCKED BY CONFIG'}</strong>
          <br />
          Provider enabled: {settings?.enabled ? 'Yes' : 'No'}
          <br />
          Last checked quota: {settings?.quota_remaining ?? 'Unknown'}{' '}
          {provider === 'search' ? 'searches' : 'credits'}
          <br />
          Quota checked: {settings?.quota_checked_at ?? 'Never'}
          <br />
          Last error: {settings?.last_error?.code ?? 'None'}
        </p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act(
            {
              action: 'configure',
              provider,
              revision: settings?.revision ?? 0,
              enabled,
              maxRequests: limit,
              budgetCents: budget,
              quotedRequestCents: quote,
              quotaUnitsPerRequest: units,
              minIntervalMs: 2000,
              accessReviewed: reviewed,
            },
            'Provider settings saved. Live calls still require checked quota and explicit approval.',
          );
        }}
      >
        <div className="form-grid">
          <label>
            Provider request limit
            <input
              aria-label="Live provider request limit"
              type="number"
              min={1}
              max={2000}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
          <label>
            Provider budget (cents)
            <input
              aria-label="Live provider budget (cents)"
              type="number"
              min={0}
              max={100000}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
            />
          </label>
          <label>
            Reviewed maximum estimate per lookup (cents)
            <input
              aria-label="Live provider quoted request cents"
              type="number"
              min={0}
              max={10000}
              value={quote}
              onChange={(e) => setQuote(Number(e.target.value))}
            />
          </label>
          <label>
            Maximum quota units per lookup
            <input
              aria-label="Live provider quota units"
              type="number"
              min={1}
              max={10000}
              value={units}
              onChange={(e) => setUnits(Number(e.target.value))}
            />
          </label>
        </div>
        <p>
          Included or free credits may use a $0 fee estimate and budget. Request and credit limits
          still apply.
        </p>
        <label>
          <input
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
            required
          />
          I reviewed API access terms and the provider quote/credit units.
        </label>
        <label>
          <input
            aria-label="Enable live research provider"
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enable this provider deliberately
        </label>
        <div className="research-actions">
          <Button disabled={busy || !reviewed}>Save live provider settings</Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy || !settings}
            onClick={() =>
              void act(
                { action: 'test', provider },
                'Connection and quota checked. This did not run a search or enrichment lookup.',
              )
            }
          >
            Test Connection
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => void load().catch((e) => setError(e.message))}
          >
            Refresh provider status
          </Button>
        </div>
      </form>
      <details>
        <summary>Approve a bounded metered pilot</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              {
                action: 'approve',
                provider,
                maxRequests: approvalLimit,
                budgetCents: approvalBudget,
                locationIds: scope === 'selected' ? selectedIds : [],
                hours,
                note,
                approveMeteredUse: approved,
              },
              'Bounded approval saved. It applies only within its scope, time, request and reservation limits.',
            );
          }}
        >
          <div className="form-grid">
            <label>
              Approval scope
              <select
                aria-label="Metered approval scope"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="selected">Selected real leads ({selectedIds.length})</option>
                <option value="workspace">Workspace, including future discoveries</option>
              </select>
            </label>
            <label>
              Approved requests
              <input
                aria-label="Metered approval requests"
                type="number"
                min={1}
                max={500}
                value={approvalLimit}
                onChange={(e) => setApprovalLimit(Number(e.target.value))}
              />
            </label>
            <label>
              Approved reservation budget (cents)
              <input
                aria-label="Metered approval budget"
                type="number"
                min={0}
                max={50000}
                value={approvalBudget}
                onChange={(e) => setApprovalBudget(Number(e.target.value))}
              />
            </label>
            <label>
              Approval duration (hours)
              <input
                type="number"
                min={1}
                max={168}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              />
            </label>
            <label>
              Approval reason
              <textarea
                aria-label="Metered approval reason"
                minLength={12}
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required
              />
            </label>
          </div>
          <label>
            <input
              aria-label="Approve metered provider use"
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
              required
            />
            I explicitly approve metered calls within these bounds.
          </label>
          <Button
            disabled={
              busy ||
              !approved ||
              (scope === 'selected' && !selectedIds.length) ||
              !current?.credentialsConfigured
            }
          >
            Approve metered pilot
          </Button>
        </form>
      </details>
      <div className="lead-review-grid">
        {data?.authorizations
          .filter((a) => a.provider === provider && !a.revoked_at)
          .map((a) => (
            <section className="lead-review-card" key={a.id}>
              <p>
                {a.max_requests} requests / ${(a.budget_cents / 100).toFixed(2)} reserved ceiling ·{' '}
                {a.location_ids.length
                  ? `${a.location_ids.length} selected leads`
                  : 'Workspace scope'}{' '}
                · expires {new Date(a.expires_at).toLocaleString()}
              </p>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: 'revoke', provider, approvalId: a.id },
                    'Approval revoked. New metered dispatches are blocked.',
                  )
                }
              >
                Revoke approval
              </Button>
            </section>
          ))}
      </div>
      <p>
        Reservation estimates include unresolved outcomes. Actual billed fees remain unconfirmed
        until a provider receipt is reconciled. Unknown outcomes are held for review, without
        automatic resubmission.
      </p>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>Source</th>
              <th>Requests reserved</th>
              <th>API attempts</th>
              <th>Businesses</th>
              <th>New emails / people / sites</th>
              <th>New owners / buyers</th>
              <th>Rejected evidence</th>
              <th>Estimate per useful contact</th>
              <th>Estimated reserved</th>
              <th>Unreconciled</th>
              <th>Failed/uncertain</th>
            </tr>
          </thead>
          <tbody>
            {data?.metrics.map((m) => (
              <tr key={m.provider}>
                <td>{m.provider}</td>
                <td>{m.requests}</td>
                <td>{m.api_attempts}</td>
                <td>{m.businesses}</td>
                <td>
                  {m.new_emails} / {m.new_people} / {m.new_websites}
                </td>
                <td>
                  {m.new_owners} / {m.new_buyers}
                </td>
                <td>{m.rejected_claims}</td>
                <td>
                  {m.estimated_cost_per_useful_contact_cents === null
                    ? 'Not available'
                    : '$' + (m.estimated_cost_per_useful_contact_cents / 100).toFixed(2)}
                </td>
                <td>${(m.estimated_cents / 100).toFixed(2)}</td>
                <td>{m.unreconciled}</td>
                <td>{m.failures}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details>
        <summary>Metered research history (latest 200)</summary>
        {data?.usage.map((u) => (
          <section className="lead-review-card" key={u.id}>
            <p>
              {u.provider} · {u.operation} · {u.state} · {new Date(u.created_at).toLocaleString()}
            </p>
            <p>{u.request.query ?? 'Targeted company/contact lookup'}</p>
            <details>
              <summary>Candidate results</summary>
              <pre className="source-evidence">{JSON.stringify(u.result, null, 2)}</pre>
            </details>
          </section>
        ))}
      </details>
    </details>
  );
}
export function StateResearchSources({ workspaceId }: { workspaceId: string }) {
  const [sourceId, setSource] = useState('nv-tobacco'),
    [city, setCity] = useState('Las Vegas'),
    [limit, setLimit] = useState(50),
    [cursor, setCursor] = useState<string | null>(null),
    [sourceUrl, setUrl] = useState(''),
    [publicationDate, setDate] = useState(''),
    [license, setLicense] = useState(''),
    [content, setContent] = useState(''),
    [format, setFormat] = useState('csv'),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [reviewed, setReviewed] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const nv = sourceId === 'nv-tobacco';
  async function run(next = false) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await api<Record<string, unknown>>(
        workspaceId,
        'state-records',
        nv
          ? {
              sourceId,
              city: city || undefined,
              limit,
              cursor: next ? cursor : undefined,
              accessReviewed: reviewed,
            }
          : {
              sourceId,
              sourceUrl,
              publicationDate,
              license,
              format,
              content,
              mapping,
              accessReviewed: reviewed,
            },
      );
      setCursor(typeof result.nextCursor === 'string' ? result.nextCursor : null);
      setMessage(
        nv
          ? `${result.count} records imported from the ${result.publicationDate} snapshot. ${result.coverage} ${result.requests} source operations; ${result.cached ? 'cached snapshot' : 'new snapshot'}.`
          : `${result.count} authorized NC records imported with original source evidence.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="panel research-sources-panel">
      <summary>Nevada & North Carolina official records</summary>
      <p>
        Nevada's official listing supplies published retailer names, addresses and license IDs; it
        does not establish owners, emails or smoke-shop categories. Current status remains unknown
        beyond its publication date. NC sources require an authorized file: restricted search
        interfaces are not scraped and no complete retailer coverage is claimed.
      </p>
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <div className="form-grid">
          <label>
            Official state source
            <select
              aria-label="Official state source"
              value={sourceId}
              onChange={(e) => {
                setSource(e.target.value);
                setCursor(null);
              }}
            >
              <option value="nv-tobacco">Nevada tobacco retailer PDF</option>
              <option value="nc-sos-authorized">NC SOS authorized business file</option>
              <option value="nc-dor-authorized">NC DOR authorized licensing file</option>
            </select>
          </label>
          {nv ? (
            <>
              <label>
                Published city filter
                <input
                  aria-label="Nevada source city"
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    setCursor(null);
                  }}
                />
              </label>
              <label>
                Records per page
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={limit}
                  onChange={(e) => setLimit(Number(e.target.value))}
                />
              </label>
            </>
          ) : (
            <>
              <label>
                Original official source URL
                <input
                  aria-label="NC official source URL"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                />
              </label>
              <label>
                Publication date
                <input
                  aria-label="NC publication date"
                  type="date"
                  value={publicationDate}
                  onChange={(e) => setDate(e.target.value)}
                  required
                />
              </label>
              <label>
                Reviewed license / reuse permission
                <input
                  aria-label="NC source permission"
                  value={license}
                  minLength={12}
                  maxLength={500}
                  onChange={(e) => setLicense(e.target.value)}
                  required
                />
              </label>
              <label>
                File format
                <select value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option value="csv">CSV</option>
                  <option value="json">JSON records</option>
                </select>
              </label>
              <label>
                Authorized public file
                <input
                  type="file"
                  accept=".csv,.json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void file.text().then(setContent);
                  }}
                />
              </label>
              <label>
                File contents
                <textarea
                  aria-label="NC authorized file contents"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                />
              </label>
            </>
          )}
        </div>
        {!nv && (
          <fieldset>
            <legend>Map the columns actually present in your file</legend>
            <div className="form-grid">
              {[
                ['id', 'Source record ID'],
                ['legalName', 'Legal / business name'],
                ['address', 'Street address'],
                ['city', 'City'],
                ['state', 'Published address state'],
                ['tradeName', 'DBA (optional)'],
                ['zip', 'ZIP (optional)'],
                ['status', 'Published status (optional)'],
                ['officers', 'Officers JSON array (optional)'],
                ['registeredAgent', 'Registered agent (optional)'],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    aria-label={'NC column ' + key}
                    value={mapping[key] ?? ''}
                    onChange={(e) => setMapping({ ...mapping, [key]: e.target.value })}
                    required={['id', 'legalName', 'address', 'city', 'state'].includes(key)}
                  />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <label>
          <input
            aria-label="State source access reviewed"
            type="checkbox"
            checked={reviewed}
            onChange={(e) => setReviewed(e.target.checked)}
            required
          />
          I reviewed source access and reuse permission for this import.
        </label>
        <div className="research-actions">
          <Button disabled={busy || !reviewed}>
            {busy ? 'Importing official records…' : 'Import official state records'}
          </Button>
          {nv && cursor && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(true)}
            >
              Import next official page
            </Button>
          )}
        </div>
      </form>
    </details>
  );
}
