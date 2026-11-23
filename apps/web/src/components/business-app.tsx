'use client';
import { ResearchOptions, ResearchWorkflows, PipelineDashboard } from './research-workflows';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import {
  LayoutDashboard,
  Building2,
  Bot,
  ListTodo,
  Workflow,
  ShieldCheck,
  Activity,
  ChartNoAxesCombined,
  Plug,
  Settings,
  Search,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Bell,
  CircleHelp,
  Play,
  Pause,
  Square,
  Download,
  MapPin,
  SlidersHorizontal,
  Check,
  CheckCircle2,
  LoaderCircle,
  X,
  Users,
  Globe2,
  Target,
  Mail,
  LockKeyhole,
  FileSearch,
  Clock3,
  MoreHorizontal,
  Save,
  RotateCcw,
  Database,
  Layers3,
  CircleDot,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  flexRender,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import {
  DEFAULT_SEARCH,
  STATES,
  CATEGORIES,
  WORKFLOW_STEPS,
  SearchSchema,
  geographyLabel,
  type SearchConfig,
  type Snapshot,
  type DiscoveryJob,
  type Lead,
} from '@businessos/core';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { Enrichment } from './enrichment';
import {
  SourceSelector,
  SourceManager,
  JobSourceStats,
  OriginBadge,
  DuplicateReview,
} from './discovery-controls';
type Icon = typeof Activity;
type Catalog = {
  sources: { id: string; name: string; status: string; description: string; attribution: string }[];
  agents: {
    id: string;
    name: string;
    parentId: string | null;
    workspaceId: string | null;
    role: string;
    tools: string[];
    responsibilities: string;
  }[];
};
const globalNav: [string, string, Icon][] = [
  ['Overview', '/', LayoutDashboard],
  ['Businesses', '/businesses', Building2],
  ['Agents', '/agents', Bot],
  ['Tasks & Projects', '/tasks', ListTodo],
  ['Workflows', '/workflows', Workflow],
  ['Approvals', '/approvals', ShieldCheck],
  ['Activity', '/activity', Activity],
  ['Analytics', '/analytics', ChartNoAxesCombined],
  ['Integrations', '/integrations', Plug],
  ['Settings', '/settings', Settings],
];
const businessNav: [string, string, Icon][] = [
  ['Overview', '', LayoutDashboard],
  ['Lead Engine', 'lead-engine', FileSearch],
  ['Leads & Contacts', 'leads', Users],
  ['Enrichment', 'enrichment', Layers3],
  ['Outreach Campaigns', 'outreach', Mail],
  ['Sales & CRM', 'crm', Target],
  ['SEO', 'seo', Globe2],
  ['Projects', 'projects', ListTodo],
  ['Analytics', 'analytics', ChartNoAxesCombined],
  ['Sources', 'sources', Database],
  ['Settings', 'settings', Settings],
];
const implemented = new Set([
  '',
  'lead-engine',
  'leads',
  'analytics',
  'settings',
  'sources',
  'enrichment',
]);
const empty: Snapshot = {
  workspaces: [],
  jobs: [],
  leads: [],
  events: [],
  runtimeMode: 'portable',
};
async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Request failed.');
  return data as T;
}
function relative(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  return minutes < 1
    ? 'Just now'
    : minutes < 60
      ? `${minutes}m ago`
      : minutes < 1440
        ? `${Math.floor(minutes / 60)}h ago`
        : new Date(value).toLocaleDateString();
}
function Status({ value, label }: { value: string; label?: string }) {
  return (
    <span className={cn('status', `status-${value}`)}>
      <span />
      {label ?? value.replaceAll('_', ' ')}
    </span>
  );
}
function Empty({
  icon: Icon = FileSearch,
  title,
  description,
  children,
}: {
  icon?: Icon;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={25} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {children}
    </div>
  );
}
function SectionTitle({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="title-actions">{children}</div>
    </div>
  );
}
function Metric({
  label,
  value,
  icon: Icon,
  detail,
  tone = 'teal',
}: {
  label: string;
  value: string | number;
  icon: Icon;
  detail: string;
  tone?: string;
}) {
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span>{label}</span>
        <div className={cn('metric-icon', tone)}>
          <Icon size={19} />
        </div>
      </div>
      <strong>{value}</strong>
      <div className="metric-detail">{detail}</div>
    </div>
  );
}
function BusinessLogo({ id, small = false }: { id: string; small?: boolean }) {
  return (
    <div className={cn('business-logo', id, small && 'small')}>
      {id === 'dizzle' ? 'D' : id === 'cheddr' ? 'c' : 'H'}
    </div>
  );
}

