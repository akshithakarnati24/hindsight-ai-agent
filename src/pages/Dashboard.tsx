import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BookOpenCheck,
  BrainCircuit,
  Cloud,
  MessageSquareText,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  Activity,
  Database,
  Siren,
} from 'lucide-react';
import { useWorkspace } from '../lib/workspace';
import {
  CATEGORIES,
  CATEGORY_COLORS,
  DECISION_CLASSES,
  DECISION_LABELS,
  EFFECTIVENESS_LABELS,
  HINDSIGHT_MODE_LABELS,
  SEVERITY_CLASSES,
  SEVERITY_LABELS,
} from '../lib/constants';
import { formatDate, formatRelative, lastNMonths, monthKey, monthLabel, percentage } from '../lib/utils';
import { Badge, Card, EmptyState, PageHeader, StatCard } from '../components/ui';
import type { ActivityLog } from '../lib/types';

const tooltipStyle = {
  borderRadius: 12,
  border: '1px solid #E2E8F0',
  boxShadow: '0 10px 30px -8px rgba(15,23,42,0.18)',
  fontSize: 12,
  padding: '8px 12px',
};

function activityPresentation(log: ActivityLog): { label: string; tone: string; dot: string } {
  switch (log.action) {
    case 'feedback.created':
      return { label: 'Feedback received', tone: 'text-violet', dot: 'bg-violet' };
    case 'incident.created':
      return { label: 'Incident created', tone: 'text-critical', dot: 'bg-critical' };
    case 'incident.updated':
      return { label: 'Incident updated', tone: 'text-primary', dot: 'bg-primary' };
    case 'resolution.verified':
    case 'resolution.created':
      return { label: log.action === 'resolution.verified' ? 'Resolution verified' : 'Resolution saved', tone: 'text-resolved', dot: 'bg-resolved' };
    case 'investigation.created':
      return { label: 'AI investigation run', tone: 'text-violet', dot: 'bg-violet' };
    case 'investigation.decided':
      return { label: 'Human decision recorded', tone: 'text-primary', dot: 'bg-primary' };
    case 'memory.synced':
      return { label: 'Retained in Hindsight', tone: 'text-resolved', dot: 'bg-resolved' };
    case 'memory.sync_failed':
      return { label: 'Hindsight sync failed', tone: 'text-critical', dot: 'bg-critical' };
    case 'user.created':
      return { label: 'User created', tone: 'text-ink-secondary', dot: 'bg-ink-muted' };
    default:
      return { label: log.action.replace(/[._]/g, ' '), tone: 'text-ink-secondary', dot: 'bg-ink-muted' };
  }
}

