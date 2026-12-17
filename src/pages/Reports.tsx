import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpenCheck, ClipboardList, FileText, Printer, ShieldCheck, TrendingUp } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace } from '../lib/workspace';
import { IS_PREVIEW } from '../lib/repo';
import {
  CATEGORIES,
  DECISION_CLASSES,
  DECISION_LABELS,
  EFFECTIVENESS_CLASSES,
  EFFECTIVENESS_LABELS,
  HINDSIGHT_MODE_LABELS,
  INCIDENT_STATUS_LABELS,
  MEMORY_BANK_ID,
  SEVERITY_LABELS,
} from '../lib/constants';
import { formatDate, percentage } from '../lib/utils';
import { Badge, Card, EmptyState, PageHeader, Tabs } from '../components/ui';

type ReportType = 'executive' | 'recurring' | 'products' | 'effectiveness' | 'investigations';

export default function ReportsPage() {
  const { profile } = useAuth();
  const { data, loading } = useWorkspace();
  const navigate = useNavigate();
  const [reportType, setReportType] = useState<ReportType>('executive');

  const derived = useMemo(() => {
    const open = data.incidents.filter((i) => ['open', 'investigating', 'pending_approval'].includes(i.status));
    const criticalOpen = open.filter((i) => i.severity === 'critical');
    const verified = data.resolutions.filter((r) => r.effectiveness_status === 'verified');
    const synced = data.memoryRefs.filter((r) => r.sync_status === 'synced').length;
    const failed = data.memoryRefs.filter((r) => r.sync_status === 'failed').length;
    const pending = data.memoryRefs.filter((r) => r.sync_status === 'pending').length;
    const productName = (id: string | null) => data.products.find((p) => p.id === id)?.model_name ?? 'Unknown product';

    const comboMap = new Map<string, { product: string; category: string; incidents: typeof data.incidents; feedback: typeof data.feedback }>();
    for (const i of data.incidents) {
      const key = `${i.product_id}::${i.category}`;
      const e = comboMap.get(key) ?? { product: productName(i.product_id), category: i.category, incidents: [], feedback: [] };
      e.incidents.push(i);
      comboMap.set(key, e);
    }
    for (const f of data.feedback) {
      const key = `${f.product_id}::${f.category}`;
      const e = comboMap.get(key) ?? { product: productName(f.product_id), category: f.category, incidents: [], feedback: [] };
      e.feedback.push(f);
      comboMap.set(key, e);
    }
    const combos = Array.from(comboMap.values())
      .map((c) => ({ ...c, total: c.incidents.length + c.feedback.length }))
      .sort((a, b) => b.total - a.total);

    const productRows = data.products.map((p) => {
      const incidents = data.incidents.filter((i) => i.product_id === p.id);
      const feedback = data.feedback.filter((f) => f.product_id === p.id);
      const productIncidentIds = new Set(incidents.map((i) => i.id));
      const resolutions = data.resolutions.filter((r) => productIncidentIds.has(r.incident_id));
      const openCount = incidents.filter((i) => !['resolved', 'closed'].includes(i.status)).length;
      return { product: p, incidents, feedback, resolutions, openCount };
    });

    const investigations = [...data.investigations].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const hasSample = data.incidents.some((i) => i.is_demo) || data.feedback.some((f) => f.is_demo) || data.resolutions.some((r) => r.is_demo);

    return { open, criticalOpen, verified, synced, failed, pending, combos, productRows, investigations, hasSample, productName };
  }, [data]);

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading reports…</div>;

  const generatedAt = new Date();
  const orgName = data.organization?.name ?? 'Organization';
  const noData = data.incidents.length + data.feedback.length + data.resolutions.length === 0;
  const reportTitles: Record<ReportType, string> = {
    executive: 'Executive Summary',
    recurring: 'Recurring Issue Report',
    products: 'Product Issue Report',
    effectiveness: 'Resolution Effectiveness Report',
    investigations: 'Investigation History',
  };

  const navigateToIncident = (id: string) => navigate(`/investigate?incident=${id}`);

  return (
    <div>
      <PageHeader
        icon={FileText}
        title="AI Insights and Reports"
        description="Reports are generated from stored records and cite the actual incident codes and record counts. Print cleanly for meetings or quality reviews."
        actions={
          <button type="button" className="btn-primary" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print report
          </button>
        }
      />

      <div className="mb-4 no-print">
        <Tabs
          tabs={[
            { id: 'executive', label: 'Executive summary', icon: ClipboardList },
            { id: 'recurring', label: 'Recurring issues', icon: TrendingUp },
            { id: 'products', label: 'Product issues', icon: BookOpenCheck },
            { id: 'effectiveness', label: 'Resolution effectiveness', icon: ShieldCheck },
            { id: 'investigations', label: 'Investigation history', icon: FileText },
          ]}
          active={reportType}
          onChange={(id) => setReportType(id as ReportType)}
        />
      </div>

      {noData ? (
        <EmptyState icon={FileText} title="No data to report" description="Add feedback, incidents or resolutions to generate reports." />
      ) : (
        <Card className="p-6 sm:p-8">
          {/* Report header */}
          <div className="border-b border-line pb-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">{orgName}</p>
                <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">{reportTitles[reportType]}</h1>
                <p className="mt-1 text-xs text-ink-secondary">CONNECT AI · Organizational Memory &amp; Incident Intelligence</p>
              </div>
              <div className="text-right text-xs text-ink-secondary">
                <p>Generated {formatDate(generatedAt.toISOString(), true)}</p>
                <p>Prepared for {profile?.full_name ?? '—'}</p>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Source: {IS_PREVIEW ? 'Preview SQLite database (not Supabase)' : 'Supabase PostgreSQL with RLS'} · Hindsight bank {MEMORY_BANK_ID}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge className="bg-slate-100 text-slate-600">{data.feedback.length} feedback records</Badge>
              <Badge className="bg-slate-100 text-slate-600">{data.incidents.length} incidents</Badge>
              <Badge className="bg-slate-100 text-slate-600">{data.resolutions.length} resolutions</Badge>
              <Badge className="bg-slate-100 text-slate-600">{data.investigations.length} investigations</Badge>
              {derived.hasSample && <Badge className="bg-violet-bg text-violet">Includes Sample Data</Badge>}
            </div>
          </div>

          {/* Report body */}
          <div className="mt-6 space-y-6 text-sm leading-relaxed text-ink">
            {reportType === 'executive' && (
              <>
                <section>
                  <h2 className="text-base font-semibold text-ink">Overview</h2>
                  <p className="mt-2 text-ink-secondary">
                    As of {formatDate(generatedAt.toISOString())}, {orgName} holds <strong className="text-ink">{data.feedback.length} customer feedback records</strong> and{' '}
                    <strong className="text-ink">{data.incidents.length} incidents</strong> across {data.products.length} products. <strong className="text-ink">{derived.open.length} incidents are still open</strong>, including{' '}
                    {derived.criticalOpen.length} critical. The organization has <strong className="text-ink">{derived.verified.length} verified resolutions</strong> out of {data.resolutions.length} recorded resolutions.
                  </p>
                  <p className="mt-2 text-ink-secondary">
                    Organizational memory: <strong className="text-ink">{derived.synced} of {data.memoryRefs.length} records</strong> are verified as synced to Hindsight bank <span className="font-mono">{MEMORY_BANK_ID}</span>.{' '}
                    {derived.failed > 0 ? `${derived.failed} records failed to sync and need a retry. ` : ''}
                    {derived.pending > 0 ? `${derived.pending} records are pending sync. ` : ''}
                    {derived.failed === 0 && derived.pending === 0 && data.memoryRefs.length > 0 ? 'No memory records are waiting for sync. ' : ''}
                    Synced means the documented Hindsight Retain API call succeeded, not just that a database record exists.
                  </p>
                </section>

                <section>
                  <h2 className="text-base font-semibold text-ink">Key findings</h2>
                  <ul className="mt-2 space-y-1.5 text-ink-secondary">
                    {derived.combos.filter((c) => c.total >= 2).slice(0, 4).map((c) => (
                      <li key={`${c.product}-${c.category}`}>
                        <strong className="text-ink">{c.category}</strong> on {c.product}: {c.total} records ({c.incidents.length} incident{c.incidents.length === 1 ? '' : 's'}{c.incidents.length ? `: ${c.incidents.map((i) => i.incident_code).join(', ')}` : ''}; {c.feedback.length} feedback).
                      </li>
                    ))}
                    {derived.combos.filter((c) => c.total >= 2).length === 0 && <li>No product–category combination reaches two records yet. Current findings are single observations.</li>}
                    {derived.productRows.length > 0 && (() => {
                      const top = [...derived.productRows].sort((a, b) => (b.incidents.length + b.feedback.length) - (a.incidents.length + a.feedback.length))[0];
                      return (
                        <li>
                          Most affected product: <strong className="text-ink">{top.product.model_name}</strong> with {top.incidents.length} incident{top.incidents.length === 1 ? '' : 's'} ({top.incidents.map((i) => i.incident_code).join(', ') || 'none'}) and {top.feedback.length} feedback records.
                        </li>
                      );
                    })()}
                    <li>Verified resolution coverage: {percentage(derived.verified.length, Math.max(1, data.resolutions.length))}% of recorded resolutions are verified. Unverified items must not be treated as confirmed fixes.</li>
                  </ul>
                </section>

                <section>
                  <h2 className="text-base font-semibold text-ink">Open incidents</h2>
                  {derived.open.length === 0 ? (
                    <p className="mt-2 text-ink-secondary">No incidents are open.</p>
                  ) : (
                    <div className="mt-2 overflow-x-auto rounded-xl border border-line">
                      <table className="min-w-full divide-y divide-line">
                        <thead className="bg-slate-50">
                          <tr><th className="table-head">Code</th><th className="table-head">Title</th><th className="table-head">Product</th><th className="table-head">Severity</th><th className="table-head">Status</th></tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {derived.open.map((i) => (
                            <tr key={i.id}>
                              <td className="table-cell font-mono text-xs font-semibold text-primary">{i.incident_code}</td>
                              <td className="table-cell">{i.title}</td>
                              <td className="table-cell">{derived.productName(i.product_id)}</td>
                              <td className="table-cell">{SEVERITY_LABELS[i.severity]}</td>
                              <td className="table-cell">{INCIDENT_STATUS_LABELS[i.status]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}

            {reportType === 'recurring' && (
              <>
                <section>
                  <h2 className="text-base font-semibold text-ink">Recurring issue report</h2>
                  <p className="mt-2 text-ink-secondary">
                    This report counts every product–category combination in the database. Combinations with 2 or more records are shown first. Small counts are leads, not statistically proven trends.
                    Total records analysed: {data.incidents.length} incidents and {data.feedback.length} feedback items.
                  </p>
                </section>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="min-w-full divide-y divide-line">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="table-head">Product</th>
                        <th className="table-head">Category</th>
                        <th className="table-head">Incidents</th>
                        <th className="table-head">Feedback</th>
                        <th className="table-head">Total</th>
                        <th className="table-head">Incident codes</th>
                        <th className="table-head">Feedback refs</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {derived.combos.map((c) => (
                        <tr key={`${c.product}-${c.category}`}>
                          <td className="table-cell">{c.product}</td>
                          <td className="table-cell">{c.category}</td>
                          <td className="table-cell tabular-nums">{c.incidents.length}</td>
                          <td className="table-cell tabular-nums">{c.feedback.length}</td>
                          <td className="table-cell tabular-nums font-semibold">{c.total}</td>
                          <td className="table-cell text-xs">{c.incidents.map((i) => i.incident_code).join(', ') || '—'}</td>
                          <td className="table-cell text-xs">{c.feedback.map((f) => f.customer_ref).join(', ') || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <section>
                  <h2 className="text-base font-semibold text-ink">Repeated verified root causes</h2>
                  {derived.verified.length === 0 ? (
                    <p className="mt-2 text-ink-secondary">No verified resolutions exist yet.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-ink-secondary">
                      {derived.verified.map((r) => {
                        const inc = data.incidents.find((i) => i.id === r.incident_id);
                        return (
                          <li key={r.id}>
                            <strong className="text-ink">{inc?.incident_code ?? 'Unknown incident'}</strong> — {r.root_cause_summary}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}

            {reportType === 'products' && (
              <>
                <section>
                  <h2 className="text-base font-semibold text-ink">Product issue report</h2>
                  <p className="mt-2 text-ink-secondary">Issue volume, categories and resolution coverage for each of the {data.products.length} products in the organization.</p>
                </section>
                {derived.productRows.map((row) => {
                  const byCategory = CATEGORIES.map((cat) => ({
                    cat,
                    incidents: row.incidents.filter((i) => i.category === cat).length,
                    feedback: row.feedback.filter((f) => f.category === cat).length,
                  })).filter((x) => x.incidents + x.feedback > 0);
                  return (
                    <section key={row.product.id} className="rounded-xl border border-line p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-base font-semibold text-ink">{row.product.model_name}</h2>
                        <div className="flex flex-wrap gap-2 text-xs">
                          <Badge className="bg-slate-100 text-slate-600">{row.product.sku ?? 'No SKU'}</Badge>
                          <Badge className="bg-slate-100 text-slate-600">HW {row.product.hardware_revision ?? '—'}</Badge>
                          <Badge className="bg-slate-100 text-slate-600">OS {row.product.current_os_version ?? '—'}</Badge>
                        </div>
                      </div>
                      <p className="mt-2 text-ink-secondary">
                        {row.incidents.length} incidents ({row.openCount} open) and {row.feedback.length} feedback records. {row.resolutions.filter((r) => r.effectiveness_status === 'verified').length} verified resolution{row.resolutions.filter((r) => r.effectiveness_status === 'verified').length === 1 ? '' : 's'}.
                      </p>
                      {row.incidents.length > 0 && (
                        <p className="mt-1 text-xs text-ink-secondary">Incidents: {row.incidents.map((i) => `${i.incident_code} (${SEVERITY_LABELS[i.severity]}, ${INCIDENT_STATUS_LABELS[i.status]})`).join('; ')}</p>
                      )}
                      {byCategory.length > 0 ? (
                        <ul className="mt-2 space-y-1 text-xs text-ink-secondary">
                          {byCategory.map((c) => (
                            <li key={c.cat}>• {c.cat}: {c.incidents} incident{c.incidents === 1 ? '' : 's'}, {c.feedback} feedback</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-ink-muted">No issues recorded for this product.</p>
                      )}
                    </section>
                  );
                })}
              </>
            )}

            {reportType === 'effectiveness' && (
              <>
                <section>
                  <h2 className="text-base font-semibold text-ink">Resolution effectiveness report</h2>
                  <p className="mt-2 text-ink-secondary">
                    {data.resolutions.length} resolutions are recorded: <strong className="text-ink">{derived.verified.length} verified</strong>, {data.resolutions.filter((r) => r.effectiveness_status === 'unverified').length} unverified and {data.resolutions.filter((r) => r.effectiveness_status === 'deprecated').length} deprecated.
                    Only verified resolutions are human-approved findings that can be reused safely and recalled as trusted history.
                  </p>
                </section>
                {derived.verified.length > 0 && (
                  <section>
                    <h2 className="text-base font-semibold text-ink">Verified resolutions</h2>
                    <div className="mt-2 overflow-x-auto rounded-xl border border-line">
                      <table className="min-w-full divide-y divide-line">
                        <thead className="bg-slate-50">
                          <tr>
                            <th className="table-head">Resolution</th>
                            <th className="table-head">Incident</th>
                            <th className="table-head">Effectiveness</th>
                            <th className="table-head">Reuse count</th>
                            <th className="table-head">Corrective action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {derived.verified.map((r) => {
                            const inc = data.incidents.find((i) => i.id === r.incident_id);
                            return (
                              <tr key={r.id}>
                                <td className="table-cell font-medium">{r.title}</td>
                                <td className="table-cell font-mono text-xs">{inc?.incident_code ?? '—'}</td>
                                <td className="table-cell"><Badge className={EFFECTIVENESS_CLASSES[r.effectiveness_status]}>{EFFECTIVENESS_LABELS[r.effectiveness_status]}</Badge></td>
                                <td className="table-cell tabular-nums">{r.reuse_count}</td>
                                <td className="table-cell text-xs">{r.corrective_action}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
                <section>
                  <h2 className="text-base font-semibold text-ink">Incidents without a verified resolution</h2>
                  {derived.open.length === 0 ? (
                    <p className="mt-2 text-ink-secondary">Every incident has a verified resolution or is closed.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5 text-ink-secondary">
                      {derived.open.map((i) => (
                        <li key={i.id}><strong className="text-ink">{i.incident_code}</strong> — {i.title} ({INCIDENT_STATUS_LABELS[i.status]}, {SEVERITY_LABELS[i.severity]})</li>
                      ))}
                    </ul>
                  )}
                </section>
              </>
            )}

            {reportType === 'investigations' && (
              <>
                <section>
                  <h2 className="text-base font-semibold text-ink">Investigation history</h2>
                  <p className="mt-2 text-ink-secondary">
                    {derived.investigations.length} AI investigation{derived.investigations.length === 1 ? '' : 's'} recorded.{' '}
                    {derived.investigations.filter((i) => i.decision === 'approved' || i.decision === 'modified').length} approved or modified by a human,{' '}
                    {derived.investigations.filter((i) => i.decision === 'rejected').length} rejected, {derived.investigations.filter((i) => i.decision === 'pending').length} awaiting review.
                    {derived.investigations.filter((i) => i.hindsight_mode === 'degraded_no_memory').length > 0
                      ? ` ${derived.investigations.filter((i) => i.hindsight_mode === 'degraded_no_memory').length} run(s) used degraded mode without historical memories.`
                      : ''}
                  </p>
                </section>
                {derived.investigations.length === 0 ? (
                  <p className="text-ink-secondary">No investigations have been run yet.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-line">
                    <table className="min-w-full divide-y divide-line">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="table-head">Date</th>
                          <th className="table-head">Incident</th>
                          <th className="table-head">Memory mode</th>
                          <th className="table-head">Recalled memories</th>
                          <th className="table-head">Decision</th>
                          <th className="table-head">Decided by</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {derived.investigations.map((inv) => {
                          const inc = data.incidents.find((i) => i.id === inv.incident_id);
                          const decider = data.profiles.find((p) => p.id === inv.decided_by)?.full_name;
                          return (
                            <tr key={inv.id}>
                              <td className="table-cell whitespace-nowrap text-xs">{formatDate(inv.created_at, true)}</td>
                              <td className="table-cell">
                                {inc ? (
                                  <button type="button" onClick={() => navigateToIncident(inc.id)} className="text-left">
                                    <span className="block font-mono text-xs font-semibold text-primary hover:underline">{inc.incident_code}</span>
                                    <span className="block text-xs text-ink-secondary">{inc.title}</span>
                                  </button>
                                ) : '—'}
                              </td>
                              <td className="table-cell text-xs">{HINDSIGHT_MODE_LABELS[inv.hindsight_mode]}</td>
                              <td className="table-cell tabular-nums">{(inv.recalled_memory_ids ?? []).length}</td>
                              <td className="table-cell"><Badge className={DECISION_CLASSES[inv.decision]}>{DECISION_LABELS[inv.decision]}</Badge></td>
                              <td className="table-cell text-xs">{decider ?? '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="mt-8 border-t border-line pt-4 text-[11px] leading-relaxed text-ink-muted">
            Report generated by CONNECT AI from {data.feedback.length + data.incidents.length + data.resolutions.length + data.investigations.length} database records. Counts and incident codes are calculated at generation time. Memory sync figures are based on stored memory reference status. AI-generated hypotheses are not included as verified facts in this report unless a human approved a resolution.
          </div>
        </Card>
      )}
    </div>
  );
}
