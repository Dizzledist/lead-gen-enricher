'use client';
import { useEffect, useState, useCallback } from 'react';
import {
  type EnrichmentLead,
  type LeadReview,
  type ResearchConfidence,
  ReviewKind,
  PreparedProvider,
  ProviderPreparation,
  STATES,
} from '@businessos/core';
import { Button } from './ui/button';
async function api<T>(path: string, body?: unknown) {
  const response = await fetch(
    '/api' + path,
    body
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const v = await response.json();
  if (!response.ok) throw new Error(v.error?.message ?? 'Research request failed.');
  return v as T;
}
const label = (s: string) => s.replaceAll('_', ' ').replaceAll('-', ' ');
export function ContactRecovery({
  workspaceId,
  leads,
  selectedIds,
}: {
  workspaceId: string;
  leads: EnrichmentLead[];
  selectedIds: string[];
}) {
  const base = '/workspaces/' + workspaceId,
    [open, setOpen] = useState(false),
    [reviews, setReviews] = useState<LeadReview[]>([]),
    [confidences, setConfidences] = useState<ResearchConfidence[]>([]),
    [showExamples, setShowExamples] = useState(false),
    [locationId, setLocationId] = useState(''),
    [kind, setKind] = useState<string>('website'),
    [proposal, setProposal] = useState(''),
    [sourceUrl, setSourceUrl] = useState(''),
    [note, setNote] = useState(''),
    [relatedId, setRelatedId] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [notes, setNotes] = useState<Record<string, string>>({}),
    [access, setAccess] = useState<Record<string, boolean>>({});
  const chosen = leads.find((l) => l.id === locationId),
    load = useCallback(async () => {
      const v = await api<{ reviews: LeadReview[]; confidences: ResearchConfidence[] }>(
        base + '/lead-reviews',
      );
      setReviews(v.reviews);
      setConfidences(v.confidences);
    }, [base]);
  useEffect(() => {
    if (!open) return;
    void load().catch((e) => setError(e.message));
    const timer = setInterval(() => void load().catch((e) => setError(e.message)), 5000);
    return () => clearInterval(timer);
  }, [open, load]);
  async function act(run: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await run();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decide(r: LeadReview, decision: string) {
    await act(async () => {
      const result = await api<{ parentId: string | null }>(base + '/lead-review-decision', {
        id: r.id,
        revision: r.revision,
        decision,
        note: notes[r.id] ?? '',
        accessReviewed: access[r.id] ?? false,
      });
      setNotice(
        result.parentId
          ? 'Correction saved; missing-field research was queued automatically.'
          : 'Review saved. Email deliverability and missing identities remain separate.',
      );
    });
  }
  const pending = reviews.filter((r) => r.state === 'pending' && (showExamples || !r.is_example));
  return (
    <details className="panel contact-recovery" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Contact recovery &amp; review</summary>
      <p>
        Check proposed websites, correct lead information and review unresolved evidence. Approved
        website/category corrections are retained and automatically queue missing-field research.
      </p>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="success-banner">
          {notice}
        </p>
      )}
      <div className="research-actions">
        <Button
          disabled={busy || !selectedIds.length}
          onClick={() =>
            void act(async () => {
              const v = await api<{ parentIds: string[]; alreadyComplete: number }>(
                base + '/retry-missing',
                { locationIds: selectedIds, maxRequests: 200, maxPages: 8 },
              );
              setNotice(
                `${v.parentIds.length} missing-field workflows queued; ${v.alreadyComplete} already complete. Cached sources and access restrictions are respected.`,
              );
            })
          }
        >
          Retry Missing Fields ({selectedIds.length} selected)
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void act(load)}>
          Refresh review queue
        </Button>
      </div>
      <details className="recovery-proposal">
        <summary>Propose a lead correction</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await api(base + '/lead-reviews', {
                locationId,
                kind,
                proposal: proposal || undefined,
                sourceUrl: sourceUrl || undefined,
                note,
                relatedId: relatedId || undefined,
              });
              setNotice(
                'Proposal saved. Website validation continues automatically; uncertain matches require review.',
              );
              setNote('');
            });
          }}
        >
          <div className="form-grid">
            <label>
              Business to review
              <select
                aria-label="Business to review"
                required
                value={locationId}
                onChange={(e) => {
                  setLocationId(e.target.value);
                  setRelatedId('');
                }}
              >
                <option value="">Choose a business from this results page</option>
                {leads.map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.name}
                    {l.is_example ? ' · EXAMPLE' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Correction type
              <select
                aria-label="Correction type"
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setRelatedId('');
                }}
              >
                {ReviewKind.options.map((k) => (
                  <option value={k} key={k}>
                    {label(k)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {['website', 'category'].includes(kind) ? 'Proposed value' : 'Disputed information'}
              <input
                aria-label="Proposed correction value"
                value={proposal}
                onChange={(e) => setProposal(e.target.value)}
                required={['website', 'category'].includes(kind)}
                placeholder={
                  kind === 'website'
                    ? 'https://official-business.com/'
                    : kind === 'category'
                      ? 'Correct business category'
                      : 'Describe the disputed information'
                }
              />
            </label>
            <label>
              Supporting source URL
              <input
                aria-label="Correction supporting source"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                required={['website', 'category'].includes(kind)}
              />
            </label>
            {['email', 'contact', 'owner_conflict'].includes(kind) && (
              <label>
                Contact or email to review
                <select
                  aria-label="Contact or email to review"
                  value={relatedId}
                  onChange={(e) => setRelatedId(e.target.value)}
                >
                  <option value="">Choose the existing evidence</option>
                  {(kind === 'email' ? (chosen?.emails ?? []) : (chosen?.people ?? [])).map((c) => (
                    <option value={c.id} key={c.id}>
                      {'email' in c ? c.email : c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Correction evidence note
              <textarea
                aria-label="Correction evidence note"
                minLength={8}
                maxLength={1000}
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          </div>
          {chosen && (
            <p>
              For person-name, role, email-address or person-email association edits,{' '}
              <a href={base + '/enrichment?locationId=' + chosen.id}>
                open the contact evidence drawer
              </a>
              . Review decisions keep mailbox deliverability separate.
            </p>
          )}
          {locationId && (
            <div className="pipeline-counts">
              {(
                [
                  'business_identity',
                  'owner_association',
                  'manager_association',
                  'purchasing_authority',
                  'person_email_association',
                  'email_deliverability',
                ] as const
              ).map((key) => (
                <div key={key}>
                  <span>{label(key)}</span>
                  <strong>
                    {confidences.find((c) => c.location_id === locationId)?.[key] ?? 'unknown'}
                  </strong>
                </div>
              ))}
            </div>
          )}
          <Button disabled={busy || !locationId}>Save correction proposal</Button>
        </form>
      </details>
      <label>
        <input
          type="checkbox"
          checked={showExamples}
          onChange={(e) => setShowExamples(e.target.checked)}
        />
        Show EXAMPLE reviews
      </label>
      <p>
        {pending.length} pending reviews shown. This queue is limited to 200 rows; original source
        observations are retained.
      </p>
      <div className="lead-review-grid">
        {pending.map((r) => (
          <section className="lead-review-card" key={r.id} data-review-id={r.id}>
            <h3>
              {r.name}
              {r.is_example ? ' · EXAMPLE' : ''}
            </h3>
            <strong>{label(r.kind)}</strong>
            {r.proposal && <p className="review-value">{r.proposal}</p>}
            {r.source_url && (
              <a href={r.source_url} target="_blank" rel="noreferrer">
                Supporting source
              </a>
            )}
            {typeof r.evidence.reason === 'string' && <p>{r.evidence.reason}</p>}
            {Array.isArray(r.evidence.signals) && (
              <p>
                Association evidence:{' '}
                {r.evidence.signals.map(String).join(', ') || 'insufficient independent signals'}
              </p>
            )}
            {typeof r.evidence.confidence === 'number' && (
              <p>Business association confidence: {r.evidence.confidence}/100</p>
            )}
            {typeof r.evidence.error === 'string' && (
              <p className="coverage-warning">{r.evidence.error}</p>
            )}
            {r.kind === 'website' && (
              <label>
                <input
                  aria-label={'Access review for ' + r.id}
                  type="checkbox"
                  checked={access[r.id] ?? false}
                  onChange={(e) => setAccess({ ...access, [r.id]: e.target.checked })}
                />
                I reviewed the business association and proposed website access terms. Robots and
                access restrictions still apply.
              </label>
            )}
            <label>
              Review decision note
              <textarea
                aria-label={'Review decision note for ' + r.id}
                value={notes[r.id] ?? ''}
                minLength={8}
                maxLength={1000}
                onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
              />
            </label>
            <div className="job-controls">
              {r.kind !== 'duplicate' && (
                <Button
                  size="sm"
                  disabled={
                    busy ||
                    (notes[r.id]?.trim().length ?? 0) < 8 ||
                    (r.kind === 'website' && !access[r.id])
                  }
                  onClick={() => void decide(r, 'approve')}
                >
                  {['website', 'category'].includes(r.kind)
                    ? 'Approve correction & retry'
                    : 'Confirm reviewed evidence'}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || (notes[r.id]?.trim().length ?? 0) < 8}
                onClick={() => void decide(r, 'reject')}
              >
                {r.kind === 'website' && 'currentState' in r.evidence
                  ? 'Mark saved website incorrect'
                  : r.kind === 'duplicate'
                    ? 'Keep locations separate'
                    : 'Reject proposal'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || (notes[r.id]?.trim().length ?? 0) < 8}
                onClick={() => void decide(r, 'resolve')}
              >
                Resolve with note
              </Button>
            </div>
            {r.kind === 'duplicate' && (
              <a href={base + '/leads#duplicate-review'}>Open duplicate review controls</a>
            )}
            <a href={base + '/enrichment?locationId=' + r.location_id}>
              Contact confidence and source evidence
            </a>
          </section>
        ))}
      </div>
      {open && <PublicRecords workspaceId={workspaceId} />}
      {open && <ProviderPreparationPanel workspaceId={workspaceId} />}
    </details>
  );
}
function PublicRecords({ workspaceId }: { workspaceId: string }) {
  const [state, setState] = useState('CO'),
    [city, setCity] = useState('Denver'),
    [limit, setLimit] = useState(25),
    [reviewed, setReviewed] = useState(false),
    [cursor, setCursor] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  async function sync(next = false) {
    setBusy(true);
    setError('');
    try {
      const v = await api<{
        count: number;
        cached: boolean;
        nextCursor: string | null;
        requests: number;
        publisherUpdatedAt?: string | null;
        expiredPublishedTerms?: number;
      }>(`/workspaces/${workspaceId}/public-record-import`, {
        sourceId: 'co-tobacco',
        city: city || undefined,
        limit,
        after: next ? cursor : undefined,
        accessReviewed: reviewed,
      });
      setCursor(v.nextCursor);
      setMessage(
        `${v.count} published licensing records imported${v.cached ? ' from cache' : ''}; ${v.requests} source requests. ${v.publisherUpdatedAt ? 'Publisher snapshot: ' + v.publisherUpdatedAt.slice(0, 10) + '. ' : ''}${v.expiredPublishedTerms ? v.expiredPublishedTerms + ' published license terms have expired; current renewals are unknown. ' : ''}${v.nextCursor ? 'More pages remain; coverage is partial.' : 'This selected source page has no further rows.'}`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="public-record-import">
      <summary>Import official public licensing records</summary>
      <p>
        Colorado tobacco-license data has a published Public Domain license. The source provides
        legal/DBA names, physical addresses and license details; it does not establish owners,
        buyers or emails. Other states require a separately reviewed source or permitted file
        import.
      </p>
      <a
        href="https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds"
        target="_blank"
        rel="noreferrer"
      >
        Colorado publisher and license metadata
      </a>
      <div className="form-grid">
        <label>
          Public-record state
          <select
            aria-label="Public-record state"
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              setCursor(null);
            }}
          >
            {STATES.map(([code, name]) => (
              <option value={code} key={code}>
                {name}
                {code === 'CO' ? ' · reviewed API' : ' · unconfigured'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Public-record city
          <input
            aria-label="Public-record city"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setCursor(null);
            }}
          />
        </label>
        <label>
          Public records per page
          <input
            aria-label="Public records per page"
            type="number"
            min={1}
            max={100}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
        </label>
      </div>
      <label>
        <input
          aria-label="Public dataset access reviewed"
          type="checkbox"
          checked={reviewed}
          onChange={(e) => setReviewed(e.target.checked)}
        />
        I reviewed the published license and permitted use.
      </label>
      {state !== 'CO' && (
        <p>No automated source is configured for this state. Use the reviewed CSV/JSON importer.</p>
      )}
      <div className="job-controls">
        <Button disabled={busy || !reviewed || state !== 'CO'} onClick={() => void sync()}>
          Import bounded public records
        </Button>
        <Button
          variant="secondary"
          disabled={busy || !reviewed || state !== 'CO' || !cursor}
          onClick={() => void sync(true)}
        >
          Import next source page
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
function ProviderPreparationPanel({ workspaceId }: { workspaceId: string }) {
  const [provider, setProvider] = useState<(typeof PreparedProvider.options)[number]>('search'),
    [config, setConfig] = useState(() => ProviderPreparation.parse({ provider: 'search' })),
    [notice, setNotice] = useState(''),
    [error, setError] = useState('');
  useEffect(() => {
    void api<{ providers: { provider: string; config: unknown }[] }>(
      `/workspaces/${workspaceId}/provider-preparations`,
    )
      .then((v) =>
        setConfig(
          ProviderPreparation.parse(
            v.providers.find((p) => p.provider === provider)?.config ?? { provider },
          ),
        ),
      )
      .catch((e) => setError(e.message));
  }, [provider, workspaceId]);
  return (
    <details className="provider-preparation">
      <summary>Prepare optional enrichment providers</summary>
      <p>
        These preparation limits cannot authorize live calls. Use Live research providers &
        approvals for the separate Openmart enablement, quota check and bounded approval. Other
        commercial integrations remain disabled. Credentials alone cannot activate execution.
      </p>
      <label>
        Prepared provider
        <select
          aria-label="Prepared provider"
          value={provider}
          onChange={(e) => setProvider(e.target.value as typeof provider)}
        >
          {PreparedProvider.options.map((p) => (
            <option value={p} key={p}>
              {label(p)}
            </option>
          ))}
        </select>
      </label>
      <div className="form-grid">
        {(
          [
            ['requestLimit', 'Prepared request limit'],
            ['jobBudgetCents', 'Prepared job budget (cents)'],
            ['perContactBudgetCents', 'Prepared per-contact budget (cents)'],
            ['quotedRequestCents', 'Quoted request price (cents)'],
          ] as const
        ).map(([key, name]) => (
          <label key={key}>
            {name}
            <input
              aria-label={name}
              type="number"
              min={key === 'requestLimit' ? 1 : 0}
              max={key === 'jobBudgetCents' ? 100000 : key === 'requestLimit' ? 1000 : 10000}
              value={config[key]}
              onChange={(e) => setConfig({ ...config, [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <Button
        variant="secondary"
        onClick={() => {
          setError('');
          void api(`/workspaces/${workspaceId}/provider-preparations`, {
            ...config,
            provider,
            mode: 'disabled',
          })
            .then(() => setNotice('Preparation saved. Live execution remains disabled.'))
            .catch((e) => setError(e.message));
        }}
      >
        Save provider preparation
      </Button>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
