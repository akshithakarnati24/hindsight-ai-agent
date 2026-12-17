import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpenCheck,
  BrainCircuit,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace } from '../lib/workspace';
import { IS_PREVIEW, repo } from '../lib/repo';
import { MEMORY_BANK_ID, ROLE_LABELS } from '../lib/constants';
import { cn, excerpt, initials } from '../lib/utils';
import { Badge } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Executive Dashboard', icon: LayoutDashboard },
  { to: '/feedback', label: 'Customer Feedback', icon: MessageSquareText },
  { to: '/incidents', label: 'Incident Management', icon: ShieldAlert },
  { to: '/investigate', label: 'AI Investigation', icon: Sparkles },
  { to: '/memory', label: 'Memory Explorer', icon: BrainCircuit },
  { to: '/patterns', label: 'Patterns & Trends', icon: TrendingUp },
  { to: '/resolutions', label: 'Resolutions', icon: BookOpenCheck },
  { to: '/reports', label: 'AI Insights & Reports', icon: FileText },
  { to: '/settings', label: 'Settings & Health', icon: Settings },
];

function SidebarContent({
  collapsed,
  onNavigate,
  onCloseMobile,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
  onCloseMobile?: () => void;
}) {
  const { profile, signOut } = useAuth();
  const { data } = useWorkspace();
  const failed = data.memoryRefs.filter((r) => r.sync_status === 'failed').length;

  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex items-center gap-2.5 px-4 py-4', collapsed && 'justify-center px-2')}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-white shadow-sm">
          <BrainCircuit className="h-5 w-5" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-sm font-extrabold tracking-tight text-ink">CONNECT AI</p>
            <p className="truncate text-[10px] font-medium uppercase tracking-wider text-ink-muted">Organizational Memory</p>
          </div>
        )}
        {onCloseMobile && (
          <button type="button" onClick={onCloseMobile} className="ml-auto rounded-lg p-1.5 text-ink-muted hover:bg-slate-100" aria-label="Close navigation">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2" aria-label="Main navigation">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                collapsed && 'justify-center px-2',
                isActive ? 'bg-primary-50 text-primary' : 'text-ink-secondary hover:bg-slate-100 hover:text-ink',
              )
            }
          >
            <item.icon className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </NavLink>
        ))}
      </nav>

      <div className={cn('border-t border-line p-3', collapsed && 'px-2')}>
        <div
          className={cn(
            'rounded-xl border border-line bg-page p-2.5',
            collapsed ? 'flex justify-center' : 'space-y-1',
          )}
          title={`Active Hindsight memory bank: ${MEMORY_BANK_ID}`}
        >
          <div className={cn('flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-ink-muted', collapsed && 'sr-only')}>
            <Database className="h-3.5 w-3.5" /> Active memory bank
          </div>
          <div className={cn('flex items-center gap-1.5', collapsed && 'justify-center')}>
            <span className="h-2 w-2 shrink-0 rounded-full bg-violet" />
            {!collapsed && <span className="truncate font-mono text-xs font-medium text-ink">{MEMORY_BANK_ID}</span>}
          </div>
          {!collapsed && (
            <p className="text-[10px] leading-relaxed text-ink-muted">
              {failed > 0 ? `${failed} failed sync${failed === 1 ? '' : 's'} — review in Memory Explorer.` : 'Hindsight Cloud long-term memory.'}
            </p>
          )}
        </div>
        {profile && !collapsed && (
          <p className="mt-2 px-1 text-[10px] text-ink-muted">
            Signed in as <span className="font-semibold text-ink-secondary">{ROLE_LABELS[profile.role]}</span>
          </p>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          className={cn('mt-2 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-red-50 hover:text-critical', collapsed && 'justify-center')}
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
          {!collapsed && 'Sign out'}
        </button>
      </div>
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const { data, refresh, loading, error: workspaceError, tableErrors, partial } = useWorkspace();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
        setUserOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 1) return { incidents: [], feedback: [], resolutions: [] };
    return {
      incidents: data.incidents
        .filter((i) => `${i.incident_code} ${i.title} ${i.category} ${i.description}`.toLowerCase().includes(q))
        .slice(0, 4),
      feedback: data.feedback
        .filter((f) => `${f.customer_ref} ${f.description} ${f.category}`.toLowerCase().includes(q))
        .slice(0, 4),
      resolutions: data.resolutions
        .filter((r) => `${r.title} ${r.root_cause_summary} ${r.corrective_action}`.toLowerCase().includes(q))
        .slice(0, 3),
    };
  }, [query, data]);
  const hasResults = results.incidents.length + results.feedback.length + results.resolutions.length > 0;

  const notifications = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; to: string; tone: 'red' | 'amber' | 'blue' }> = [];
    const failedRefs = data.memoryRefs.filter((r) => r.sync_status === 'failed');
    if (failedRefs.length) {
      items.push({
        id: 'sync-failed',
        title: `${failedRefs.length} memory sync${failedRefs.length === 1 ? '' : 's'} failed`,
        detail: 'Hindsight did not confirm these records. Open the sync queue to retry.',
        to: '/memory',
        tone: 'red',
      });
    }
    // Recurring issue alerts: categories with 2+ incidents that are not closed, or 2+ recent feedback items.
    const activeStatuses = new Set(['open', 'investigating', 'pending_approval']);
    const counts = new Map<string, string[]>();
    for (const i of data.incidents) {
      if (!activeStatuses.has(i.status)) continue;
      const label = `${i.category} · ${data.products.find((p) => p.id === i.product_id)?.model_name ?? 'Unknown product'}`;
      counts.set(label, [...(counts.get(label) ?? []), i.incident_code]);
    }
    for (const [label, codes] of counts) {
      if (codes.length >= 2) {
        items.push({ id: `rec-${label}`, title: `Recurring: ${label}`, detail: `Active incidents: ${codes.join(', ')}`, to: '/patterns', tone: 'amber' });
      }
    }
    if (IS_PREVIEW) items.push({ id: 'preview', title: 'Preview data mode', detail: 'SQLite preview is active. Supabase PostgreSQL is the production target.', to: '/settings', tone: 'blue' });
    return items;
  }, [data]);

  const openSearchResult = (to: string) => {
    setQuery('');
    setSearchOpen(false);
    navigate(to);
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  };

  return (
    <div className="flex min-h-screen bg-page">
      {/* Desktop sidebar */}
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 border-r border-line bg-white transition-all duration-200 no-print lg:flex lg:flex-col', collapsed ? 'w-[76px]' : 'w-64')}>
        <SidebarContent collapsed={collapsed} />
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="absolute -right-3 top-20 hidden h-6 w-6 items-center justify-center rounded-full border border-line bg-white text-ink-muted shadow-card hover:text-ink lg:flex"
          style={{ position: 'absolute' }}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
        </button>
      </aside>

      {/* Mobile / tablet drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print" onMouseDown={() => setMobileOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" />
          <div className="animate-fade-in absolute left-0 top-0 h-full w-72 bg-white shadow-pop" onMouseDown={(e) => e.stopPropagation()}>
            <SidebarContent collapsed={false} onNavigate={() => setMobileOpen(false)} onCloseMobile={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur no-print">
          <div className="flex h-16 items-center gap-3 px-3 sm:px-5">
            <button type="button" onClick={() => setMobileOpen(true)} className="rounded-lg p-2 text-ink-secondary hover:bg-slate-100 lg:hidden" aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </button>

            {/* Global search */}
            <div className="relative min-w-0 flex-1 max-w-xl" ref={searchRef}>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search incidents, feedback, resolutions…"
                className="input pl-9 pr-3"
                aria-label="Global search"
              />
              {searchOpen && query.trim().length > 0 && (
                <>
                  <div className="fixed inset-0 z-30" onMouseDown={() => setSearchOpen(false)} />
                  <div className="animate-fade-in absolute left-0 right-0 top-12 z-40 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-white p-2 shadow-pop">
                    {!hasResults && <p className="px-3 py-4 text-sm text-ink-secondary">No records match “{query}”.</p>}
                    {results.incidents.length > 0 && (
                      <div className="mb-1">
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Incidents</p>
                        {results.incidents.map((i) => (
                          <button key={i.id} type="button" onClick={() => openSearchResult(`/incidents?open=${i.id}`)} className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50">
                            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-ink">{i.incident_code} — {i.title}</span>
                              <span className="block truncate text-xs text-ink-muted">{i.category}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {results.feedback.length > 0 && (
                      <div className="mb-1">
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Feedback</p>
                        {results.feedback.map((f) => (
                          <button key={f.id} type="button" onClick={() => openSearchResult(`/feedback?open=${f.id}`)} className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50">
                            <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-ink">{f.customer_ref} — {excerpt(f.description, 70)}</span>
                              <span className="block truncate text-xs text-ink-muted">{f.category}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {results.resolutions.length > 0 && (
                      <div>
                        <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">Resolutions</p>
                        {results.resolutions.map((r) => (
                          <button key={r.id} type="button" onClick={() => openSearchResult(`/resolutions?open=${r.id}`)} className="flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50">
                            <BookOpenCheck className="mt-0.5 h-4 w-4 shrink-0 text-resolved" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-ink">{r.title}</span>
                              <span className="block truncate text-xs text-ink-muted">{excerpt(r.root_cause_summary, 70)}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <div className="hidden items-center gap-2 rounded-full border border-line bg-page px-3 py-1.5 xl:flex" title="Active Hindsight memory bank">
                <Database className="h-3.5 w-3.5 text-violet" />
                <span className="text-xs font-medium text-ink-secondary">Bank</span>
                <span className="font-mono text-xs font-semibold text-ink">{MEMORY_BANK_ID}</span>
              </div>

              <button type="button" onClick={() => void onRefresh()} className="rounded-lg p-2 text-ink-secondary hover:bg-slate-100" title="Refresh data" aria-label="Refresh data">
                <RefreshCw className={cn('h-4 w-4', (refreshing || loading) && 'animate-spin')} />
              </button>

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative rounded-lg p-2 text-ink-secondary hover:bg-slate-100"
                  aria-label={`Notifications (${notifications.length})`}
                >
                  <Bell className="h-4 w-4" />
                  {notifications.length > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-critical px-1 text-[10px] font-bold text-white">
                      {notifications.length > 9 ? '9+' : notifications.length}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onMouseDown={() => setNotifOpen(false)} />
                    <div className="animate-fade-in absolute right-0 top-11 z-40 w-80 rounded-xl border border-line bg-white p-2 shadow-pop">
                      <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">Notifications</p>
                      {notifications.length === 0 && <p className="px-2 py-3 text-sm text-ink-secondary">No alerts. Memory sync is healthy.</p>}
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(n.to);
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2.5 text-left hover:bg-slate-50"
                        >
                          <TriangleAlert className={cn('mt-0.5 h-4 w-4 shrink-0', n.tone === 'red' ? 'text-critical' : n.tone === 'amber' ? 'text-high' : 'text-primary')} />
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-ink">{n.title}</span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-ink-secondary">{n.detail}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* User menu */}
              {profile && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setUserOpen((v) => !v)}
                    className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-slate-100"
                    aria-label="User menu"
                  >
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{initials(profile.full_name)}</span>
                    <span className="hidden text-left sm:block">
                      <span className="block max-w-[9rem] truncate text-xs font-semibold text-ink">{profile.full_name}</span>
                      <span className="block text-[10px] text-ink-muted">{ROLE_LABELS[profile.role]}</span>
                    </span>
                  </button>
                  {userOpen && (
                    <>
                      <div className="fixed inset-0 z-30" onMouseDown={() => setUserOpen(false)} />
                      <div className="animate-fade-in absolute right-0 top-12 z-40 w-64 rounded-xl border border-line bg-white p-2 shadow-pop">
                        <div className="border-b border-line px-2 pb-2.5">
                          <p className="truncate text-sm font-semibold text-ink">{profile.full_name}</p>
                          <p className="truncate text-xs text-ink-secondary">{profile.email}</p>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15">{ROLE_LABELS[profile.role]}</Badge>
                            {profile.department && <span className="truncate text-[11px] text-ink-muted">{profile.department}</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setUserOpen(false);
                            void repo.auth.signOut().then(() => window.location.reload());
                          }}
                          className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-ink-secondary hover:bg-red-50 hover:text-critical"
                        >
                          <LogOut className="h-4 w-4" /> Sign out
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Clear labelling of the data backend */}
        <div className={cn('border-b px-4 py-2 text-xs sm:px-6 no-print', IS_PREVIEW ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}>
          {IS_PREVIEW ? (
            <span>
              <strong>Preview data mode:</strong> records are stored in a local SQLite database for this demo. It is <strong>not Supabase</strong>. Production uses Supabase PostgreSQL, Auth and Row Level Security. Hindsight and Gemini run only when server secrets are configured.
            </span>
          ) : (
            <span>
              <strong>Supabase mode:</strong> data is stored in Supabase PostgreSQL with Auth and Row Level Security. Hindsight and Gemini run in Supabase Edge Functions.
            </span>
          )}
        </div>

        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1500px] p-4 sm:p-6 lg:p-8 print-area">
            {workspaceError && (
              <div
                role="alert"
                className="mb-5 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between no-print"
              >
                <div className="min-w-0">
                  <p className="font-semibold">
                    {partial ? 'Some organization data could not be loaded' : 'Organization data could not be loaded'}
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-red-700">{workspaceError}</p>
                  {tableErrors.some((e) => e.table === 'organizations' || e.table === 'profiles') && (
                    <p className="mt-1 text-xs text-red-700">
                      Your profile or organization could not be read. This usually means the database migrations
                      (including organization membership) have not been applied yet, or Row Level Security blocked the request.
                    </p>
                  )}
                </div>
                <button type="button" onClick={() => void refresh()} disabled={loading} className="btn-secondary shrink-0">
                  <RefreshCw className="h-4 w-4" /> {loading ? 'Retrying…' : 'Retry'}
                </button>
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