export default function DashboardPage() {
  const { data, loading } = useWorkspace();
  const navigate = useNavigate();

  const derived = useMemo(() => {
    const { incidents, feedback, resolutions, memoryRefs, products, activityLogs, investigations } = data;
    const openIncidents = incidents.filter((i) => ['open', 'investigating', 'pending_approval'].includes(i.status));
    const critical = incidents.filter((i) => i.severity === 'critical');
    const criticalOpen = critical.filter((i) => !['resolved', 'closed'].includes(i.status));
    const verifiedRes = resolutions.filter((r) => r.effectiveness_status === 'verified');
    const synced = memoryRefs.filter((r) => r.sync_status === 'synced').length;
    const failed = memoryRefs.filter((r) => r.sync_status === 'failed').length;
    const pending = memoryRefs.filter((r) => r.sync_status === 'pending').length;

    const months = lastNMonths(6);
    const trend = months.map((key) => ({
      month: monthLabel(key),
      Incidents: incidents.filter((i) => monthKey(i.created_at) === key).length,
      Feedback: feedback.filter((f) => monthKey(f.created_at) === key).length,
    }));

    const productData = products.map((p) => ({
      name: p.model_name,
      Incidents: incidents.filter((i) => i.product_id === p.id).length,
      Feedback: feedback.filter((f) => f.product_id === p.id).length,
    }));

    const categoryData = CATEGORIES.map((cat) => ({
      name: cat,
      value: incidents.filter((i) => i.category === cat).length + feedback.filter((f) => f.category === cat).length,
      color: CATEGORY_COLORS[cat],
    })).filter((c) => c.value > 0);

    const effectiveness = (['verified', 'unverified', 'deprecated'] as const).map((status) => ({
      name: EFFECTIVENESS_LABELS[status],
      count: resolutions.filter((r) => r.effectiveness_status === status).length,
      fill: status === 'verified' ? '#059669' : status === 'unverified' ? '#D97706' : '#94A3B8',
    }));

    // Most affected products by combined incident + feedback volume, weighted equally.
    const affected = products
      .map((p) => {
        const inc = incidents.filter((i) => i.product_id === p.id).length;
        const fb = feedback.filter((f) => f.product_id === p.id).length;
        return { product: p, incidents: inc, feedback: fb, total: inc + fb };
      })
      .filter((p) => p.total > 0)
      .sort((a, b) => b.total - a.total);

    // Recurring issue signals: at least 2 records for the same product + category combination.
    const map = new Map<string, { product: string; category: string; incidents: number; feedback: number; codes: string[] }>();
    for (const i of incidents) {
      const product = products.find((p) => p.id === i.product_id)?.model_name ?? 'Unknown product';
      const key = `${product}::${i.category}`;
      const entry = map.get(key) ?? { product, category: i.category, incidents: 0, feedback: 0, codes: [] };
      entry.incidents += 1;
      entry.codes.push(i.incident_code);
      map.set(key, entry);
    }
    for (const f of feedback) {
      const product = products.find((p) => p.id === f.product_id)?.model_name ?? 'Unknown product';
      const key = `${product}::${f.category}`;
      const entry = map.get(key) ?? { product, category: f.category, incidents: 0, feedback: 0, codes: [] };
      entry.feedback += 1;
      map.set(key, entry);
    }
    const recurring = Array.from(map.values())
      .filter((e) => e.incidents + e.feedback >= 2)
      .sort((a, b) => b.incidents + b.feedback - (a.incidents + a.feedback));

    const latestInvestigations = [...investigations]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
    const latestActivity = [...activityLogs]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 8);
    const hasSample = incidents.some((i) => i.is_demo) || feedback.some((f) => f.is_demo) || resolutions.some((r) => r.is_demo);

    return {
      openIncidents, critical, criticalOpen, verifiedRes, synced, failed, pending, trend, productData, categoryData,
      effectiveness, affected, recurring, latestInvestigations, latestActivity, hasSample, hasData: incidents.length + feedback.length + resolutions.length > 0,
    };
  }, [data]);

  if (loading) {
    return <div className="card p-8 text-sm text-ink-secondary">Loading dashboard…</div>;
  }

  const { incidents, feedback, resolutions, memoryRefs, profiles, products } = data;
  const totalCategory = derived.categoryData.reduce((sum, c) => sum + c.value, 0);

  return (
    <div>
      <PageHeader
        icon={BrainCircuit}
        title="Executive Dashboard"
        description="Live view of customer feedback, incidents, verified resolutions and organizational memory. Every figure is calculated from stored records."
        actions={
          <>
            <Link to="/feedback" className="btn-secondary">
              <MessageSquareText className="h-4 w-4" /> New feedback
            </Link>
            <Link to="/investigate" className="btn-primary">
              <Sparkles className="h-4 w-4" /> Run AI Investigation
            </Link>
          </>
        }
      />

      {derived.hasSample && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
          <Badge className="bg-violet-bg text-violet ring-1 ring-inset ring-violet/15">Sample Data</Badge>
          Records marked with this label are demonstration data for the smartphone manufacturing scenario.
        </div>
      )}

      {!derived.hasData && (
        <div className="mb-6">
          <EmptyState
            icon={Database}
            title="No operational records yet"
            description="Create customer feedback or an incident to start building organizational memory."
            action={
              <Link to="/feedback" className="btn-primary">
                Add the first feedback <ArrowRight className="h-4 w-4" />
              </Link>
            }
          />
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <StatCard label="Total feedback" value={feedback.length} hint={`${feedback.filter((f) => f.status === 'new').length} new, not yet reviewed`} icon={MessageSquareText} tone="violet" />
        <StatCard label="Total incidents" value={incidents.length} hint={`${incidents.filter((i) => i.status === 'resolved' || i.status === 'closed').length} resolved or closed`} icon={ShieldAlert} tone="blue" />
        <StatCard label="Open incidents" value={derived.openIncidents.length} hint={`${incidents.filter((i) => i.status === 'pending_approval').length} awaiting approval`} icon={Siren} tone="amber" />
        <StatCard label="Critical incidents" value={derived.critical.length} hint={`${derived.criticalOpen.length} still open`} icon={TriangleAlert} tone="red" />
        <StatCard label="Verified resolutions" value={derived.verifiedRes.length} hint={`${resolutions.length} resolutions in total`} icon={BookOpenCheck} tone="green" />
        <StatCard
          label="Synced Hindsight memories"
          value={`${derived.synced}/${memoryRefs.length}`}
          hint={memoryRefs.length === 0 ? 'No memory records queued' : derived.failed > 0 ? `${derived.failed} failed · ${derived.pending} pending` : `${derived.pending} pending · bank connect-ai-memory`}
          icon={Cloud}
          tone="green"
        />
      </div>

      {/* Charts row 1 */}
      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-ink">Incident trend over time</h2>
              <p className="text-xs text-ink-secondary">Records created per month (last 6 months)</p>
            </div>
            <TrendingUp className="h-4 w-4 text-ink-muted" />
          </div>
          <div className="h-[260px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={derived.trend} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <defs>
                  <linearGradient id="gIncidents" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563EB" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gFeedback" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#7C3AED" stopOpacity={0.2} />
                    <stop offset="100%" stopColor="#7C3AED" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Area type="monotone" dataKey="Incidents" stroke="#2563EB" strokeWidth={2} fill="url(#gIncidents)" />
                <Area type="monotone" dataKey="Feedback" stroke="#7C3AED" strokeWidth={2} fill="url(#gFeedback)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex items-center gap-5 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" /> Incidents</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet" /> Feedback</span>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-ink">Issue category breakdown</h2>
          <p className="text-xs text-ink-secondary">Incidents + feedback by category</p>
          {derived.categoryData.length === 0 ? (
            <p className="mt-8 text-sm text-ink-muted">No categorized records yet.</p>
          ) : (
            <>
              <div className="h-[190px] w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={derived.categoryData} dataKey="value" nameKey="name" innerRadius={48} outerRadius={76} paddingAngle={2} strokeWidth={0}>
                      {derived.categoryData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(value: number, name: string) => [`${value} records (${percentage(value, totalCategory)}%)`, name]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-2 space-y-1.5">
                {derived.categoryData.map((c) => (
                  <li key={c.name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 text-ink-secondary">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                      <span className="truncate">{c.name}</span>
                    </span>
                    <span className="shrink-0 font-semibold tabular-nums text-ink">{c.value}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      {/* Charts row 2 */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-ink">Product-wise issue distribution</h2>
          <p className="text-xs text-ink-secondary">Incidents and feedback per product</p>
          <div className="mt-2 h-[240px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={derived.productData} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} interval={0} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(37,99,235,0.05)' }} />
                <Bar dataKey="Incidents" fill="#2563EB" radius={[5, 5, 0, 0]} maxBarSize={26} />
                <Bar dataKey="Feedback" fill="#7C3AED" radius={[5, 5, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex items-center gap-5 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" /> Incidents</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet" /> Feedback</span>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-ink">Resolution effectiveness</h2>
          <p className="text-xs text-ink-secondary">Verified vs unverified resolutions</p>
          <div className="mt-2 h-[190px] w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={derived.effectiveness} layout="vertical" margin={{ top: 4, right: 16, left: 12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(37,99,235,0.05)' }} />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={22}>
                  {derived.effectiveness.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 text-xs text-ink-secondary">Only verified resolutions are safe to reuse as known fixes.</p>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-ink">Most affected products</h2>
          <p className="text-xs text-ink-secondary">Combined incident + feedback records</p>
          {derived.affected.length === 0 ? (
            <p className="mt-6 text-sm text-ink-muted">No product issues recorded yet.</p>
          ) : (
            <ul className="mt-4 space-y-3.5">
              {derived.affected.slice(0, 5).map((row) => (
                <li key={row.product.id}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-ink">{row.product.model_name}</span>
                    <span className="text-ink-secondary">{row.incidents} incidents · {row.feedback} feedback</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${percentage(row.total, derived.affected[0].total)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Bottom row */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">Recurring issue alerts</h2>
              <p className="text-xs text-ink-secondary">Same product and category seen 2+ times</p>
            </div>
            <TriangleAlert className="h-4 w-4 text-high" />
          </div>
          {derived.recurring.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-sm text-ink-secondary">No recurring signals yet. CONNECT AI needs at least two records for the same product and category.</p>
          ) : (
            <ul className="space-y-2.5">
              {derived.recurring.slice(0, 4).map((r) => (
                <li key={`${r.product}-${r.category}`} className="flex items-start justify-between gap-3 rounded-xl border border-amber-200/70 bg-amber-50/60 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{r.category}</p>
                    <p className="text-xs text-ink-secondary">{r.product} · {r.incidents} incident{r.incidents === 1 ? '' : 's'} · {r.feedback} feedback{r.feedback === 1 ? '' : 's'}</p>
                    {r.codes.length > 0 && <p className="mt-0.5 text-[11px] text-ink-muted">Incidents: {r.codes.join(', ')}</p>}
                  </div>
                  <Link to="/patterns" className="shrink-0 text-xs font-semibold text-primary hover:underline">
                    View
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">Latest investigations</h2>
              <p className="text-xs text-ink-secondary">AI analyses awaiting or completed by humans</p>
            </div>
            <Sparkles className="h-4 w-4 text-violet" />
          </div>
          {derived.latestInvestigations.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No investigations yet"
              description="Open an incident and run an AI investigation to search Hindsight memory."
              action={<Link to="/investigate" className="btn-primary btn-sm px-3 py-1.5 text-xs">Open AI Investigation</Link>}
            />
          ) : (
            <ul className="space-y-2">
              {derived.latestInvestigations.map((inv) => {
                const incident = incidents.find((i) => i.id === inv.incident_id);
                return (
                  <li key={inv.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/investigate?incident=${inv.incident_id}&investigation=${inv.id}`)}
                      className="flex w-full items-start justify-between gap-3 rounded-xl border border-line p-3 text-left hover:border-primary/40 hover:bg-primary-50/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">{incident ? `${incident.incident_code} — ${incident.title}` : 'Unknown incident'}</p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">{HINDSIGHT_MODE_LABELS[inv.hindsight_mode]} · {formatDate(inv.created_at, true)}</p>
                      </div>
                      <Badge className={`${DECISION_CLASSES[inv.decision]} shrink-0`}>{DECISION_LABELS[inv.decision]}</Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-ink">Recent activity</h2>
              <p className="text-xs text-ink-secondary">Latest organization actions</p>
            </div>
            <Activity className="h-4 w-4 text-ink-muted" />
          </div>
          {derived.latestActivity.length === 0 ? (
            <p className="rounded-xl bg-slate-50 p-4 text-sm text-ink-secondary">No activity has been logged yet.</p>
          ) : (
            <ol className="relative space-y-3 border-l border-line pl-4">
              {derived.latestActivity.map((log) => {
                const meta = activityPresentation(log);
                const actor = profiles.find((p) => p.id === log.actor_id)?.full_name ?? 'System';
                const details = (log.details_json ?? {}) as Record<string, unknown>;
                const title = typeof details.title === 'string' ? details.title : typeof details.code === 'string' ? details.code : null;
                return (
                  <li key={log.id} className="relative">
                    <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${meta.dot}`} />
                    <p className="text-xs font-medium text-ink">
                      <span className={meta.tone}>{meta.label}</span>
                      {title ? ` — ${title}` : ''}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-muted">{actor} · {formatRelative(log.created_at)}</p>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>

      <p className="mt-6 text-[11px] text-ink-muted">
        Organisation: {data.organization?.name ?? '—'} · {products.length} products · {profiles.length} users · {memoryRefs.length} memory references · Last refreshed {formatDate(new Date().toISOString(), true)}
      </p>
    </div>
  );
}
