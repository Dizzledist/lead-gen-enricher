'use client';
import { ResearchWorkflows } from './research-workflows';
import { ContactRecovery } from './contact-recovery';
import { LiveResearch, StateResearchSources } from './live-research';
import { useCallback, useEffect, useState, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  Users,
  Mail,
  Globe2,
  ShieldCheck,
  Coins,
  X,
  RefreshCw,
  Pause,
  Play,
  Square,
  Download,
  FileSearch,
} from 'lucide-react';
import {
  STATES,
  CATEGORIES,
  type EnrichmentSnapshot,
  type EnrichmentLead,
  type ResearchClaim,
} from '@businessos/core';
import { Button } from './ui/button';
import { ResearchSources } from './research-sources';
async function call<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch('/api' + path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message ?? 'Research request failed.');
  return data;
}
type Detail = {
  location: Record<string, unknown>;
  people: {
    id: string;
    name: string;
    role: string;
    review_status: string;
    updated_at?: string;
    evidence?: ResearchClaim[];
  }[];
  emails: {
    id: string;
    email: string;
    association: string;
    contact_id: string;
    last_check: { reason: string } | null;
    verification_status: string;
    deliverability: string;
    review_status: string;
  }[];
  evidence: { id: string; claim: ResearchClaim; review_status: string }[];
  attempts: {
    id: string;
    provider: string;
    status: string;
    error: string | null;
    useful_count: number;
    retry_after: string;
  }[];
  sources: { source_id: string; source_url: string }[];
  pages: { page: { url: string; status: string; error: string | null } }[];
  reviews: { id: string; actor_id: string; details: unknown; created_at: string }[];
};
export function Enrichment({ workspaceId }: { workspaceId: string }) {
  const searchParams = useSearchParams(),
    [data, setData] = useState<EnrichmentSnapshot | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [page, setPage] = useState(1),
    [filters, setFilters] = useState({
      state: '',
      city: '',
      category: '',
      filter: '',
      source: '',
      confidence: '',
      searchId: searchParams.get('jobId') ?? '',
    }),
    [detail, setDetail] = useState<EnrichmentLead | null>(null),
    [websiteEnabled, setWebsiteEnabled] = useState(true),
    [dnsEnabled, setDnsEnabled] = useState(true),
    [maxPages, setMaxPages] = useState(8),
    [maxRequests, setMaxRequests] = useState(400),
    [fullScope, setFullScope] = useState('selected');
  const query = new URLSearchParams({ ...filters, page: String(page) }).toString(),
    base = `/workspaces/${workspaceId}`;
  const load = useCallback(async () => {
    try {
      setData(await call<EnrichmentSnapshot>(base + '/enrichment?' + query));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [base, query]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => clearInterval(timer);
  }, [load]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setSelected([]);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const openLead = useCallback(
    (locationId: string) => {
      const found = data?.leads.find((l) => l.id === locationId);
      if (found) setDetail(found);
      else
        void call<Detail>(base + '/enrichment-detail?locationId=' + locationId)
          .then((d) =>
            setDetail({
              ...d.location,
              name: String(d.location.name ?? ''),
              city: String(d.location.city ?? ''),
              state: String(d.location.state ?? ''),
              address: String(d.location.address ?? ''),
              category: String(d.location.category ?? ''),
              website: typeof d.location.website === 'string' ? d.location.website : null,
              phone: typeof d.location.phone === 'string' ? d.location.phone : null,
              email: typeof d.location.email === 'string' ? d.location.email : null,
              is_example: d.location.is_example === true,
              id: locationId,
              emails: [],
              people: [],
              phones: [],
              sources: [],
              fields: {},
              status: 'pending',
              classification: '',
              cost_cents: 0,
              last_researched: null,
            } as EnrichmentLead),
          )
          .catch((e) => setError(e.message));
    },
    [data, base],
  );
  const openedLocation = useRef<string | null>(null),
    requestedLocation = searchParams.get('locationId');
  useEffect(() => {
    if (requestedLocation && openedLocation.current !== requestedLocation) {
      openedLocation.current = requestedLocation;
      openLead(requestedLocation);
    }
  }, [requestedLocation, openLead]);
  const create = (mode: string, scope: 'selected' | 'all' = 'selected', fullResearch = false) =>
    act(() =>
      call(base + '/enrichment', {
        method: 'POST',
        headers: { 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          mode,
          fullResearch,
          ...(scope === 'selected' && selected.length ? { locationIds: selected } : {}),
          ...(filters.searchId ? { searchId: filters.searchId } : {}),
          maxLeads: 500,
          maxPages,
          maxRequests,
          budgetCents: 0,
          providers: [
            ...(websiteEnabled ? ['website'] : []),
            ...(dnsEnabled ? ['verification'] : []),
          ],
        }),
      }),
    );
  const filter = (key: keyof typeof filters, value: string) => {
    setFilters({ ...filters, [key]: value });
    setPage(1);
    setSelected([]);
  };
  const summary = data?.summary ?? {};
  return (
    <div className="enrichment-page">
      <div className="enrichment-heading">
        <div>
          <span className="eyebrow">DIZZLE · CONTACT RESEARCH</span>
          <h1>Build a clearer contact picture.</h1>
          <p>
            Research public business contacts, review the evidence, and track what is still missing.
          </p>
        </div>
        <span className="label-mini">
          <ShieldCheck size={14} /> Research only · metered use requires approval
        </span>
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      <ResearchWorkflows
        workspaceId={workspaceId}
        showBackfill
        selectedIds={selected}
        searchId={filters.searchId}
      />
      <ContactRecovery workspaceId={workspaceId} leads={data?.leads ?? []} selectedIds={selected} />
      <LiveResearch workspaceId={workspaceId} selectedIds={selected} />
      <StateResearchSources workspaceId={workspaceId} />
      <div className="enrichment-stats">
        {[
          ['Total businesses', summary.businesses, Users],
          ['Businesses with emails', summary.with_email, Mail],
          ['Owner names', summary.owners, Users],
          ['Buyer contacts', summary.buyers, Users],
          ['Deliverable person-associated emails', summary.verified_person_emails, ShieldCheck],
          ['Missing emails', summary.missing_email, Mail],
          ['Research exhausted', summary.exhausted, FileSearch],
          ['Public research fees', '$' + ((summary.cost_cents ?? 0) / 100).toFixed(2), Coins],
        ].map(([label, value, Icon]) => {
          const I = Icon as typeof Users;
          return (
            <div className="card research-stat" key={String(label)}>
              <I size={18} />
              <span>{String(label)}</span>
              <strong>{value === undefined ? '—' : String(value)}</strong>
            </div>
          );
        })}
      </div>
      {!!summary.example_businesses && (
        <p className="research-scope-note">
          Workspace totals include {summary.example_businesses} EXAMPLE businesses. Their contacts
          and research results are simulated.
        </p>
      )}
      <div className="card research-controls">
        <div>
          <h2>Research queue</h2>
          <p>
            Website research is active. Syntax and MX checks do not prove mailbox deliverability or
            ownership.
          </p>
        </div>
        <div className="research-filters">
          <label>
            State
            <select
              aria-label="Enrichment state"
              value={filters.state}
              onChange={(e) => filter('state', e.target.value)}
            >
              <option value="">All states</option>
              {STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            City
            <input
              aria-label="Enrichment city"
              placeholder="Search city"
              value={filters.city}
              onChange={(e) => filter('city', e.target.value)}
            />
          </label>
          <label>
            Business type
            <select value={filters.category} onChange={(e) => filter('category', e.target.value)}>
              <option value="">All types</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Contact needs
            <select
              aria-label="Contact needs"
              value={filters.filter}
              onChange={(e) => filter('filter', e.target.value)}
            >
              {[
                ['', 'All contacts'],
                ['website', 'Has website'],
                ['store-email', 'Has store email'],
                ['owner-email', 'Has person-associated email'],
                ['verified-email', 'Has deliverable email'],
                ['missing-email', 'Missing email'],
                ['missing-owner', 'Missing owner'],
                ['missing-buyer', 'Missing buyer'],
                ['exhausted', 'Research exhausted'],
                ['unresolved', 'Unresolved contacts'],
                ['needs-verification', 'Pending email verification'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Source/provider
            <select value={filters.source} onChange={(e) => filter('source', e.target.value)}>
              <option value="">All sources</option>
              {['website', 'identity', 'licensing', 'directory', 'profile', 'search'].map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label>
            Business confidence
            <select
              value={filters.confidence}
              onChange={(e) => filter('confidence', e.target.value)}
            >
              <option value="">All confidence</option>
              <option value="high">High (80+)</option>
              <option value="low">Below 80 / unknown</option>
            </select>
          </label>
        </div>
        <div className="research-budgets">
          <label>
            <span>
              <input
                type="checkbox"
                checked={websiteEnabled}
                onChange={(e) => setWebsiteEnabled(e.target.checked)}
              />{' '}
              Website research
            </span>
          </label>
          <label>
            <span>
              <input
                type="checkbox"
                checked={dnsEnabled}
                onChange={(e) => setDnsEnabled(e.target.checked)}
              />{' '}
              DNS checks
            </span>
          </label>
          <label>
            Page limit per lead
            <input
              aria-label="Research page limit"
              type="number"
              min={2}
              max={15}
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value))}
            />
          </label>
          <label>
            Request limit per job
            <input
              aria-label="Research request limit"
              type="number"
              min={2}
              max={2000}
              value={maxRequests}
              onChange={(e) => setMaxRequests(Number(e.target.value))}
            />
          </label>
          <span>
            Up to 500 leads per job. Robots, redirects and terms count toward the request limit.
          </span>
          {filters.searchId && (
            <Button variant="ghost" onClick={() => filter('searchId', '')}>
              Clear search scope
            </Button>
          )}
        </div>
        <div className="research-full-action">
          <label>
            Full research selection
            <select
              aria-label="Full enrichment selection"
              value={fullScope}
              onChange={(e) => setFullScope(e.target.value)}
            >
              {[
                ['selected', 'Selected leads'],
                ['all', 'All leads in workspace / selected search'],
                ['missing-email', 'Missing email'],
                ['missing-owner', 'Missing owner'],
                ['missing-buyer', 'Missing buyer'],
                ['unresolved', 'Unresolved contacts'],
                ['verification', 'Needing verification'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            disabled={busy || (fullScope === 'selected' && !selected.length)}
            onClick={() =>
              void create(
                fullScope === 'missing-email'
                  ? 'missing'
                  : fullScope === 'missing-owner'
                    ? 'owners'
                    : fullScope === 'missing-buyer'
                      ? 'buyers'
                      : fullScope === 'unresolved'
                        ? 'unresolved'
                        : fullScope === 'verification'
                          ? 'verify'
                          : 'all',
                fullScope === 'selected' ? 'selected' : 'all',
                true,
              )
            }
          >
            Run Full Enrichment
          </Button>
        </div>
        <div className="research-actions">
          <Button disabled={busy || !selected.length} onClick={() => void create('all')}>
            <Search size={15} /> Enrich Selected {selected.length ? `(${selected.length})` : ''}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void create('missing', 'all')}>
            Enrich Missing
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void create('all', 'all')}>
            {filters.searchId ? 'Enrich Search' : 'Enrich All Leads'}
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !selected.length}
            onClick={() => void create('owners')}
          >
            Find Owner
          </Button>
          <Button
            variant="secondary"
            disabled={busy || !selected.length}
            onClick={() => void create('verify')}
          >
            Verify Emails
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void create('retry', 'all')}>
            <RefreshCw size={14} />
            Retry Failed
          </Button>
          <a className="button-link" href={'/api' + base + '/enrichment-export?' + query}>
            <Download size={14} /> Export CSV
          </a>
        </div>
        <p className="research-scope-note">
          {selected.length} selected. “Enrich Missing” and “Enrich All Leads” use{' '}
          {filters.searchId ? 'the selected discovery search' : 'all workspace leads'}; table
          filters apply to display and export.
        </p>
      </div>
      <div className="card research-table-card">
        <div className="research-table-title">
          <h2>Contacts & evidence</h2>
          <span>{data?.total ?? 0} matching businesses</span>
        </div>
        <div className="research-table-scroll">
          <table className="research-table">
            <thead>
              <tr>
                <th>
                  <input
                    type="checkbox"
                    aria-label="Select this contact page"
                    checked={
                      !!data?.leads.length && data.leads.every((l) => selected.includes(l.id))
                    }
                    onChange={(e) =>
                      setSelected(e.target.checked ? (data?.leads.map((l) => l.id) ?? []) : [])
                    }
                  />
                </th>
                {[
                  'Store',
                  'City/state',
                  'Owner',
                  'Purchasing contact',
                  'Store email',
                  'Person-associated email',
                  'Phone',
                  'Phone type',
                  'Contact confidence',
                  'Email verification',
                  'Sources checked',
                  'Enrichment status',
                  'Last researched',
                  'Actions',
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.leads.map((l) => (
                <tr key={l.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={'Select ' + l.name}
                      checked={selected.includes(l.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, l.id]
                            : selected.filter((id) => id !== l.id),
                        )
                      }
                    />
                  </td>
                  <td>
                    <button className="research-store" onClick={() => setDetail(l)}>
                      {l.name}
                    </button>
                    <small>{l.is_example ? 'EXAMPLE · SIMULATED' : 'SOURCE-BACKED'}</small>
                    {l.website && (
                      <span className="muted">
                        <Globe2 size={12} /> Website available
                      </span>
                    )}
                  </td>
                  <td>
                    {l.city}, {l.state}
                  </td>
                  <td>
                    {l.people
                      .filter((p) => p.role === 'owner')
                      .map((p) => p.name)
                      .join(', ') || 'Unknown'}
                  </td>
                  <td>
                    {l.people
                      .filter((p) => p.role === 'buyer')
                      .map((p) => p.name)
                      .join(', ') || 'Unknown'}
                  </td>
                  <td>
                    {l.emails
                      .filter((e) => e.kind === 'store')
                      .map((e) => e.email)
                      .join(', ') ||
                      l.email ||
                      'Missing'}
                  </td>
                  <td>
                    {l.emails
                      .filter((e) => e.kind === 'person' && ['owner', 'buyer'].includes(e.role))
                      .map((e) => e.email)
                      .join(', ') || 'Missing'}
                  </td>
                  <td>{l.phones[0]?.number || l.phone || 'Unknown'}</td>
                  <td>{l.phones[0]?.classification || 'unknown'}</td>
                  <td>
                    {l.classification}
                    <small>Business / person / contact scores in details</small>
                  </td>
                  <td>
                    {[...new Set(l.emails.map((e) => e.verification_status))].join(', ') ||
                      'Not checked'}
                  </td>
                  <td>{l.sources.join(', ') || 'Not researched'}</td>
                  <td>
                    <span className={'status status-' + l.status}>
                      {l.status.replaceAll('_', ' ')}
                    </span>
                  </td>
                  <td>
                    {l.last_researched ? new Date(l.last_researched).toLocaleString() : 'Never'}
                  </td>
                  <td>
                    <Button size="sm" variant="ghost" onClick={() => setDetail(l)}>
                      Review
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.leads.length === 0 && (
          <div className="empty-state">
            <Mail />
            <h3>No contacts match these filters.</h3>
            <p>Discover businesses in Lead Engine or adjust the contact filters.</p>
          </div>
        )}
        <div className="research-pagination">
          <Button
            variant="secondary"
            size="sm"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </Button>
          <span>
            Page {page} of {Math.max(1, Math.ceil((data?.total ?? 0) / 50))}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page * 50 >= (data?.total ?? 0)}
            onClick={() => setPage(page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
      <div className="research-bottom">
        <section className="card research-jobs">
          <h2>Persistent research jobs</h2>
          {!data?.jobs.length && <p>No enrichment jobs yet. Select leads to begin.</p>}
          {data?.jobs.map((j) => (
            <div className="research-job" key={j.id}>
              <div>
                <strong>
                  {j.mode === 'owners'
                    ? 'Owner research'
                    : j.mode === 'verify'
                      ? 'Email checks'
                      : 'Contact enrichment'}
                </strong>
                <span className={'status status-' + j.state}>{j.state.replaceAll('_', ' ')}</span>
                <small>
                  {j.done} / {j.total} leads · {j.requests} requests · $
                  {(j.cost_cents / 100).toFixed(2)}
                </small>
              </div>
              <div className="research-job-actions">
                {j.parent_id && <a href="/workflows">Managed by unified workflow</a>}
                {(j.parent_id
                  ? []
                  : ['queued', 'running'].includes(j.state)
                    ? [
                        ['pause', 'Pause', Pause],
                        ['cancel', 'Cancel', Square],
                      ]
                    : j.state === 'paused'
                      ? [
                          ['resume', 'Resume', Play],
                          ['cancel', 'Cancel', Square],
                        ]
                      : ['failed', 'partially_completed'].includes(j.state)
                        ? [['retry', 'Retry', RefreshCw]]
                        : []
                ).map(([action, label, Icon]) => {
                  const I = Icon as typeof Pause;
                  return (
                    <Button
                      key={String(action)}
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void act(() =>
                          call(base + `/enrichment/${j.id}/${action}`, { method: 'POST' }),
                        )
                      }
                    >
                      <I size={13} />
                      {String(label)}
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
        <section className="card research-providers">
          <h2>Research waterfall</h2>
          <p>A missing owner remains a separate research task after a business inbox is found.</p>
          <p>
            Existing contacts, selected research sources, evidence resolution and optional DNS
            checks share the same persistent job.
          </p>
          <p>
            Configure the source order, permitted dataset imports and request limits below. Paid
            APIs require separate admin enablement, checked quota and bounded approval.
          </p>
        </section>
      </div>
      <ResearchSources
        workspaceId={workspaceId}
        onFilter={(value) => filter('filter', value)}
        onDetail={openLead}
      />
      {detail && (
        <ContactDetail
          lead={detail}
          base={base}
          onClose={() => setDetail(null)}
          onChange={() => void load()}
        />
      )}
    </div>
  );
}
function ContactDetail({
  lead,
  base,
  onClose,
  onChange,
}: {
  lead: EnrichmentLead;
  base: string;
  onClose: () => void;
  onChange: () => void;
}) {
  const [data, setData] = useState<Detail | null>(null),
    [error, setError] = useState(''),
    [note, setNote] = useState(''),
    [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      call<Detail>(base + '/enrichment-detail?locationId=' + lead.id)
        .then(setData)
        .catch((e) => setError(e.message)),
    [base, lead.id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const review = async (
    entity: string,
    id: string,
    decision: string,
    extra: Record<string, unknown> = {},
  ) => {
    setBusy(true);
    try {
      await call(base + '/contact-review', {
        method: 'POST',
        body: JSON.stringify({ locationId: lead.id, entity, id, decision, note, ...extra }),
      });
      await load();
      onChange();
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="lead-drawer research-detail"
        role="dialog"
        aria-modal="true"
        aria-label="Contact research details"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <span className="eyebrow">CONTACT EVIDENCE</span>
          <button aria-label="Close contact details" onClick={onClose}>
            <X />
          </button>
        </div>
        <h2>{lead.name}</h2>
        <p>
          {lead.address}, {lead.city}, {lead.state}
        </p>
        <p>
          {lead.category} · {lead.is_example ? 'EXAMPLE' : 'Real source-backed record'}
        </p>
        {lead.website && (
          <a href={lead.website} target="_blank" rel="noreferrer">
            {lead.website}
          </a>
        )}
        {error && (
          <p role="alert" className="error-banner">
            {error}
          </p>
        )}
        <h3>Research completion by field</h3>
        <dl className="research-fields">
          {Object.entries(lead.fields).map(([field, v]) => (
            <div key={field}>
              <dt>{field.replaceAll('_', ' ')}</dt>
              <dd>
                <strong>{v.state}</strong> · {v.reason}
              </dd>
            </div>
          ))}
        </dl>
        <h3>Manual review</h3>
        <label className="research-note">
          Review note (required)
          <textarea
            aria-label="Contact review note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Explain the correction and its supporting evidence."
          />
        </label>
        <h3>People & roles</h3>
        {!data?.people.filter((p) => p.name).length && (
          <p>No supported owner, manager or buyer name found.</p>
        )}
        {data?.people
          .filter((p) => p.name)
          .map((p) => (
            <form
              className="research-evidence"
              key={p.id}
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                void review('person', p.id, 'confirmed', {
                  name: String(form.get('personName')),
                  role: String(form.get('role')),
                });
              }}
            >
              <label>
                Name
                <input name="personName" defaultValue={p.name} />
              </label>
              <label>
                Role
                <select name="role" defaultValue={p.role}>
                  {['owner', 'buyer', 'manager', 'officer', 'registered_agent', 'unknown'].map(
                    (role) => (
                      <option key={role}>{role}</option>
                    ),
                  )}
                </select>
              </label>
              <span>Review: {p.review_status}</span>
              {p.updated_at && (
                <small>Last checked / updated: {new Date(p.updated_at).toLocaleString()}</small>
              )}
              {Array.isArray(p.evidence) && (
                <small>
                  Published roles:{' '}
                  {[
                    ...new Set(
                      p.evidence.map((c) => c.roleDetail?.replaceAll('_', ' ')).filter(Boolean),
                    ),
                  ].join(', ') || 'See source evidence'}
                </small>
              )}
              <div>
                <Button size="sm" disabled={busy || note.length < 3} type="submit">
                  Save correction
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || note.length < 3}
                  onClick={() => void review('person', p.id, 'rejected')}
                >
                  Reject association
                </Button>
              </div>
            </form>
          ))}
        <h3>Email addresses</h3>
        {data?.emails.map((e) => (
          <div className="research-evidence" key={e.id}>
            <strong>{e.email}</strong>
            <p>
              {e.association} · {e.verification_status} · Deliverability: {e.deliverability}
            </p>
            <p>{e.last_check?.reason ?? 'Unverified published address.'}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void review('email', e.id, 'confirmed', { email: String(form.get('email')) });
              }}
            >
              <label>
                Correct email address
                <input name="email" type="email" defaultValue={e.email} required />
              </label>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={busy || note.length < 3}
              >
                Save email correction
              </Button>
            </form>
            <label>
              Associate with person
              <select
                aria-label={'Association for ' + e.email}
                value={e.contact_id}
                onChange={(event) =>
                  void review('email', e.id, 'confirmed', {
                    personId: event.target.value,
                    association: data.people.find((p) => p.id === event.target.value)?.name
                      ? 'person'
                      : 'business',
                  })
                }
                disabled={busy || note.length < 3}
              >
                {data?.people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name ?? 'Generic business inbox'} ({p.role})
                  </option>
                ))}
              </select>
            </label>
            <div>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || note.length < 3}
                onClick={() => void review('email', e.id, 'confirmed')}
              >
                Confirm association
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || note.length < 3}
                onClick={() => void review('email', e.id, 'rejected')}
              >
                Reject
              </Button>
            </div>
            <small>Human review does not establish deliverability.</small>
          </div>
        ))}
        <h3>Evidence & independent confidence</h3>
        {data?.evidence.map((e) => (
          <div className="research-evidence" key={e.id}>
            <span className="label-mini">
              {e.claim.kind} · {e.claim.association}
            </span>
            <strong>{e.claim.value}</strong>
            <a href={e.claim.sourceUrl} target="_blank" rel="noreferrer">
              {e.claim.title || e.claim.sourceUrl}
            </a>
            <p>{e.claim.excerpt}</p>
            <small>
              Business identity {e.claim.businessConfidence} · Person-to-business{' '}
              {e.claim.personConfidence} · Person-to-role {e.claim.roleConfidence ?? 0} ?
              Email-to-business {e.claim.emailBusinessConfidence ?? 0} ? Email-to-person{' '}
              {e.claim.contactConfidence}
            </small>
            <small>
              {e.claim.method} · {new Date(e.claim.retrievedAt).toLocaleString()} ·{' '}
              {e.review_status}
            </small>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || note.length < 3}
              onClick={() => void review('evidence', e.id, 'rejected')}
            >
              Reject claim
            </Button>
          </div>
        ))}
        <h3>Sources attempted</h3>
        {data?.attempts.map((a) => (
          <div className="research-evidence" key={a.id}>
            <strong>
              {a.provider} · {a.status}
            </strong>
            <p>{a.error ?? `${a.useful_count} new evidence records · metered costs shown above`}</p>
            <small>Next normal attempt: {new Date(a.retry_after).toLocaleString()}</small>
          </div>
        ))}
        {data?.pages.map(({ page: p }, i) => (
          <div className="research-page-attempt" key={p.url + i}>
            <a href={p.url} target="_blank" rel="noreferrer">
              {p.url}
            </a>
            <span>{p.status}</span>
            {p.error && <p>{p.error}</p>}
          </div>
        ))}
        <h3>Discovery source history</h3>
        {data?.sources.map((s, i) => (
          <p key={i}>
            <a href={s.source_url} target="_blank" rel="noreferrer">
              {s.source_id}
            </a>
          </p>
        ))}
        <h3>Review audit trail</h3>
        {data?.reviews.map((r) => (
          <div className="research-evidence" key={r.id}>
            <small>
              {r.actor_id} · {new Date(r.created_at).toLocaleString()}
            </small>
            <p>{JSON.stringify(r.details)}</p>
          </div>
        ))}
      </aside>
    </div>
  );
}
