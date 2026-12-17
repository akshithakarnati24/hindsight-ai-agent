import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BookOpenCheck, FilterX, Layers, Repeat, TrendingUp, TriangleAlert } from 'lucide-react';
import { useWorkspace } from '../lib/workspace';
import {
  CATEGORIES,
  CATEGORY_COLORS,
  EFFECTIVENESS_CLASSES,
  EFFECTIVENESS_LABELS,
  INCIDENT_STATUS_CLASSES,
  INCIDENT_STATUS_LABELS,
  SEVERITIES,
  SEVERITY_CLASSES,
  SEVERITY_LABELS,
} from '../lib/constants';
import { formatDate } from '../lib/utils';
import { Alert, Badge, Card, EmptyState, PageHeader } from '../components/ui';

const tooltipStyle = {
  borderRadius: 12,
  border: '1px solid #E2E8F0',
  boxShadow: '0 10px 30px -8px rgba(15,23,42,0.18)',
  fontSize: 12,
  padding: '8px 12px',
};

export default function PatternsPage() {
  const { data, loading } = useWorkspace();
  const navigate = useNavigate();
  const [productFilter, setProductFilter] = useState('all');

  const derived = useMemo(() => {
    const incidents = productFilter === 'all' ? data.incidents : data.incidents.filter((i) => i.product_id === productFilter);
    const feedback = productFilter === 'all' ? data.feedback : data.feedback.filter((f) => f.product_id === productFilter);
    const productName = (id: string | null) => data.products.find((p) => p.id === id)?.model_name ?? 'Unknown product';

    // Product + category combinations
    const comboMap = new Map<string, { productId: string | null; product: string; category: string; incidents: typeof incidents; feedback: typeof feedback }>();
    for (const i of incidents) {
      const key = `${i.product_id ?? 'none'}::${i.category}`;
      const entry = comboMap.get(key) ?? { productId: i.product_id, product: productName(i.product_id), category: i.category, incidents: [], feedback: [] };
      entry.incidents.push(i);
      comboMap.set(key, entry);
    }
    for (const f of feedback) {
      const key = `${f.product_id ?? 'none'}::${f.category}`;
      const entry = comboMap.get(key) ?? { productId: f.product_id, product: productName(f.product_id), category: f.category, incidents: [], feedback: [] };
      entry.feedback.push(f);
      comboMap.set(key, entry);
    }
    const combos = Array.from(comboMap.values())
      .map((c) => ({ ...c, total: c.incidents.length + c.feedback.length }))
      .sort((a, b) => b.total - a.total);

    // OS version analysis
    const osMap = new Map<string, { label: string; product: string; incidents: typeof incidents; feedback: typeof feedback }>();
    for (const i of incidents) {
      const key = `${productName(i.product_id)}::${i.os_version ?? 'unknown'}`;
      const entry = osMap.get(key) ?? { label: `OS ${i.os_version ?? 'unknown'}`, product: productName(i.product_id), incidents: [], feedback: [] };
      entry.incidents.push(i);
      osMap.set(key, entry);
    }
    for (const f of feedback) {
      const key = `${productName(f.product_id)}::${f.os_version ?? 'unknown'}`;
      const entry = osMap.get(key) ?? { label: `OS ${f.os_version ?? 'unknown'}`, product: productName(f.product_id), incidents: [], feedback: [] };
      entry.feedback.push(f);
      osMap.set(key, entry);
    }
    const osGroups = Array.from(osMap.values())
      .map((o) => ({ ...o, total: o.incidents.length + o.feedback.length }))
      .sort((a, b) => b.total - a.total);

    // Severity
    const severityCounts = SEVERITIES.map((s) => ({
      severity: s,
      incidents: incidents.filter((i) => i.severity === s).length,
      feedback: feedback.filter((f) => f.severity === s).length,
    }));

    // Category totals for chart
    const categoryData = CATEGORIES.map((cat) => ({
      name: cat,
      Incidents: incidents.filter((i) => i.category === cat).length,
      Feedback: feedback.filter((f) => f.category === cat).length,
      color: CATEGORY_COLORS[cat],
    })).filter((c) => c.Incidents + c.Feedback > 0);

    // Repeated verified root causes
    const rootMap = new Map<string, { text: string; incidents: typeof incidents }>();
    for (const i of incidents) {
      if (!i.verified_root_cause) continue;
      const key = i.verified_root_cause.trim().toLowerCase();
      const entry = rootMap.get(key) ?? { text: i.verified_root_cause.trim(), incidents: [] };
      entry.incidents.push(i);
      rootMap.set(key, entry);
    }
    const rootCauses = Array.from(rootMap.values()).sort((a, b) => b.incidents.length - a.incidents.length);

    // Frequently reused resolutions (scoped by product through their incident)
    const scopedIncidents = new Set(incidents.map((i) => i.id));
    const reuse = data.resolutions
      .filter((r) => productFilter === 'all' || scopedIncidents.has(r.incident_id))
      .sort((a, b) => b.reuse_count - a.reuse_count);

    // Recent activity (last 30 days vs previous 30 days)
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const recentStart = now - 30 * day;
    const previousStart = now - 60 * day;
    const emergingMap = new Map<string, { product: string; category: string; recent: number; previous: number; codes: string[] }>();
    for (const i of incidents) {
      const created = new Date(i.created_at).getTime();
      if (created < previousStart) continue;
      const key = `${productName(i.product_id)}::${i.category}`;
      const entry = emergingMap.get(key) ?? { product: productName(i.product_id), category: i.category, recent: 0, previous: 0, codes: [] };
      if (created >= recentStart) {
        entry.recent += 1;
        entry.codes.push(i.incident_code);
      } else {
        entry.previous += 1;
      }
      emergingMap.set(key, entry);
    }
    for (const f of feedback) {
      const created = new Date(f.created_at).getTime();
      if (created < previousStart) continue;
      const key = `${productName(f.product_id)}::${f.category}`;
      const entry = emergingMap.get(key) ?? { product: productName(f.product_id), category: f.category, recent: 0, previous: 0, codes: [] };
      if (created >= recentStart) entry.recent += 1;
      else entry.previous += 1;
      emergingMap.set(key, entry);
    }
    const emerging = Array.from(emergingMap.values())
      .filter((e) => e.recent > 0 && e.recent > e.previous)
      .sort((a, b) => b.recent - a.recent);

    return {
      combos,
      recurring: combos.filter((c) => c.total >= 2),
      osGroups,
      severityCounts,
      categoryData,
      rootCauses,
      reuse,
      emerging,
      totalIncidents: incidents.length,
      totalFeedback: feedback.length,
    };
  }, [data, productFilter]);

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading patterns…</div>;

  const hasRecords = derived.totalIncidents + derived.totalFeedback > 0;

  return (
    <div>
      <PageHeader
        icon={TrendingUp}
        title="Pattern and Trend Intelligence"
        description="Recurring problems found by counting stored records: product, OS version, category, severity, root causes and resolution reuse. Every pattern lists its supporting incidents."
        actions={
          <div className="flex items-center gap-2">
            <select className="input w-48" value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Filter patterns by product">
              <option value="all">All products</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>{p.model_name}</option>
              ))}
            </select>
            {productFilter !== 'all' && (
              <button type="button" className="btn-ghost" onClick={() => setProductFilter('all')}><FilterX className="h-4 w-4" /> Clear</button>
            )}
          </div>
        }
      />

      <Alert tone="info" className="mb-4">
        Patterns are descriptive counts from your records. A count below 3 is a lead, not a proven trend. CONNECT AI does not claim statistical significance.
      </Alert>

      {!hasRecords ? (
        <EmptyState icon={TrendingUp} title="Not enough data yet" description="Record customer feedback and incidents to reveal recurring patterns." />
      ) : (
        <div className="space-y-4">
          {/* Recurring issue patterns */}
          <Card className="p-5">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><Repeat className="h-4 w-4 text-high" /> Recurring issue patterns</h2>
                <p className="mt-0.5 text-xs text-ink-secondary">Product + category combinations seen in 2 or more records</p>
              </div>
              <Badge className="bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20">{derived.recurring.length} patterns</Badge>
            </div>
            {derived.recurring.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-4 text-sm text-ink-secondary">
                No recurring pattern reaches 2 records yet. Every combination seen once is still a single lead. Current combinations: {derived.combos.length}.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {derived.recurring.map((c) => (
                  <div key={`${c.product}-${c.category}`} className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-ink">{c.category}</p>
                        <p className="text-xs text-ink-secondary">{c.product}</p>
                      </div>
                      <Badge className="bg-white text-amber-700 ring-1 ring-inset ring-amber-600/20">{c.total} records</Badge>
                    </div>
                    <p className="mt-2 text-xs text-ink-secondary">{c.incidents.length} incident{c.incidents.length === 1 ? '' : 's'} · {c.feedback.length} feedback record{c.feedback.length === 1 ? '' : 's'}</p>
                    {c.incidents.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {c.incidents.map((i) => (
                          <button key={i.id} type="button" onClick={() => navigate(`/investigate?incident=${i.id}`)} className="rounded-md border border-line bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-primary hover:border-primary/40" title={`${i.title} — open in AI Investigation`}>
                            {i.incident_code}
                          </button>
                        ))}
                      </div>
                    )}
                    {c.feedback.length > 0 && (
                      <p className="mt-2 text-[11px] text-ink-muted">Feedback: {c.feedback.map((f) => f.customer_ref).join(', ')}</p>
                    )}
                    {c.total < 3 && <p className="mt-2 text-[11px] text-ink-muted">Small sample — check before treating this as a trend.</p>}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            {/* Category chart */}
            <Card className="p-5 xl:col-span-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><Layers className="h-4 w-4 text-primary" /> Issue category breakdown</h2>
              <p className="text-xs text-ink-secondary">Incidents and feedback per category{productFilter !== 'all' ? ' (filtered by product)' : ''}</p>
              {derived.categoryData.length === 0 ? (
                <p className="mt-6 text-sm text-ink-muted">No categorized records yet.</p>
              ) : (
                <div className="mt-2 h-[260px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={derived.categoryData} margin={{ top: 8, right: 12, left: -18, bottom: 44 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#94A3B8' }} axisLine={false} tickLine={false} interval={0} angle={-18} textAnchor="end" height={60} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'rgba(37,99,235,0.05)' }} />
                      <Bar dataKey="Incidents" fill="#2563EB" radius={[5, 5, 0, 0]} maxBarSize={24} />
                      <Bar dataKey="Feedback" fill="#7C3AED" radius={[5, 5, 0, 0]} maxBarSize={24} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            {/* Severity */}
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><TriangleAlert className="h-4 w-4 text-critical" /> Incident severity mix</h2>
              <p className="text-xs text-ink-secondary">Incidents and feedback by severity</p>
              <ul className="mt-4 space-y-3">
                {derived.severityCounts.map((s) => (
                  <li key={s.severity}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Badge className={SEVERITY_CLASSES[s.severity]}>{SEVERITY_LABELS[s.severity]}</Badge>
                      <span className="text-ink-secondary">{s.incidents} incident{s.incidents === 1 ? '' : 's'} · {s.feedback} feedback</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (s.incidents / Math.max(1, derived.totalIncidents)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11px] text-ink-muted">Bar length shows the share of incidents.</p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {/* OS version analysis */}
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-ink">OS version analysis</h2>
              <p className="text-xs text-ink-secondary">Issues grouped by product and reported OS version</p>
              {derived.osGroups.length === 0 ? (
                <p className="mt-4 text-sm text-ink-muted">No records yet.</p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-xl border border-line">
                  <table className="min-w-full divide-y divide-line">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="table-head">Product</th>
                        <th className="table-head">OS version</th>
                        <th className="table-head">Incidents</th>
                        <th className="table-head">Feedback</th>
                        <th className="table-head">Supporting incidents</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {derived.osGroups.map((o) => (
                        <tr key={`${o.product}-${o.label}`}>
                          <td className="table-cell text-sm">{o.product}</td>
                          <td className="table-cell whitespace-nowrap font-mono text-xs">{o.label}</td>
                          <td className="table-cell tabular-nums">{o.incidents.length}</td>
                          <td className="table-cell tabular-nums">{o.feedback.length}</td>
                          <td className="table-cell text-[11px] text-ink-secondary">{o.incidents.map((i) => i.incident_code).join(', ') || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Repeated verified root causes */}
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-ink">Repeated verified root causes</h2>
              <p className="text-xs text-ink-secondary">Only human-verified root causes are grouped here</p>
              {derived.rootCauses.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No verified root causes recorded yet. Verify a resolution in AI Investigation to add one.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {derived.rootCauses.map((r) => (
                    <li key={r.text} className="rounded-xl border border-line p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm leading-relaxed text-ink">{r.text}</p>
                        <Badge className={r.incidents.length >= 2 ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20' : 'bg-slate-100 text-slate-600'}>{r.incidents.length} incident{r.incidents.length === 1 ? '' : 's'}</Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {r.incidents.map((i) => (
                          <button key={i.id} type="button" onClick={() => navigate(`/investigate?incident=${i.id}`)} className="rounded-md border border-line px-2 py-0.5 font-mono text-[11px] font-semibold text-primary hover:border-primary/40">
                            {i.incident_code}
                          </button>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* Frequently reused resolutions */}
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><BookOpenCheck className="h-4 w-4 text-resolved" /> Frequently reused resolutions</h2>
              <p className="text-xs text-ink-secondary">Sorted by reuse count. Only verified resolutions should be reused.</p>
              {derived.reuse.length === 0 ? (
                <p className="mt-4 text-sm text-ink-muted">No resolutions recorded yet.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {derived.reuse.map((r) => {
                    const inc = data.incidents.find((i) => i.id === r.incident_id);
                    return (
                      <li key={r.id} className="flex items-start justify-between gap-3 rounded-xl border border-line p-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink">{r.title}</p>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {inc ? `${inc.incident_code} · ${specialty(inc.status)}` : 'Incident not found'}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <Badge className={EFFECTIVENESS_CLASSES[r.effectiveness_status]}>{EFFECTIVENESS_LABELS[r.effectiveness_status]}</Badge>
                          <span className="text-[11px] text-ink-secondary">reused {r.reuse_count}×</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {/* Emerging activity */}
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-ink">Emerging signals (last 30 days)</h2>
              <p className="text-xs text-ink-secondary">Product + category with more records in the last 30 days than the 30 days before. Recent data only — not a forecast.</p>
              {derived.emerging.length === 0 ? (
                <p className="mt-4 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No category increased in the last 30 days compared with the previous 30 days.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {derived.emerging.map((e) => (
                    <li key={`${e.product}-${e.category}`} className="rounded-xl border border-line p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-ink">{e.category} <span className="font-normal text-ink-secondary">· {e.product}</span></p>
                        <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15">{e.recent} recent · {e.previous} previous</Badge>
                      </div>
                      {e.codes.length > 0 && <p className="mt-1 text-[11px] text-ink-muted">Recent incidents: {e.codes.join(', ')}</p>}
                      {e.recent < 3 && <p className="mt-1 text-[11px] text-ink-muted">Small sample — verify with more data.</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {/* All combinations */}
          <Card className="overflow-hidden">
            <div className="border-b border-line p-4">
              <h2 className="text-sm font-semibold text-ink">All product–category combinations</h2>
              <p className="text-xs text-ink-secondary">Full list with record counts, status and references</p>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-line">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="table-head">Product</th>
                    <th className="table-head">Category</th>
                    <th className="table-head">Incidents</th>
                    <th className="table-head">Feedback</th>
                    <th className="table-head">Total</th>
                    <th className="table-head">Incident references</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-white">
                  {derived.combos.map((c) => (
                    <tr key={`${c.product}-${c.category}`}>
                      <td className="table-cell text-sm">{c.product}</td>
                      <td className="table-cell text-sm">{c.category}</td>
                      <td className="table-cell tabular-nums">{c.incidents.length}</td>
                      <td className="table-cell tabular-nums">{c.feedback.length}</td>
                      <td className="table-cell"><Badge className={c.total >= 2 ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20' : 'bg-slate-100 text-slate-600'}>{c.total}</Badge></td>
                      <td className="table-cell">
                        <div className="flex flex-wrap gap-1.5">
                          {c.incidents.map((i) => (
                            <button key={i.id} type="button" onClick={() => navigate(`/investigate?incident=${i.id}`)} className="font-mono text-[11px] font-semibold text-primary hover:underline" title={i.title}>
                              {i.incident_code}
                            </button>
                          ))}
                          {c.incidents.length === 0 && <span className="text-xs text-ink-muted">—</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

function specialty(status: string): string {
  return INCIDENT_STATUS_LABELS[status as keyof typeof INCIDENT_STATUS_LABELS] ?? status;
}