export function BusinessApp() {
  return (
    <Suspense fallback={<div className="initial-loading">Loading BusinessOS…</div>}>
      <App />
    </Suspense>
  );
}
function App() {
  const pathname = usePathname(),
    router = useRouter();
  const segments = pathname.split('/').filter(Boolean);
  const workspaceId = segments[0] === 'workspaces' ? segments[1] || 'dizzle' : 'dizzle';
  const view =
    segments[0] === 'workspaces' ? segments[2] || 'business-overview' : segments[0] || 'overview';
  const [snapshot, setSnapshot] = useState<Snapshot>(empty),
    [catalog, setCatalog] = useState<Catalog>({ sources: [], agents: [] });
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [collapsed, setCollapsed] = useState(false),
    [mobile, setMobile] = useState(false),
    [loaded, setLoaded] = useState(false),
    [login, setLogin] = useState(false),
    [token, setToken] = useState('');
  const load = useCallback(async () => {
    try {
      const data = await api<Snapshot>(`/workspaces/${workspaceId}/snapshot`);
      setSnapshot(data);
      setLoaded(true);
      setError('');
      setLogin(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load workspace.';
      setError(message);
      if (message.includes('Sign in')) setLogin(true);
    }
  }, [workspaceId]);
  useEffect(() => {
    let active = true;
    setSnapshot(empty);
    setLoaded(false);
    const poll = async () => {
      try {
        const data = await api<Snapshot>(`/workspaces/${workspaceId}/snapshot`);
        if (active) {
          setSnapshot(data);
          setLoaded(true);
          setError('');
          setLogin(false);
        }
      } catch (e) {
        if (active) {
          const message = e instanceof Error ? e.message : 'Could not load workspace.';
          setError(message);
          if (message.includes('Sign in')) setLogin(true);
        }
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [workspaceId]);
  useEffect(() => {
    void api<Catalog>('/catalog')
      .then(setCatalog)
      .catch(() => {});
  }, [loaded]);
  useEffect(() => {
    setMobile(false);
  }, [pathname]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);
  const workspace = snapshot.workspaces.find((w) => w.id === workspaceId);
  const title =
    view === 'business-overview'
      ? workspace?.name
      : globalNav.find(([, href]) => href === '/' + view)?.[0] ||
        businessNav.find(([, href]) => href === view)?.[0] ||
        'Overview';
  const activeJobs = snapshot.jobs.filter((j) => ['running', 'queued'].includes(j.state));
  const notify = (message: string) => setNotice(message);
  if (login)
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="brand">
            <div className="brand-symbol">
              <Layers3 size={22} />
            </div>
            Business<span>OS</span>
          </div>
          <h1>Welcome back.</h1>
          <p>Enter your administrator access token to open your workspaces.</p>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              try {
                await api('/auth', { method: 'POST', body: JSON.stringify({ token }) });
                await load();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            <label>
              Access token
              <input
                type="password"
                autoComplete="current-password"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <Button type="submit">Sign in</Button>
          </form>
          {error && (
            <p role="alert" className="error-text">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  return (
    <div className={cn('app-shell', collapsed && 'collapsed', mobile && 'mobile-open')}>
      <aside className="sidebar">
        <Link href="/" className="brand">
          <div className="brand-symbol">
            <Layers3 size={21} />
          </div>
          <span className="brand-text">
            Business<span>OS</span>
            <span className="brand-beta">BETA</span>
          </span>
        </Link>
        <button className="workspace-switch" onClick={() => router.push('/businesses')}>
          <span className="org-avatar">A</span>
          <span className="workspace-switch-text">
            <strong>Alex’s workspace</strong>
            <small>BusinessOS Group</small>
          </span>
          <ChevronDown size={15} />
        </button>
        <div className="nav-section-label">WORKSPACE</div>
        <nav aria-label="Global navigation">
          {globalNav.map(([label, href, Icon]) => (
            <Link
              key={href}
              href={href}
              title={label}
              className={cn(
                'nav-item',
                (href === '/' ? pathname === '/' : pathname === href) && 'active',
              )}
            >
              <Icon size={18} />
              <span>{label}</span>
              {label === 'Workflows' && activeJobs.length > 0 && (
                <b className="nav-count">{activeJobs.length}</b>
              )}
            </Link>
          ))}
        </nav>
        <div className="nav-section-label businesses-label">
          YOUR BUSINESSES
          <Link href="/businesses" aria-label="View businesses">
            <Plus size={15} />
          </Link>
        </div>
        {snapshot.workspaces.map((w) => (
          <Link
            key={w.id}
            className={cn(
              'business-link',
              segments[0] === 'workspaces' && workspaceId === w.id && 'selected',
            )}
            href={'/workspaces/' + w.id}
          >
            <BusinessLogo id={w.id} small />
            <span>{w.name}</span>
            {w.enabledModules.length === 0 && <span className="tiny-planned">Soon</span>}
          </Link>
        ))}
        <div className="sidebar-bottom">
          <div className="phase-card">
            <div>
              <span className="phase-spark">✦</span>
              <strong>Built to work together.</strong>
            </div>
            <p>
              One operating system.
              <br />
              Every business, in sync.
            </p>
            <span>Phase 2 · Discovery</span>
          </div>
          <button
            className="collapse-button"
            onClick={() => setCollapsed(!collapsed)}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span>Collapse sidebar</span>
          </button>
          <div className="user-card">
            <div className="user-avatar">AL</div>
            <div>
              <strong>Alex</strong>
              <small>Workspace administrator</small>
            </div>
            <button aria-label="Open account settings" onClick={() => router.push('/settings')}>
              <MoreHorizontal size={18} />
            </button>
          </div>
        </div>
      </aside>
      {mobile && (
        <button
          className="mobile-backdrop"
          aria-label="Close menu"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <PanelLeftOpen size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{title || 'Overview'}</strong>
          </div>
          <div className="topbar-right">
            <span className="environment-badge">
              <span />
              {snapshot.runtimeMode === 'portable' ? 'Local demo' : 'Infrastructure mode'}
            </span>
            <button
              className="icon-button"
              aria-label="View documentation and phase status"
              onClick={() => router.push('/settings')}
            >
              <CircleHelp size={19} />
            </button>
            <button
              className="icon-button notification-button"
              aria-label="View activity"
              onClick={() => router.push('/activity')}
            >
              <Bell size={19} />
              {snapshot.events.length > 0 && <i />}
            </button>
            <div className="user-avatar top-avatar">AL</div>
          </div>
        </header>
        {segments[0] === 'workspaces' && (
          <div className="business-subnav">
            <div className="business-heading">
              <BusinessLogo id={workspaceId} small />
              <select
                aria-label="Business workspace"
                value={workspaceId}
                onChange={(e) => router.push('/workspaces/' + e.target.value)}
              >
                {snapshot.workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            {workspace?.enabledModules.includes('lead-engine') && (
              <nav aria-label="Business navigation">
                {businessNav.map(([label, href]) => (
                  <Link
                    key={label}
                    href={`/workspaces/${workspaceId}${href ? '/' + href : ''}`}
                    className={cn(
                      (href === '' ? view === 'business-overview' : view === href) && 'active',
                    )}
                  >
                    {label}
                    {!implemented.has(href) && <span className="planned-dot" title="Planned" />}
                  </Link>
                ))}
              </nav>
            )}
          </div>
        )}
        <main>
          <div className="demo-banner">
            <span className="demo-tag">SANDBOX</span>
            <span>
              Unified public discovery and contact research. Real listings and examples are labeled
              separately. Live outreach is disabled.
            </span>
            <LockKeyhole size={14} />
          </div>
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              <Button size="sm" variant="secondary" onClick={() => void load()}>
                Retry connection
              </Button>
            </div>
          )}
          {!loaded && !error ? (
            <div className="loading-state">
              <LoaderCircle className="spin" />
              Connecting to your workspace…
            </div>
          ) : workspace?.enabledModules.length === 0 && segments[0] === 'workspaces' ? (
            <PlannedWorkspace name={workspace?.name || workspaceId} id={workspaceId} />
          ) : view === 'overview' || view === 'business-overview' ? (
            <Overview
              data={snapshot}
              business={view === 'business-overview'}
              workspaceId={workspaceId}
            />
          ) : view === 'businesses' ? (
            <Businesses data={snapshot} />
          ) : view === 'lead-engine' ? (
            <LeadEngine data={snapshot} refresh={load} notify={notify} workspaceId={workspaceId} />
          ) : view === 'leads' ? (
            <Leads data={snapshot} workspaceId={workspaceId} refresh={load} notify={notify} />
          ) : view === 'enrichment' ? (
            <Enrichment workspaceId={workspaceId} />
          ) : view === 'workflows' || view === 'tasks' ? (
            <Jobs
              data={snapshot}
              refresh={load}
              notify={notify}
              workspaceId={workspaceId}
              tasks={view === 'tasks'}
            />
          ) : view === 'agents' ? (
            <Agents catalog={catalog} data={snapshot} />
          ) : view === 'activity' ? (
            <ActivityPage data={snapshot} />
          ) : view === 'analytics' ? (
            <Analytics data={snapshot} />
          ) : view === 'sources' ? (
            <SourceManager workspaceId={workspaceId} notify={notify} />
          ) : view === 'integrations' ? (
            <Integrations catalog={catalog} />
          ) : view === 'approvals' ? (
            <Approvals workspaceId={workspaceId} />
          ) : view === 'settings' ? (
            <SettingsPage mode={snapshot.runtimeMode} />
          ) : (
            <PlannedModule title={title || view} />
          )}
          <footer className="page-footer">
            <span>
              BusinessOS <b>·</b> A clearer view of your business.
            </span>
            <span>
              <ShieldCheck size={13} /> Workspace-scoped data <b>·</b> v0.5.0
            </span>
          </footer>
        </main>
      </div>
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {notice}
          <button aria-label="Dismiss notification" onClick={() => setNotice('')}>
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function Overview({
  data,
  business,
  workspaceId,
}: {
  data: Snapshot;
  business: boolean;
  workspaceId: string;
}) {
  const businessName =
    data.workspaces.find((w) => w.id === workspaceId)?.name || 'Business workspace';
  const searchHref = '/workspaces/' + workspaceId + '/lead-engine';
  const active = data.jobs.filter((j) => j.state === 'running' || j.state === 'queued').length;
  const complete = data.jobs.filter((j) => j.state === 'completed').length;
  return (
    <>
      <SectionTitle
        eyebrow={business ? businessName.toUpperCase() : 'YOUR COMMAND CENTER'}
        title={business ? 'Let’s grow your pipeline.' : 'Every business. One clear picture.'}
        description={
          business
            ? 'Discover new retailers, track research, and build a stronger sales pipeline.'
            : 'See what’s moving, what’s working, and what needs your attention.'
        }
      >
        <Button asChild variant="secondary">
          <Link href="/activity">
            <Activity size={16} />
            View activity
          </Link>
        </Button>
        <Button asChild>
          <Link href={searchHref}>
            <Plus size={17} />
            New lead search
          </Link>
        </Button>
      </SectionTitle>
      {data.pipelines && <PipelineDashboard workspaceId={workspaceId} />}
      <div className="metrics-grid">
        <Metric
          label={business ? 'Prospective locations' : 'Business workspaces'}
          value={business ? data.leads.length : data.workspaces.length}
          icon={business ? Users : Building2}
          detail={
            business
              ? 'Source-backed locations and labeled fixtures'
              : `${data.workspaces.filter((w) => w.enabledModules.length).length} operational · ${data.workspaces.filter((w) => !w.enabledModules.length).length} planned`
          }
        />
        <Metric
          label="Active workflows"
          value={active}
          icon={Workflow}
          detail={active ? 'Running independently of your browser' : 'Ready when you are'}
          tone="blue"
        />
        <Metric
          label="Research completed"
          value={complete}
          icon={CheckCircle2}
          detail="Persisted discovery workflows"
          tone="purple"
        />
        <Metric
          label="AI & provider spend"
          value="$0.00"
          icon={ChartNoAxesCombined}
          detail="Deterministic mock execution"
          tone="orange"
        />
      </div>
      <div className="section-heading">
        <h2>
          {business ? 'Your lead operations' : 'Your businesses'}
          <span className="count-badge">{business ? businessName : data.workspaces.length}</span>
        </h2>
        <Link href="/businesses">
          Manage workspaces
          <ChevronRight size={14} />
        </Link>
      </div>
      {business ? (
        <div className="dizzle-feature">
          <div className="feature-icon">
            <FileSearch size={30} />
          </div>
          <div>
            <span className="eyebrow">{businessName.toUpperCase()} LEAD ENGINE</span>
            <h2>Your next customer starts with a search.</h2>
            <p>
              Configure your geography and retail categories. Let the workflow handle discovery,
              duplicate detection, and scoring.
            </p>
          </div>
          <Button asChild>
            <Link href={searchHref}>
              <Search size={16} />
              Open Lead Engine
            </Link>
          </Button>
        </div>
      ) : (
        <div className="business-cards">
          {data.workspaces.map((w) => (
            <WorkspaceCard
              key={w.id}
              workspace={w}
              leads={w.id === 'dizzle' ? data.leads.length : 0}
              active={w.id === 'dizzle' ? active : 0}
            />
          ))}
        </div>
      )}
      <div className="dashboard-columns">
        <div className="panel activity-chart">
          <div className="panel-heading">
            <div>
              <h2>Workflow activity</h2>
              <p>A week of progress across your operations.</p>
            </div>
            <span className="period-chip">
              <Clock3 size={13} />
              Last 7 days
            </span>
          </div>
          <ActivityChart data={data} />
          <div className="chart-legend">
            <i />
            Workflow events<span>{data.events.length} recorded events</span>
          </div>
        </div>
        <div className="panel workflow-overview">
          <div className="panel-heading">
            <div>
              <h2>Research pipeline</h2>
              <p>From discovery to a decision.</p>
            </div>
            <Workflow size={19} />
          </div>
          <div className="pipeline-list">
            {[
              ['Discovery', data.jobs.length, 'Find retail businesses', Search],
              ['Contact research', data.leads.length, 'Enrich public business details', Users],
              [
                'Lead scoring',
                data.leads.filter((l) => l.storeFit > 0).length,
                'Evaluate fit & confidence',
                Target,
              ],
              ['Outreach review', 0, 'Approval required · disabled', ShieldCheck],
            ].map(([name, count, desc, Icon], i) => {
              const ItemIcon = Icon as Icon;
              return (
                <div className="pipeline-row" key={String(name)}>
                  <div className={cn('pipeline-icon', 'pipeline-' + i)}>
                    <ItemIcon size={17} />
                  </div>
                  <div>
                    <strong>{String(name)}</strong>
                    <small>{String(desc)}</small>
                  </div>
                  <b>{String(count)}</b>
                </div>
              );
            })}
          </div>
          <div className="pipeline-note">
            <ShieldCheck size={14} />
            Every action stays within its approved scope.
          </div>
        </div>
      </div>
      <div className="dashboard-columns bottom-columns">
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Recent workflows</h2>
              <p>Your latest searches and their progress.</p>
            </div>
            <Link href="/workflows" className="text-link">
              View all
              <ChevronRight size={14} />
            </Link>
          </div>
          {data.jobs.length ? (
            <div className="recent-jobs">
              {data.jobs.slice(0, 4).map((job) => (
                <Link href="/workflows" key={job.id} className="recent-job">
                  <div className="soft-icon">
                    <FileSearch size={19} />
                  </div>
                  <div>
                    <strong>{job.name}</strong>
                    <small>
                      {geographyLabel(job.config)} · {relative(job.createdAt)}
                    </small>
                  </div>
                  <Status value={job.state} />
                </Link>
              ))}
            </div>
          ) : (
            <Empty
              title="A fresh start for your operations"
              description="Your first discovery workflow will appear here."
            >
              <Button asChild variant="secondary" size="sm">
                <Link href={searchHref}>
                  <Plus size={15} />
                  Create a search
                </Link>
              </Button>
            </Empty>
          )}
        </div>
        <div className="panel">
          <div className="panel-heading">
            <div>
              <h2>Agent activity</h2>
              <p>Coordinated work. Visible outcomes.</p>
            </div>
            <Link href="/agents" className="text-link">
              All agents
              <ChevronRight size={14} />
            </Link>
          </div>
          <div className="agent-mini">
            <div className="agent-avatar">
              <Bot size={23} />
            </div>
            <div>
              <strong>Master Orchestrator</strong>
              <small>Workflow coordination & delegation</small>
            </div>
            <Status value="ready" />
          </div>
          <div className="agent-mini">
            <div className="agent-avatar orange">
              <FileSearch size={21} />
            </div>
            <div>
              <strong>Lead Discovery Agent</strong>
              <small>Dizzle Distribution · approved tools only</small>
            </div>
            <Status value={active ? 'running' : 'ready'} />
          </div>
          <div className="agent-footnote">
            <span>0</span> LLM calls required for mock discovery
          </div>
        </div>
      </div>
    </>
  );
}
function WorkspaceCard({
  workspace,
  leads,
  active,
}: {
  workspace: Snapshot['workspaces'][number];
  leads: number;
  active: number;
}) {
  const enabled = workspace.enabledModules.length > 0;
  return (
    <div className={cn('business-card', !enabled && 'future-card')}>
      <div className="business-card-top">
        <BusinessLogo id={workspace.id} />
        <Status value={enabled ? 'operational' : 'planned'} />
      </div>
      <h3>{workspace.name}</h3>
      <p>{workspace.industry}</p>
      <div className="business-card-stats">
        {enabled ? (
          <>
            <span>
              <strong>{leads}</strong> example leads
            </span>
            <span>
              <strong>{active}</strong> active workflows
            </span>
          </>
        ) : (
          <span>Workspace ready. Modules coming next.</span>
        )}
      </div>
      <Link href={'/workspaces/' + workspace.id} className="business-card-link">
        {enabled ? 'Open workspace' : 'View workspace'}
        <ChevronRight size={16} />
      </Link>
    </div>
  );
}
function Businesses({ data }: { data: Snapshot }) {
  return (
    <>
      <SectionTitle
        eyebrow="MULTI-BUSINESS WORKSPACE"
        title="Room for every business."
        description="Shared infrastructure. Separate data, teams, and operations."
      />
      <div className="business-cards">
        {data.workspaces.map((w) => (
          <WorkspaceCard
            key={w.id}
            workspace={w}
            leads={w.id === 'dizzle' ? data.leads.length : 0}
            active={w.id === 'dizzle' ? data.jobs.filter((j) => j.state === 'running').length : 0}
          />
        ))}
      </div>
      <div className="info-panel">
        <Building2 size={22} />
        <div>
          <h3>Built to expand</h3>
          <p>
            New businesses share the same platform. Add a workspace, membership, and enabled module
            configuration in the database. No separate codebase is needed.
          </p>
        </div>
      </div>
    </>
  );
}
function ActivityChart({ data }: { data: Snapshot }) {
  const chart = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - 6 + i);
        return {
          day: d.toLocaleDateString('en-US', { weekday: 'short' }),
          events: data.events.filter(
            (event) => new Date(event.createdAt).toDateString() === d.toDateString(),
          ).length,
        };
      }),
    [data.events],
  );
  return (
    <div className="chart-wrap">
      <ResponsiveContainer width="100%" height={205}>
        <AreaChart data={chart} margin={{ top: 15, right: 12, left: -28, bottom: 0 }}>
          <defs>
            <linearGradient id="activityGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0c8b75" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#0c8b75" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#edf0f3" />
          <XAxis
            dataKey="day"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: '#7c8797' }}
            dy={9}
          />
          <YAxis
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: '#7c8797' }}
          />
          <Tooltip contentStyle={{ border: '1px solid #e6e9ed', borderRadius: 8, fontSize: 14 }} />
          <Area
            type="monotone"
            dataKey="events"
            name="Events"
            stroke="#0c8b75"
            strokeWidth={2.5}
            fill="url(#activityGradient)"
          />
        </AreaChart>
      </ResponsiveContainer>
      {!data.events.length && (
        <div className="chart-empty-label">Your activity will grow from here.</div>
      )}
    </div>
  );
}

function LeadEngine({
  data,
  workspaceId,
  refresh,
  notify,
}: {
  data: Snapshot;
  workspaceId: string;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const [config, setConfig] = useState<SearchConfig>({
      ...DEFAULT_SEARCH,
      sources: ['overture'],
      workflowMode: 'discovery_enrichment',
    }),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [preview, setPreview] = useState(''),
    [jobId, setJobId] = useState(''),
    [saved, setSaved] = useState(false);
  const job =
    data.jobs.find((j) => j.id === jobId) ||
    data.jobs.find((j) => ['running', 'queued', 'paused'].includes(j.state)) ||
    data.jobs[0];
  const update = <K extends keyof SearchConfig>(key: K, value: SearchConfig[K]) => {
    setConfig((c) => ({ ...c, [key]: value }));
    setPreview('');
  };
  async function submit(start: boolean) {
    setBusy(true);
    setError('');
    try {
      const parsed = SearchSchema.safeParse(config);
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => i.message).join(' '));
      if (start) {
        const job = await api<DiscoveryJob>(`/workspaces/${workspaceId}/jobs`, {
          method: 'POST',
          headers: { 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(config),
        });
        setJobId(job.id);
        notify(
          config.workflowMode === 'discovery_enrichment'
            ? 'Unified research workflow created. Enrichment starts automatically after discovery.'
            : 'Discovery job created. Your workflow continues in the background.',
        );
        await refresh();
      } else {
        const result = await api<{ message: string }>(`/workspaces/${workspaceId}/preview`, {
          method: 'POST',
          body: JSON.stringify(config),
        });
        setPreview(result.message);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <SectionTitle
        eyebrow={
          (data.workspaces.find((w) => w.id === workspaceId)?.name || 'Business').toUpperCase() +
          ' / LEAD ENGINE'
        }
        title="Find your next opportunity."
        description="Define your market. Build a focused pipeline, one search at a time."
      >
        <Button
          variant="secondary"
          onClick={() => {
            const value = window.localStorage.getItem('businessos-search');
            if (value) {
              const parsed = SearchSchema.safeParse(JSON.parse(value));
              if (parsed.success) {
                setConfig(parsed.data);
                notify('Saved configuration loaded.');
              }
            } else notify('Save a search configuration first.');
          }}
        >
          <Save size={16} />
          Load saved search
        </Button>
      </SectionTitle>
      <div className="lead-layout">
        <div className="search-panels">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit(true);
            }}
          >
            <section className="panel search-panel">
              <div className="form-section-header">
                <div className="form-icon">
                  <MapPin size={20} />
                </div>
                <div>
                  <h2>Choose your market</h2>
                  <p>Start with a location. Expand nationwide when you’re ready.</p>
                </div>
                <span className="step-pill">Geography</span>
              </div>
              <div className="form-grid">
                <label className="span-2">
                  Search name
                  <input
                    value={config.name}
                    onChange={(e) => update('name', e.target.value)}
                    required
                    maxLength={120}
                  />
                </label>
                <label>
                  Geographic scope
                  <select
                    value={config.scope}
                    onChange={(e) => {
                      const scope = e.target.value as SearchConfig['scope'];
                      setConfig((c) => ({
                        ...c,
                        scope,
                        states:
                          scope === 'nationwide'
                            ? []
                            : scope === 'states'
                              ? c.states
                              : c.states.slice(0, 1).length
                                ? c.states.slice(0, 1)
                                : ['NC'],
                      }));
                    }}
                  >
                    {[
                      ['city', 'City & state'],
                      ['state', 'Single state'],
                      ['states', 'Multiple states'],
                      ['nationwide', 'All 50 states'],
                      ['county', 'County'],
                      ['zip', 'ZIP code'],
                      ['radius', 'Geographic radius'],
                    ].map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {config.scope !== 'nationwide' &&
                  config.scope !== 'zip' &&
                  config.scope !== 'states' && (
                    <label>
                      State
                      <select
                        value={config.states[0] || ''}
                        onChange={(e) => update('states', [e.target.value])}
                      >
                        <option value="">Select a state</option>
                        {STATES.map(([code, name]) => (
                          <option key={code} value={code}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                {config.scope === 'states' && (
                  <fieldset className="multi-state span-2">
                    <legend>
                      Select states <span>({config.states.length} selected)</span>
                    </legend>
                    <div>
                      {STATES.map(([code, name]) => (
                        <label key={code}>
                          <input
                            type="checkbox"
                            checked={config.states.includes(code)}
                            onChange={(e) =>
                              update(
                                'states',
                                e.target.checked
                                  ? [...config.states, code]
                                  : config.states.filter((s) => s !== code),
                              )
                            }
                          />
                          {name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                {['city', 'radius'].includes(config.scope) && (
                  <label>
                    City
                    <input
                      placeholder="e.g. Charlotte"
                      value={config.city}
                      onChange={(e) => update('city', e.target.value)}
                      required
                    />
                  </label>
                )}
                {config.scope === 'county' && (
                  <label>
                    County
                    <input
                      placeholder="e.g. Mecklenburg"
                      value={config.county}
                      onChange={(e) => update('county', e.target.value)}
                      required
                    />
                  </label>
                )}
                {config.scope === 'zip' && (
                  <label>
                    ZIP code
                    <input
                      placeholder="28202"
                      value={config.zip}
                      onChange={(e) => update('zip', e.target.value)}
                      pattern="[0-9]{5}"
                      required
                    />
                  </label>
                )}
                {config.scope === 'radius' && (
                  <label>
                    Radius (miles)
                    <input
                      type="number"
                      min={1}
                      max={250}
                      value={config.radiusMiles}
                      onChange={(e) => update('radiusMiles', Number(e.target.value))}
                    />
                  </label>
                )}
                {config.scope === 'nationwide' && (
                  <div className="inline-note">
                    <Globe2 size={17} />
                    All 50 US states are included in this configuration.
                  </div>
                )}
              </div>
              <div className="form-divider" />
              <h3 className="form-subheading">
                Business categories <span>Select all that apply</span>
              </h3>
              <div className="category-choices">
                {CATEGORIES.map((category) => (
                  <label
                    key={category}
                    className={cn(
                      'category-choice',
                      config.categories.includes(category) && 'checked',
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={config.categories.includes(category)}
                      onChange={(e) =>
                        update(
                          'categories',
                          e.target.checked
                            ? [...config.categories, category]
                            : config.categories.filter((c) => c !== category),
                        )
                      }
                    />
                    {category}
                  </label>
                ))}
              </div>
              <label className="custom-category">
                Additional retail category
                <input
                  placeholder="Add a category and press Enter"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const value = e.currentTarget.value.trim();
                      if (value && !config.categories.includes(value))
                        update('categories', [...config.categories, value]);
                      e.currentTarget.value = '';
                    }
                  }}
                />
              </label>
              {config.categories
                .filter((c) => !CATEGORIES.includes(c as (typeof CATEGORIES)[number]))
                .map((c) => (
                  <button
                    type="button"
                    key={c}
                    className="custom-chip"
                    onClick={() =>
                      update(
                        'categories',
                        config.categories.filter((x) => x !== c),
                      )
                    }
                  >
                    {c}
                    <X size={13} />
                  </button>
                ))}
            </section>
            <section className="panel search-panel">
              <div className="form-section-header">
                <div className="form-icon blue">
                  <Database size={20} />
                </div>
                <div>
                  <h2>Discovery sources</h2>
                  <p>One adapter system. Every source keeps its provenance.</p>
                </div>
              </div>
              <SourceSelector
                workspaceId={workspaceId}
                sources={config.sources}
                onChange={(sources) => update('sources', sources)}
              />
              <div className="form-grid source-search-limits">
                <label>
                  Maximum adapter requests per source
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={config.maxRequests ?? 20}
                    onChange={(event) => update('maxRequests', Number(event.target.value))}
                  />
                </label>
                <label>
                  Maximum result records
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={config.maxRecords ?? 1000}
                    onChange={(event) => update('maxRecords', Number(event.target.value))}
                  />
                </label>
              </div>
            </section>
            <section className="panel search-panel">
              <div className="form-section-header">
                <div className="form-icon purple">
                  <SlidersHorizontal size={20} />
                </div>
                <div>
                  <h2>Research & execution</h2>
                  <p>Set your research preferences for this workflow.</p>
                </div>
              </div>
              <label>
                Workflow mode
                <select
                  aria-label="Workflow mode"
                  value={config.workflowMode}
                  onChange={(e) =>
                    setConfig((c) => ({
                      ...c,
                      workflowMode: e.target.value as SearchConfig['workflowMode'],
                      mode: 'research',
                    }))
                  }
                >
                  <option value="discovery_only">Discovery only</option>
                  <option value="discovery_enrichment">Discovery + Full Enrichment</option>
                  <option value="outreach_preparation" disabled>
                    Discovery + Enrichment + Outreach Preparation (not implemented)
                  </option>
                </select>
              </label>
              {config.sources.includes('mock') && (
                <label>
                  <input
                    type="checkbox"
                    checked={config.enrichment.includeExamples}
                    onChange={(e) =>
                      update('enrichment', {
                        ...config.enrichment,
                        includeExamples: e.target.checked,
                      })
                    }
                  />
                  Research EXAMPLE results only (simulation)
                </label>
              )}
              <ResearchOptions
                workspaceId={workspaceId}
                value={config.enrichment}
                onChange={(value) => update('enrichment', value)}
                disabled={config.workflowMode === 'discovery_only'}
              />
              <p className="inline-note">
                Discovery only saves published listing fields. Full Enrichment automatically starts
                permitted contact research. Saved customer status controls exclusion. Outreach
                preparation remains disabled. Metered research requires separate admin enablement,
                checked quota and bounded approval.
              </p>
            </section>
            {error && (
              <div className="error-banner" role="alert">
                {error}
              </div>
            )}
            {preview && (
              <div className="preview-result" role="status">
                <CheckCircle2 size={20} />
                <div>
                  <strong>Search preview · $0.00</strong>
                  <p>{preview}</p>
                </div>
              </div>
            )}
            <div className="search-actions">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  window.localStorage.setItem('businessos-search', JSON.stringify(config));
                  setSaved(true);
                  notify('Configuration saved in this browser.');
                }}
              >
                <Save size={16} />
                {saved ? 'Saved in browser' : 'Save configuration'}
              </Button>
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void submit(false)}
                >
                  <Search size={16} />
                  Preview Search
                </Button>
                <Button
                  type="submit"
                  disabled={busy || (!!job && ['running', 'queued'].includes(job.state))}
                >
                  {busy ? <LoaderCircle className="spin" size={16} /> : <Play size={16} />}Start
                  Search
                </Button>
              </div>
            </div>
          </form>
        </div>
        <aside className="search-summary">
          <div className="panel summary-card">
            <span className="eyebrow">YOUR SEARCH AT A GLANCE</span>
            <h2>A focused starting point.</h2>
            <div className="summary-market">
              <MapPin size={19} />
              <div>
                <strong>{geographyLabel(config)}</strong>
                <small>{config.categories.length} business categories selected</small>
              </div>
            </div>
            <div className="summary-line">
              <span>Discovery provider</span>
              <strong>
                {config.sources
                  .map(
                    (id) =>
                      ({
                        mock: 'Example directory',
                        osm: 'OpenStreetMap',
                        overture: 'Overture Maps',
                        smokeshops: 'SmokeShops.com',
                      })[id],
                  )
                  .join(', ')}
              </strong>
            </div>
            <div className="summary-line">
              <span>Estimated cost</span>
              <strong className="teal-text">$0.00</strong>
            </div>
            <div className="summary-line">
              <span>Execution mode</span>
              <strong>
                {config.workflowMode === 'discovery_enrichment'
                  ? 'Discovery + Full Enrichment'
                  : 'Discovery only'}
              </strong>
            </div>
            <div className="form-divider" />
            <h3>What happens next</h3>
            <div className="summary-steps">
              {(config.workflowMode === 'discovery_enrichment'
                ? [
                    'Discover businesses',
                    'Normalize and deduplicate',
                    'Queue eligible contact research',
                    'Research configured public sources',
                    'Run available verification checks',
                    'Report contacts and outstanding gaps',
                  ]
                : [
                    'Discover businesses',
                    'Normalize and deduplicate',
                    'Save published source contacts',
                    'Record verification limitations',
                    'Score discovered locations',
                    'Prepare discovery results',
                  ]
              ).map((step, i) => (
                <div key={step}>
                  <span>
                    {i === 0 ? (
                      <Search size={13} />
                    ) : i === 5 ? (
                      <Check size={13} />
                    ) : (
                      <CircleDot size={13} />
                    )}
                  </span>
                  {step.replace('example ', '')}
                </div>
              ))}
            </div>
            <div className="summary-safety">
              <ShieldCheck size={19} />
              <p>Your search is persistent. Close this tab without losing progress.</p>
            </div>
          </div>
          <ResearchWorkflows
            workspaceId={workspaceId}
            jobs={(data.pipelines ?? []).filter((p) => p.discovery_job_id === job?.id)}
            refresh={refresh}
          />
          {job && (
            <JobProgress job={job} workspaceId={workspaceId} refresh={refresh} notify={notify} />
          )}
          <div className="summary-hint">
            <CircleHelp size={18} />
            <p>
              <strong>Bounded geographic discovery.</strong> Real searches use Census boundaries.
              Request limits can yield partial coverage. Missing postal fields stay missing.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
async function jobCommand(
  workspaceId: string,
  job: DiscoveryJob,
  command: string,
  refresh: () => Promise<void>,
  notify: (message: string) => void,
) {
  try {
    await api(`/workspaces/${workspaceId}/jobs/${job.id}/${command}`, {
      method: 'POST',
      body: '{}',
    });
    await refresh();
    notify(
      `Job ${command === 'cancel' ? 'cancelled' : command === 'pause' ? 'paused' : command === 'retry' ? 'queued for retry' : 'resumed'}.`,
    );
  } catch (e) {
    notify((e as Error).message);
  }
}
function JobProgress({
  job,
  workspaceId,
  refresh,
  notify,
}: {
  job: DiscoveryJob;
  workspaceId: string;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
}) {
  return (
    <div className="panel job-progress">
      <div className="panel-heading">
        <h3>Discovery workflow</h3>
        <Status
          value={
            job.state === 'completed' && job.coveragePartial ? 'partially_completed' : job.state
          }
          label={
            job.state === 'completed' && job.coveragePartial
              ? 'Completed — partial coverage'
              : undefined
          }
        />
      </div>
      <strong>{job.name}</strong>
      <p className="muted">
        {geographyLabel(job.config)}
        {job.config.scope === 'city' &&
          ' · City limits only; use Geographic radius for a mile-based search.'}
      </p>
      <div className="progress-label">
        <span>{job.progress}% workflow complete</span>
        <span>{job.recordsFound} locations</span>
      </div>
      <div className="progress-track">
        <div style={{ width: job.progress + '%' }} />
      </div>
      <ol className="job-steps">
        {(job.config.sources.includes('mock')
          ? WORKFLOW_STEPS
          : [
              'Discover businesses',
              'Normalize and deduplicate',
              'Save published source contacts',
              'Record listing verification limits',
              'Score discovered locations',
              'Prepare discovery results',
            ]
        ).map((step, i) => (
          <li
            key={step}
            className={cn(
              i < job.checkpoint && 'complete',
              i === job.checkpoint && job.state === 'running' && 'current',
            )}
          >
            {i < job.checkpoint ? (
              <CheckCircle2 size={15} />
            ) : i === job.checkpoint && job.state === 'running' ? (
              <LoaderCircle className="spin" size={15} />
            ) : (
              <span className="step-circle" />
            )}
            {step}
          </li>
        ))}
      </ol>
      <JobSourceStats job={job} />
      {job.error && <p className="error-text">{job.error}</p>}
      <div className="job-controls">
        {['queued', 'running'].includes(job.state) && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void jobCommand(workspaceId, job, 'pause', refresh, notify)}
          >
            <Pause size={14} />
            Pause
          </Button>
        )}
        {job.state === 'paused' && (
          <Button
            size="sm"
            onClick={() => void jobCommand(workspaceId, job, 'resume', refresh, notify)}
          >
            <Play size={14} />
            Resume
          </Button>
        )}
        {(job.state === 'failed' || (job.state === 'completed' && job.coveragePartial)) && (
          <Button
            size="sm"
            onClick={() => void jobCommand(workspaceId, job, 'retry', refresh, notify)}
          >
            <RotateCcw size={14} />
            Retry
          </Button>
        )}
        {!['completed', 'cancelled'].includes(job.state) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void jobCommand(workspaceId, job, 'cancel', refresh, notify)}
          >
            <Square size={13} />
            Cancel
          </Button>
        )}
        {job.state === 'completed' && (
          <Button asChild size="sm">
            <Link href={`/workspaces/${workspaceId}/leads?jobId=${job.id}`}>
              View results
              <ChevronRight size={14} />
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function Leads({
  data,
  workspaceId,
  refresh,
  notify,
}: {
  data: Snapshot;
  workspaceId: string;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const searchParams = useSearchParams(),
    jobId = searchParams.get('jobId');
  const selectedJob = data.jobs.find((job) => job.id === jobId);
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [source, setSource] = useState('all'),
    [sorting, setSorting] = useState<SortingState>([]),
    [selected, setSelected] = useState<Lead | null>(null),
    [jobLeads, setJobLeads] = useState<Lead[] | null>(null);
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    void api<Lead[]>(`/workspaces/${workspaceId}/results?jobId=${encodeURIComponent(jobId)}`).then(
      (leads) => {
        if (active) setJobLeads(leads);
      },
    );
    return () => {
      active = false;
    };
  }, [jobId, workspaceId, data.leads.length]);
  const records = jobId ? (jobLeads ?? []) : data.leads;
  const filtered = useMemo(
    () =>
      records.filter(
        (l) =>
          (category === 'all' || l.category === category) &&
          (source === 'all' || l.sourcesChecked.includes(source)),
      ),
    [records, category, source],
  );
  const columns = useMemo<ColumnDef<Lead>[]>(
    () => [
      {
        id: 'selection',
        header: ({ table }) => (
          <input
            type="checkbox"
            aria-label="Select all matching leads for enrichment"
            checked={table.getIsAllRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
          />
        ),
        cell: ({ row }) => (
          <input
            type="checkbox"
            aria-label={'Select ' + row.original.name + ' for enrichment'}
            checked={row.getIsSelected()}
            onChange={row.getToggleSelectedHandler()}
          />
        ),
      },
      {
        accessorKey: 'name',
        header: 'Business',
        cell: ({ row }) => (
          <button className="company-cell" onClick={() => setSelected(row.original)}>
            <span className="table-company-icon">
              <Building2 size={17} />
            </span>
            <span>
              <strong>{row.original.name}</strong>
              <small>{row.original.address}</small>
            </span>
          </button>
        ),
      },
      {
        id: 'location',
        accessorFn: (l) => l.city + ', ' + l.state,
        header: 'Location',
        cell: ({ row }) => (
          <span>
            {row.original.city}, {row.original.state}
          </span>
        ),
      },
      {
        accessorKey: 'category',
        header: 'Category',
        cell: ({ getValue, row }) => (
          <div>
            <span className="category-tag">{String(getValue())}</span>
            {!row.original.categoryReviewed &&
              row.original.sourceEvidence?.some((e) => e.categoryMatch?.reviewRequired) && (
                <small className="category-review">Category needs review</small>
              )}
          </div>
        ),
      },
      {
        accessorKey: 'storeFit',
        header: 'Store fit',
        cell: ({ getValue }) => (
          <div className="score-cell">
            <b>{String(getValue())}</b>
            <div>
              <i style={{ width: getValue() + '%' }} />
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'contactConfidence',
        header: 'Contact confidence',
        cell: ({ getValue }) => (
          <span className="confidence-cell">
            {String(getValue())}
            <small>/100 · unverified</small>
          </span>
        ),
      },
      {
        id: 'email',
        accessorFn: (l) => l.email ?? '',
        header: 'Contact',
        cell: ({ row }) => (
          <div className="table-contact">
            <span>{row.original.email || 'Research needed'}</span>
            <small>
              {row.original.email
                ? row.original.isExample
                  ? 'Example store email'
                  : 'Published store email · unverified'
                : 'No email available'}
            </small>
          </div>
        ),
      },
      {
        accessorKey: 'researchStatus',
        header: 'Status',
        cell: ({ row }) => <OriginBadge lead={row.original} />,
      },
      {
        id: 'sources',
        accessorFn: (lead) => lead.sourcesChecked.join(', '),
        header: 'Sources',
        cell: ({ row }) => (
          <span className="category-tag">{row.original.sourcesChecked.join(', ')}</span>
        ),
      },
      {
        id: 'details',
        header: '',
        cell: ({ row }) => (
          <button
            className="icon-button"
            aria-label={'View ' + row.original.name}
            onClick={() => setSelected(row.original)}
          >
            <ChevronRight size={17} />
          </button>
        ),
      },
    ],
    [],
  );
  const table = useReactTable({
    data: filtered,
    columns,
    getRowId: (lead) => lead.id,
    state: { globalFilter: query, sorting },
    onGlobalFilterChange: setQuery,
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 10 } },
  });
  return (
    <>
      <SectionTitle
        eyebrow={
          (data.workspaces.find((w) => w.id === workspaceId)?.name || 'Business').toUpperCase() +
          ' / LEADS & CONTACTS'
        }
        title="A pipeline with context."
        description="Inspect source-backed locations alongside clearly labeled example records."
      >
        <Button asChild variant="secondary">
          <Link href={`/workspaces/${workspaceId}/enrichment${jobId ? '?jobId=' + jobId : ''}`}>
            Research contacts
          </Link>
        </Button>
        <Button asChild variant="secondary">
          <a href={`/api/workspaces/${workspaceId}/export${jobId ? '?jobId=' + jobId : ''}`}>
            <Download size={16} />
            Export Results
          </a>
        </Button>
        <Button asChild>
          <Link href={'/workspaces/' + workspaceId + '/lead-engine'}>
            <Plus size={16} />
            New search
          </Link>
        </Button>
      </SectionTitle>
      {selectedJob?.state === 'completed' &&
        (selectedJob.coveragePartial || !selectedJob.recordsFound) && (
          <JobSourceStats job={selectedJob} />
        )}
      <ResearchWorkflows
        workspaceId={workspaceId}
        jobs={(data.pipelines ?? []).filter((p) => p.kind === 'backfill').slice(0, 3)}
        refresh={refresh}
        showBackfill
        selectedIds={table.getSelectedRowModel().rows.map((r) => r.original.id)}
        searchId={jobId}
      />
      <div className="metrics-grid compact-metrics">
        <Metric
          label="Business locations"
          value={records.length}
          icon={Building2}
          detail={
            jobId ? 'Filtered to selected discovery job' : 'Current workspace · up to 500 shown'
          }
        />
        <Metric
          label="With store email"
          value={records.filter((l) => l.email).length}
          icon={Mail}
          detail="Published or example · deliverability unverified"
          tone="blue"
        />
        <Metric
          label="Verified decision-makers"
          value={0}
          icon={Users}
          detail="Identity and role evidence required"
          tone="purple"
        />
        <Metric
          label="Ready for live outreach"
          value={0}
          icon={ShieldCheck}
          detail="Outreach remains disabled"
          tone="orange"
        />
      </div>
      <div className="panel results-panel">
        <div className="table-toolbar">
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label="Search leads"
              placeholder="Search businesses, cities, contacts…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div>
            <select
              aria-label="Filter lead source"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            >
              <option value="all">All sources</option>
              {[...new Set(records.flatMap((lead) => lead.sourcesChecked))].map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter lead category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">All categories</option>
              {[...new Set(records.map((l) => l.category))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <span className="result-count">{table.getFilteredRowModel().rows.length} results</span>
          </div>
        </div>
        {!records.length ? (
          <Empty
            icon={Users}
            title="Your next opportunity lives here"
            description="Start a discovery search to collect public business listings with source evidence."
          >
            <Button asChild>
              <Link href={'/workspaces/' + workspaceId + '/lead-engine'}>
                <Search size={16} />
                Start a search
              </Link>
            </Button>
          </Empty>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  {table.getHeaderGroups().map((group) => (
                    <tr key={group.id}>
                      {group.headers.map((header) => (
                        <th key={header.id}>
                          <button
                            disabled={!header.column.getCanSort()}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {header.column.getCanSort() && (
                              <ChevronDown
                                size={12}
                                className={header.column.getIsSorted() ? 'sorted' : ''}
                              />
                            )}
                          </button>
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row) => (
                    <tr key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!table.getFilteredRowModel().rows.length && (
                <Empty
                  title="No matches found"
                  description="Try another business name, city, or category."
                />
              )}
            </div>
            <div className="table-pagination">
              <span>
                Page {table.getState().pagination.pageIndex + 1} of{' '}
                {Math.max(1, table.getPageCount())}
              </span>
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!table.getCanPreviousPage()}
                  onClick={() => table.previousPage()}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!table.getCanNextPage()}
                  onClick={() => table.nextPage()}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
      <DuplicateReview workspaceId={workspaceId} notify={notify} onChanged={refresh} />
      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <section
            className="lead-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lead-details-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-top">
              <OriginBadge lead={selected} />
              <button
                className="icon-button"
                aria-label="Close lead details"
                onClick={() => setSelected(null)}
              >
                <X size={21} />
              </button>
            </div>
            <BusinessLogo id="dizzle" />
            <h2 id="lead-details-title">{selected.name}</h2>
            <p>
              {selected.address}, {selected.city}, {selected.state} {selected.zip}
            </p>
            <div className="drawer-scores">
              <div>
                <span>Store fit</span>
                <strong>
                  {selected.storeFit}
                  <small>/100</small>
                </strong>
              </div>
              <div>
                <span>Contact confidence</span>
                <strong>
                  {selected.contactConfidence}
                  <small>/100</small>
                </strong>
              </div>
            </div>
            <h3>Business contact</h3>
            <dl>
              <dt>Store email</dt>
              <dd>
                {selected.email || 'Not available'}{' '}
                <span className="muted">
                  · unverified {selected.isExample ? 'example' : 'published store contact'}
                </span>
              </dd>
              <dt>Decision-maker email</dt>
              <dd>Not researched · no verified identity</dd>
              <dt>Phone</dt>
              <dd>{selected.phone || 'Not available'} · classification unknown</dd>
              <dt>Website</dt>
              <dd>{selected.website || 'Not available'}</dd>
            </dl>
            <h3>Why these scores?</h3>
            <ul className="reason-list">
              {selected.reasons.map((reason) => (
                <li key={reason}>
                  <Check size={15} />
                  {reason}
                </li>
              ))}
            </ul>
            <h3>Source evidence</h3>
            <p className="source-evidence">{selected.sourceUrl}</p>
            {selected.sourceEvidence?.map((evidence) => (
              <div key={evidence.sourceId + evidence.externalId} className="source-evidence-card">
                <strong>
                  {evidence.sourceId} · {evidence.externalId}
                </strong>
                <p>{evidence.sourceUrl}</p>
                {evidence.categoryMatch && (
                  <p
                    className={evidence.categoryMatch.reviewRequired ? 'category-review' : 'muted'}
                  >
                    {evidence.categoryMatch.category}:{' '}
                    {evidence.categoryMatch.reviewRequired
                      ? 'category needs review'
                      : 'source category match'}
                    . Matched{' '}
                    {evidence.categoryMatch.basis === 'business_name'
                      ? 'published business name'
                      : 'source labels'}
                    : {evidence.categoryMatch.matchedValues.join('; ')}.
                    {evidence.categoryMatch.reviewRequired &&
                      ' Product inventory has not been verified.'}
                  </p>
                )}
                <small>
                  {evidence.license}
                  <br />
                  Retrieved {new Date(evidence.observedAt).toLocaleString()}
                </small>
              </div>
            ))}
            <p className="muted">
              Observed {new Date(selected.createdAt).toLocaleString()}
              <br />
              Contributing sources: {selected.sourcesChecked.join(', ')}
              <br />
              Public listing data is not identity or deliverability verification.
            </p>
            <div className="summary-safety">
              <LockKeyhole size={20} />
              <p>Live outreach remains disabled for all leads.</p>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
function Jobs({
  data,
  workspaceId,
  refresh,
  notify,
  tasks,
}: {
  data: Snapshot;
  workspaceId: string;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  tasks: boolean;
}) {
  const [state, setState] = useState('all');
  const jobs = data.jobs.filter(
    (j) =>
      !(data.pipelines ?? []).some((p) => p.discovery_job_id === j.id) &&
      (state === 'all' || j.state === state),
  );
  return (
    <>
      <SectionTitle
        eyebrow="DURABLE WORKFLOW EXECUTION"
        title={tasks ? 'A place for every task.' : 'Progress you can follow.'}
        description={
          tasks
            ? 'Discovery tasks are assigned to the Lead Discovery Agent and tracked to completion.'
            : 'Monitor jobs, inspect checkpoints, and control execution without losing work.'
        }
      >
        <Button asChild>
          <Link href={'/workspaces/' + workspaceId + '/lead-engine'}>
            <Plus size={16} />
            New lead search
          </Link>
        </Button>
      </SectionTitle>
      <ResearchWorkflows workspaceId={workspaceId} jobs={data.pipelines ?? []} refresh={refresh} />
      <div className="tabs">
        {['all', 'running', 'queued', 'paused', 'completed', 'failed', 'cancelled'].map((s) => (
          <button key={s} className={state === s ? 'active' : ''} onClick={() => setState(s)}>
            {s === 'all' ? 'All workflows' : s}
            <span>{data.jobs.filter((j) => s === 'all' || j.state === s).length}</span>
          </button>
        ))}
      </div>
      {!jobs.length ? (
        <div className="panel">
          <Empty
            icon={Workflow}
            title="No workflows in this view"
            description="Launch a lead search to see persistent progress, checkpoints, and audit history."
          >
            <Button asChild variant="secondary">
              <Link href={'/workspaces/' + workspaceId + '/lead-engine'}>Configure a search</Link>
            </Button>
          </Empty>
        </div>
      ) : (
        <div className="jobs-grid">
          {jobs.map((job) => (
            <JobProgress
              key={job.id}
              job={job}
              workspaceId={workspaceId}
              refresh={refresh}
              notify={notify}
            />
          ))}
        </div>
      )}
    </>
  );
}
function Agents({ catalog, data }: { catalog: Catalog; data: Snapshot }) {
  return (
    <>
      <SectionTitle
        eyebrow="REUSABLE AGENT HARNESS"
        title="One team. Shared intelligence."
        description="A single orchestrator, focused business agents, and permission-checked tools."
      />
      <div className="metrics-grid">
        <Metric
          label="Registered agents"
          value={catalog.agents.length}
          icon={Bot}
          detail="Configuration-driven registry"
        />
        <Metric
          label="Registered discovery tools"
          value={3}
          icon={Plug}
          detail="Mock, Overture and OSM discovery tools"
          tone="blue"
        />
        <Metric
          label="Workflow runs"
          value={data.jobs.length}
          icon={Workflow}
          detail="Dizzle workspace"
          tone="purple"
        />
        <Metric
          label="Model usage"
          value="0 tokens"
          icon={ChartNoAxesCombined}
          detail="No reasoning model needed yet"
          tone="orange"
        />
      </div>
      <div className="agent-hierarchy">
        <div className="hierarchy-root">
          <div className="agent-avatar">
            <Bot size={27} />
          </div>
          <div>
            <span className="eyebrow">PLATFORM COORDINATION</span>
            <h2>Master Orchestrator</h2>
            <p>Delegates registered workflows. Uses the same permission boundary as every agent.</p>
          </div>
          <Status value="ready" />
        </div>
        <div className="hierarchy-line" />
        <div className="agent-cards">
          {catalog.agents
            .filter((a) => a.id !== 'master')
            .map((agent) => (
              <div
                key={agent.id}
                className={cn(
                  'panel agent-card',
                  agent.role === 'department' && 'department-agent',
                )}
              >
                <div className="agent-card-top">
                  <div className={cn('agent-avatar', agent.workspaceId === 'dizzle' && 'orange')}>
                    <Bot size={21} />
                  </div>
                  <Status
                    value={
                      agent.id === 'dizzle-discovery' || agent.id === 'dizzle-business'
                        ? 'ready'
                        : 'planned'
                    }
                  />
                </div>
                <span className="eyebrow">
                  {agent.workspaceId} · {agent.role}
                </span>
                <h3>{agent.name}</h3>
                <p>{agent.responsibilities}</p>
                <div className="agent-tool-list">
                  <LockKeyhole size={14} />
                  {agent.tools.join(', ') || 'No tools enabled'}
                </div>
                <small className="muted">Reports to {agent.parentId}</small>
              </div>
            ))}
        </div>
      </div>
      <div className="info-panel">
        <ShieldCheck size={22} />
        <div>
          <h3>Permission is an intersection</h3>
          <p>
            Every action must be permitted by the agent definition, workspace, and workflow. The
            master agent has no direct database, filesystem, credential, or communication access.
          </p>
        </div>
      </div>
    </>
  );
}
function ActivityPage({ data }: { data: Snapshot }) {
  const [query, setQuery] = useState('');
  const events = data.events.filter((e) =>
    (e.action + ' ' + e.entityId + ' ' + JSON.stringify(e.details))
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <>
      <SectionTitle
        eyebrow="AUDIT & OBSERVABILITY"
        title="Every action leaves a trail."
        description="Workspace-scoped events with actors, timestamps, and workflow evidence."
      />
      <div className="panel">
        <div className="table-toolbar">
          <div className="search-input">
            <Search size={17} />
            <input
              aria-label="Search activity"
              placeholder="Filter activity…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="result-count">{events.length} events · latest 100</span>
        </div>
        {events.length ? (
          <div className="timeline">
            {events.map((event) => (
              <div className="timeline-event" key={event.id}>
                <div className="timeline-dot">
                  <Activity size={16} />
                </div>
                <div>
                  <strong>{event.action.replaceAll('.', ' · ').replaceAll('_', ' ')}</strong>
                  <p>
                    {event.actorId}
                    <span> · </span>
                    <code>{event.entityId.slice(0, 12)}</code>
                  </p>
                  {typeof event.details.step === 'string' && (
                    <span className="event-detail">{event.details.step}</span>
                  )}
                  <details>
                    <summary>Inspect evidence</summary>
                    <pre>{JSON.stringify(event.details, null, 2)}</pre>
                  </details>
                </div>
                <time dateTime={event.createdAt} title={new Date(event.createdAt).toLocaleString()}>
                  {relative(event.createdAt)}
                </time>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            icon={Activity}
            title="Your activity starts here"
            description="Job creation, state changes, checkpoints, and exports are recorded automatically."
          />
        )}
      </div>
    </>
  );
}
function Analytics({ data }: { data: Snapshot }) {
  return (
    <>
      <SectionTitle
        eyebrow="OPERATIONAL ANALYTICS"
        title="See the work behind the growth."
        description="Measured workflow activity. Listing data stays separate from verified sales performance."
      />
      <div className="metrics-grid">
        <Metric
          label="Discovery jobs"
          value={data.jobs.length}
          icon={Workflow}
          detail="Current workspace"
        />
        <Metric
          label="Unique example locations"
          value={data.leads.length}
          icon={Building2}
          detail="Distinct physical store records"
          tone="blue"
        />
        <Metric
          label="Duplicates merged"
          value={data.jobs.reduce((n, j) => n + j.duplicates, 0)}
          icon={Layers3}
          detail="Duplicate records within source batches"
          tone="purple"
        />
        <Metric
          label="Completed jobs"
          value={data.jobs.filter((j) => j.state === 'completed').length}
          icon={CheckCircle2}
          detail="Finished all six checkpoints"
          tone="orange"
        />
      </div>
      <div className="panel activity-chart">
        <div className="panel-heading">
          <div>
            <h2>Workflow activity over time</h2>
            <p>Audit events recorded in the current workspace.</p>
          </div>
          <span className="period-chip">Last 7 days</span>
        </div>
        <ActivityChart data={data} />
      </div>
      <div className="info-panel">
        <ChartNoAxesCombined size={22} />
        <div>
          <h3>Revenue metrics arrive with real operations</h3>
          <p>
            No sales, conversion, or SEO performance is fabricated. Those modules will report actual
            business data once their integrations are implemented.
          </p>
        </div>
      </div>
    </>
  );
}
function Integrations({ catalog }: { catalog: Catalog }) {
  return (
    <>
      <SectionTitle
        eyebrow="PROVIDERS & CONNECTIONS"
        title="Connected with intention."
        description="Sources and tools are enabled explicitly. Paid APIs remain off until configured."
      />
      <div className="integration-grid">
        {catalog.sources.map((source) => (
          <div className="panel integration-card" key={source.id}>
            <div className="integration-top">
              <div className="form-icon">
                <Database size={22} />
              </div>
              <Status
                value={
                  source.status === 'simulated'
                    ? 'simulated'
                    : source.status === 'available'
                      ? 'ready'
                      : 'disabled'
                }
              />
            </div>
            <h2>{source.name}</h2>
            <p>{source.description}</p>
            <div className="integration-license">{source.attribution}</div>
          </div>
        ))}
      </div>
      <div className="panel provider-panel">
        <h2>Model providers</h2>
        <p>
          OpenAI and Anthropic share a structured adapter contract. Both transports remain disabled
          in Phase 1. This workflow uses no LLM calls.
        </p>
        <div>
          <span className="provider-chip">
            OpenAI <LockKeyhole size={13} />
          </span>
          <span className="provider-chip">
            Anthropic <LockKeyhole size={13} />
          </span>
          <span className="provider-chip">
            Mock adapter <Check size={13} />
          </span>
        </div>
      </div>
      <div className="info-panel">
        <LockKeyhole size={21} />
        <div>
          <h3>No live communications</h3>
          <p>
            Email, SMS, AI voice, calls, and postcard delivery are disabled. Regulated product
            eligibility and provider-specific authorization must be implemented before any live
            outreach.
          </p>
        </div>
      </div>
    </>
  );
}
function Approvals({ workspaceId }: { workspaceId: string }) {
  const [approvals, setApprovals] = useState<
    { id: string; action: string; status: string; created_at: string }[]
  >([]);
  useEffect(() => {
    void api<typeof approvals>(`/workspaces/${workspaceId}/approvals`).then(setApprovals);
  }, [workspaceId]);
  return (
    <>
      <SectionTitle
        eyebrow="HUMAN OVERSIGHT"
        title="You stay in the loop."
        description="Review checkpoints for actions that require human authorization."
      />
      <div className="panel">
        {approvals.length ? (
          <div className="approval-list">
            {approvals.map((approval) => (
              <div key={approval.id}>
                <div className="form-icon">
                  <ShieldCheck size={21} />
                </div>
                <div>
                  <h3>{approval.action}</h3>
                  <p>Simulation only. Approval execution and live enrollment are not enabled.</p>
                </div>
                <Status value={approval.status} />
              </div>
            ))}
          </div>
        ) : (
          <Empty
            icon={ShieldCheck}
            title="Nothing waiting for review"
            description="Choose “Research & prepare outreach” in a search to create a simulated review request. Live sending stays disabled."
          />
        )}
      </div>
    </>
  );
}
function SettingsPage({ mode }: { mode: string }) {
  return (
    <>
      <SectionTitle
        eyebrow="PLATFORM CONFIGURATION"
        title="A solid foundation."
        description="Environment-based settings, clear boundaries, and a modular path forward."
      />
      <div className="settings-grid">
        <div className="panel settings-card">
          <h2>Runtime</h2>
          <dl>
            <dt>Database</dt>
            <dd>
              {mode === 'portable' ? 'File-backed PGlite (PostgreSQL)' : 'PostgreSQL + PostGIS'}
            </dd>
            <dt>Background execution</dt>
            <dd>
              {mode === 'portable'
                ? 'API process · durable database checkpoints'
                : 'Redis + BullMQ · separate worker'}
            </dd>
            <dt>Discovery</dt>
            <dd>Overture Maps / OpenStreetMap · mock mode retained</dd>
            <dt>AI model providers</dt>
            <dd>Configured interfaces · transports disabled</dd>
            <dt>Live outreach</dt>
            <dd>
              <Status value="disabled" />
            </dd>
          </dl>
        </div>
        <div className="panel settings-card">
          <h2>Local development</h2>
          <p>
            Run from the monorepo root. The API applies migrations and seeds workspaces
            automatically.
          </p>
          <pre>
            npm install{'\n'}Copy-Item .env.example .env{'\n'}npm run dev
          </pre>
          <p className="muted">
            Full infrastructure instructions and the production-readiness boundary are documented in
            README.md and docs/PHASE_STATUS.md.
          </p>
        </div>
        <div className="panel settings-card span-2">
          <h2>What’s next</h2>
          <div className="roadmap-inline">
            <div>
              <span className="label-mini">PHASE 1 · FOUNDATION</span>
              <h3>Foundation & mock discovery</h3>
              <p>Workspaces, durable jobs, harness, provenance, and example results.</p>
            </div>
            <div>
              <span className="label-mini">PHASE 2 · CURRENT</span>
              <h3>Permitted real-world discovery</h3>
              <p>
                Source access review, geographic extraction, crawling safeguards, and attribution.
              </p>
            </div>
            <div>
              <span className="label-mini neutral-label">PHASE 3 · PLANNED</span>
              <h3>Research, then approved outreach</h3>
              <p>
                Evidence-driven enrichment, verified contacts, and product-specific eligibility.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
function PlannedWorkspace({ name, id }: { name: string; id: string }) {
  return (
    <>
      <SectionTitle
        eyebrow="BUSINESS WORKSPACE"
        title={name}
        description="Your workspace is ready for its next chapter."
      />
      <div className="panel planned-workspace">
        <BusinessLogo id={id} />
        <span className="label-mini neutral-label">OPERATIONAL MODULES PLANNED</span>
        <h2>A dedicated home for {name}.</h2>
        <p>
          This business has its own workspace record and data boundary. SEO, content, commerce
          analytics, and other operational modules will be added in later phases.
        </p>
        <Button asChild variant="secondary">
          <Link href="/businesses">View all businesses</Link>
        </Button>
      </div>
    </>
  );
}
function PlannedModule({ title }: { title: string }) {
  return (
    <>
      <SectionTitle
        eyebrow="DIZZLE DISTRIBUTION"
        title={title}
        description="This module is part of the BusinessOS roadmap."
      />
      <div className="panel">
        <Empty
          icon={Layers3}
          title="The foundation is ready. This module is next."
          description="Operational functionality has not been implemented for this module. Start with the Dizzle Lead Engine in Phase 1."
        >
          <Button asChild>
            <Link href="/workspaces/dizzle/lead-engine">Open Lead Engine</Link>
          </Button>
        </Empty>
      </div>
    </>
  );
}
