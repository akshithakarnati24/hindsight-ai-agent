import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  FilterX,
  Link2,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace, memoryRefFor, productName, profileName } from '../lib/workspace';
import { useToast } from '../lib/toast';
import {
  DECISION_CLASSES,
  DECISION_LABELS,
  EFFECTIVENESS_CLASSES,
  EFFECTIVENESS_LABELS,
  HINDSIGHT_MODE_LABELS,
  INCIDENT_STATUSES,
  INCIDENT_STATUS_CLASSES,
  INCIDENT_STATUS_LABELS,
  SEVERITIES,
  SEVERITY_CLASSES,
  SEVERITY_LABELS,
} from '../lib/constants';
import { excerpt, formatDate } from '../lib/utils';
import { errorText, linkFeedbackToIncident, logActivity, retentionFeedback, unlinkFeedbackFromIncident } from '../lib/actions';
import { repo } from '../lib/repo';
import type { Incident, IncidentStatus } from '../lib/types';
import { Alert, Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, SyncBadge } from '../components/ui';
import { NewIncidentModal } from '../components/IncidentForm';

const PAGE_SIZE = 8;
const WORKFLOW: IncidentStatus[] = ['open', 'investigating', 'pending_approval', 'resolved', 'closed'];

function IncidentDetailModal({
  incident,
  onClose,
  onChanged,
}: {
  incident: Incident;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { profile } = useAuth();
  const { data } = useWorkspace();
  const { toast } = useToast();
  const navigate = useNavigate();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [suspected, setSuspected] = useState(incident.suspected_root_cause ?? '');
  const [linkFeedbackId, setLinkFeedbackId] = useState('');
  const [assignee, setAssignee] = useState(incident.assigned_to ?? '');

  useEffect(() => {
    setSuspected(incident.suspected_root_cause ?? '');
    setAssignee(incident.assigned_to ?? '');
    setError(null);
  }, [incident.id, incident.suspected_root_cause, incident.assigned_to]);

  const linkedFeedback = data.links
    .filter((l) => l.incident_id === incident.id)
    .map((l) => data.feedback.find((f) => f.id === l.feedback_id))
    .filter(Boolean);
  const linkableFeedback = data.feedback.filter((f) => !linkedFeedback.some((lf) => lf!.id === f.id));
  const resolutions = data.resolutions.filter((r) => r.incident_id === incident.id);
  const investigations = data.investigations
    .filter((inv) => inv.incident_id === incident.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const syncRef = memoryRefFor(data, 'incident', incident.id);
  const currentIndex = WORKFLOW.indexOf(incident.status);
  const nextStatus = currentIndex >= 0 && currentIndex < WORKFLOW.length - 1 ? WORKFLOW[currentIndex + 1] : null;
  const investigators = data.profiles.filter((p) => p.role === 'investigator' || p.role === 'admin');

  const advance = async () => {
    if (!profile || !nextStatus || !canWrite) return;
    setBusy('status');
    setError(null);
    try {
      const patch: Record<string, unknown> = { status: nextStatus };
      if (nextStatus === 'resolved') patch.resolved_at = new Date().toISOString();
      await repo.update('incidents', incident.id, patch);
      await logActivity(profile, 'incident.updated', 'incident', incident.id, {
        code: incident.incident_code,
        title: `Status changed to ${INCIDENT_STATUS_LABELS[nextStatus]}`,
      });
      toast('success', 'Incident status updated', `${incident.incident_code} is now "${INCIDENT_STATUS_LABELS[nextStatus]}".`);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const saveAssignee = async (value: string) => {
    if (!profile || !canWrite) return;
    setAssignee(value);
    setBusy('assign');
    setError(null);
    try {
      await repo.update('incidents', incident.id, { assigned_to: value || null });
      await logActivity(profile, 'incident.updated', 'incident', incident.id, {
        code: incident.incident_code,
        title: value ? `Assigned to ${profileName(data, value)}` : 'Assignment removed',
      });
      toast('success', 'Assignee updated', value ? `${incident.incident_code} assigned to ${profileName(data, value)}.` : `${incident.incident_code} is now unassigned.`);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const saveSuspected = async () => {
    if (!profile || !canWrite) return;
    setBusy('suspected');
    setError(null);
    try {
      await repo.update('incidents', incident.id, { suspected_root_cause: suspected.trim() || null });
      await logActivity(profile, 'incident.updated', 'incident', incident.id, { code: incident.incident_code, title: 'Suspected root cause updated' });
      toast('success', 'Suspected root cause saved', 'It stays unverified until a human approves a resolution.');
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const linkFeedback = async () => {
    if (!profile || !linkFeedbackId) return;
    const feedback = data.feedback.find((f) => f.id === linkFeedbackId);
    if (!feedback) return;
    setBusy('link');
    setError(null);
    try {
      const { retention } = await linkFeedbackToIncident(profile, incident, feedback);
      toast('success', 'Feedback linked', `${feedback.customer_ref} is now linked to ${incident.incident_code}.`);
      const rt = retentionFeedback(retention);
      if (!retention.ok) toast(rt.tone, rt.title, rt.description);
      setLinkFeedbackId('');
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const unlink = async (feedbackId: string) => {
    if (!profile) return;
    const feedback = data.feedback.find((f) => f.id === feedbackId);
    if (!feedback) return;
    if (!window.confirm(`Unlink feedback ${feedback.customer_ref} from ${incident.incident_code}?`)) return;
    setBusy('unlink');
    setError(null);
    try {
      await unlinkFeedbackFromIncident(profile, incident, feedback);
      toast('success', 'Feedback unlinked', `${feedback.customer_ref} was removed from ${incident.incident_code}.`);
      await onChanged();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const goInvestigate = () => {
    navigate(`/investigate?incident=${incident.id}&autorun=1`);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${incident.incident_code} — ${incident.title}`}
      description={`${productName(data, incident.product_id)} · OS ${incident.os_version ?? '—'} · ${incident.category}`}
      size="xl"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          {investigations.length > 0 && (
            <Link to={`/investigate?incident=${incident.id}&investigation=${investigations[0].id}`} className="btn-secondary" onClick={onClose}>
              View latest investigation
            </Link>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={goInvestigate}
            disabled={!canWrite}
            title={!canWrite ? 'Viewers cannot run investigations.' : 'Calls Hindsight Recall, then Gemini for evidence-grounded analysis.'}
          >
            <Sparkles className="h-4 w-4" /> Run AI Investigation — Hindsight Recall
          </button>
        </>
      }
    >
      <div className="space-y-6">
        {error && <Alert tone="error">{error}</Alert>}
        {syncRef?.sync_status === 'failed' && (
          <Alert tone="warning" title="Hindsight retain failed">
            {syncRef.error_message ?? 'This incident is not in Hindsight yet.'} Retry from the Incident or Memory Explorer sync queue.
          </Alert>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Badge className={SEVERITY_CLASSES[incident.severity]}>{SEVERITY_LABELS[incident.severity]} severity</Badge>
          <Badge className={INCIDENT_STATUS_CLASSES[incident.status]}>{INCIDENT_STATUS_LABELS[incident.status]}</Badge>
          {incident.is_demo && <Badge className="bg-violet-bg text-violet">Sample Data</Badge>}
          <SyncBadge status={syncRef?.sync_status} error={syncRef?.error_message} lastSyncedAt={syncRef?.last_synced_at} />
          <span className="text-xs text-ink-muted">Reported {formatDate(incident.created_at, true)}</span>
          {incident.resolved_at && <span className="text-xs text-resolved">Resolved {formatDate(incident.resolved_at)}</span>}
        </div>

        {/* Status workflow */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">Status workflow</p>
          <ol className="flex flex-wrap items-center gap-2">
            {WORKFLOW.map((s, idx) => {
              const done = idx < currentIndex;
              const current = idx === currentIndex;
              return (
                <li key={s} className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      current ? 'bg-primary text-white' : done ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {done && <Check className="h-3 w-3" />}
                    {INCIDENT_STATUS_LABELS[s]}
                  </span>
                  {idx < WORKFLOW.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-ink-muted" />}
                </li>
              );
            })}
          </ol>
          {canWrite && nextStatus && (
            <button type="button" className="btn-secondary mt-3" onClick={() => void advance()} disabled={busy === 'status'}>
              {busy === 'status' ? <Spinner /> : <ArrowRight className="h-4 w-4" />}
              Move to “{INCIDENT_STATUS_LABELS[nextStatus]}”
            </button>
          )}
          {nextStatus === 'resolved' && (
            <p className="mt-1.5 text-xs text-ink-muted">Tip: verifying a resolution in AI Investigation also resolves the incident and stores the verified root cause.</p>
          )}
        </div>

        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Description</p>
          <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-ink">{incident.description}</p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-line p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Investigator assignment</p>
            {canWrite ? (
              <select className="input mt-2" value={assignee} onChange={(e) => void saveAssignee(e.target.value)} disabled={busy === 'assign'} aria-label="Assign investigator">
                <option value="">Unassigned</option>
                {investigators.map((p) => (
                  <option key={p.id} value={p.id}>{p.full_name} — {p.department ?? p.role}</option>
                ))}
              </select>
            ) : (
              <p className="mt-1.5 text-sm text-ink">{profileName(data, incident.assigned_to)}</p>
            )}
          </div>
          <div className="rounded-xl border border-line p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Suspected root cause (unverified)</p>
            {canWrite ? (
              <>
                <textarea className="input mt-2 min-h-[64px] text-xs" value={suspected} onChange={(e) => setSuspected(e.target.value)} placeholder="Working theory — not a verified finding" maxLength={1000} />
                <button type="button" className="btn-secondary mt-2 px-2.5 py-1.5 text-xs" onClick={() => void saveSuspected()} disabled={busy === 'suspected'}>
                  {busy === 'suspected' ? <Spinner /> : <Check className="h-3.5 w-3.5" />} Save suspected cause
                </button>
              </>
            ) : (
              <p className="mt-1.5 text-sm text-ink-secondary">{incident.suspected_root_cause || 'None recorded.'}</p>
            )}
          </div>
        </div>

        {/* Root cause: verified vs unverified */}
        {incident.verified_root_cause ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-emerald-800">
              <Check className="h-4 w-4" /> Verified root cause — human approved
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-ink">{incident.verified_root_cause}</p>
          </div>
        ) : (
          <Alert tone="info" title="No verified root cause yet">
            Any root cause from AI Investigation is a hypothesis until an investigator approves a resolution. CONNECT AI never marks a hypothesis as verified.
          </Alert>
        )}

        {/* Linked feedback */}
        <div>
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Linked customer feedback</p>
            <Link2 className="h-3.5 w-3.5 text-ink-muted" />
          </div>
          {linkedFeedback.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No feedback is linked to this incident.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {linkedFeedback.map((f) =>
                f ? (
                  <li key={f.id} className="flex items-start justify-between gap-3 rounded-xl border border-line p-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink"><span className="font-mono text-xs text-primary">{f.customer_ref}</span> — {excerpt(f.description, 110)}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">{f.category} · {f.severity} · OS {f.os_version ?? '—'}</p>
                    </div>
                    {canWrite && (
                      <button type="button" className="btn-ghost shrink-0 px-2 py-1 text-xs text-critical hover:bg-red-50" onClick={() => void unlink(f.id)} disabled={busy === 'unlink'}>
                        <Unlink className="h-3.5 w-3.5" /> Unlink
                      </button>
                    )}
                  </li>
                ) : null,
              )}
            </ul>
          )}
          {canWrite && linkableFeedback.length > 0 && (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <select className="input min-w-0 flex-1" value={linkFeedbackId} onChange={(e) => setLinkFeedbackId(e.target.value)} aria-label="Select feedback to link">
                <option value="">Select feedback to link…</option>
                {linkableFeedback.map((f) => (
                  <option key={f.id} value={f.id}>{f.customer_ref} — {excerpt(f.description, 50)}</option>
                ))}
              </select>
              <button type="button" className="btn-secondary shrink-0" onClick={() => void linkFeedback()} disabled={!linkFeedbackId || busy === 'link'}>
                {busy === 'link' ? <Spinner /> : <Link2 className="h-4 w-4" />} Link feedback
              </button>
            </div>
          )}
        </div>

        {/* Resolutions */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Resolutions &amp; corrective actions</p>
          {resolutions.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No resolution has been documented for this incident.</p>
          ) : (
            <ul className="mt-2 space-y-2.5">
              {resolutions.map((r) => (
                <li key={r.id} className="rounded-xl border border-line p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-ink">{r.title}</p>
                    <Badge className={EFFECTIVENESS_CLASSES[r.effectiveness_status]}>{EFFECTIVENESS_LABELS[r.effectiveness_status]}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Root cause:</span> {r.root_cause_summary}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Corrective:</span> {r.corrective_action}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Preventive:</span> {r.preventive_action}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Investigation history */}
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Investigation history</p>
          {investigations.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No AI investigation has been run for this incident yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {investigations.map((inv) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{formatDate(inv.created_at, true)}</p>
                    <p className="text-xs text-ink-muted">{HINDSIGHT_MODE_LABELS[inv.hindsight_mode]} · {(inv.recalled_memory_ids ?? []).length} recalled memor{(inv.recalled_memory_ids ?? []).length === 1 ? 'y' : 'ies'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={DECISION_CLASSES[inv.decision]}>{DECISION_LABELS[inv.decision]}</Badge>
                    <Link to={`/investigate?incident=${incident.id}&investigation=${inv.id}`} className="btn-secondary px-2.5 py-1.5 text-xs" onClick={onClose}>
                      Open
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function IncidentsPage() {
  const { profile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [newOpen, setNewOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const openParam = params.get('open');
  useEffect(() => {
    if (openParam && data.incidents.some((i) => i.id === openParam)) setSelectedId(openParam);
  }, [openParam, data.incidents]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, severityFilter, productFilter, assigneeFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.incidents
      .filter((i) => {
        if (statusFilter !== 'all' && i.status !== statusFilter) return false;
        if (severityFilter !== 'all' && i.severity !== severityFilter) return false;
        if (productFilter !== 'all' && i.product_id !== productFilter) return false;
        if (assigneeFilter === 'unassigned' && i.assigned_to) return false;
        if (assigneeFilter !== 'all' && assigneeFilter !== 'unassigned' && i.assigned_to !== assigneeFilter) return false;
        if (q && !`${i.incident_code} ${i.title} ${i.description} ${i.category} ${i.os_version ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [data.incidents, search, statusFilter, severityFilter, productFilter, assigneeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const selected = selectedId ? data.incidents.find((i) => i.id === selectedId) ?? null : null;
  const filtersActive = search.trim() !== '' || statusFilter !== 'all' || severityFilter !== 'all' || productFilter !== 'all' || assigneeFilter !== 'all';

  const closeDetail = () => {
    setSelectedId(null);
    if (params.get('open')) {
      params.delete('open');
      setParams(params, { replace: true });
    }
  };

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setSeverityFilter('all');
    setProductFilter('all');
    setAssigneeFilter('all');
  };

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading incidents…</div>;

  return (
    <div>
      <PageHeader
        icon={ShieldAlert}
        title="Incident Management"
        description="Track incidents from open to closed, link customer feedback, and launch evidence-grounded AI investigations."
        actions={
          <button type="button" className="btn-primary" onClick={() => setNewOpen(true)} disabled={!canWrite} title={!canWrite ? 'Viewers cannot create incidents.' : undefined}>
            <Plus className="h-4 w-4" /> New incident
          </button>
        }
      />

      {!canWrite && (
        <div className="mb-4">
          <Alert tone="info">You are signed in as a viewer. You can read incidents, but cannot change them or run investigations.</Alert>
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input type="search" className="input pl-9" placeholder="Search incident code, title, description, OS…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search incidents" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:w-auto">
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              {INCIDENT_STATUSES.map((s) => (
                <option key={s} value={s}>{INCIDENT_STATUS_LABELS[s]}</option>
              ))}
            </select>
            <select className="input" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} aria-label="Filter by severity">
              <option value="all">All severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
              ))}
            </select>
            <select className="input" value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Filter by product">
              <option value="all">All products</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>{p.model_name}</option>
              ))}
            </select>
            <select className="input" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)} aria-label="Filter by assignee">
              <option value="all">All assignees</option>
              <option value="unassigned">Unassigned</option>
              {data.profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name}</option>
              ))}
            </select>
          </div>
          {filtersActive && (
            <button type="button" className="btn-ghost shrink-0" onClick={clearFilters}>
              <FilterX className="h-4 w-4" /> Clear
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-ink-muted">
          Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} incidents{filtersActive ? ' (filtered)' : ''}.
        </p>
      </Card>

      {visible.length === 0 ? (
        <EmptyState
          icon={ShieldAlert}
          title={filtersActive ? 'No incidents match these filters' : 'No incidents yet'}
          description={filtersActive ? 'Try another search or clear the filters.' : 'Create an incident from feedback to start an investigation.'}
          action={filtersActive ? <button type="button" className="btn-secondary" onClick={clearFilters}>Clear filters</button> : canWrite ? <button type="button" className="btn-primary" onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" /> New incident</button> : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-head">Incident</th>
                  <th className="table-head">Product</th>
                  <th className="table-head">Category</th>
                  <th className="table-head">Severity</th>
                  <th className="table-head">Status</th>
                  <th className="table-head">Assignee</th>
                  <th className="table-head">Hindsight</th>
                  <th className="table-head text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-white">
                {visible.map((i) => {
                  const ref = memoryRefFor(data, 'incident', i.id);
                  const linkCount = data.links.filter((l) => l.incident_id === i.id).length;
                  return (
                    <tr key={i.id} onClick={() => setSelectedId(i.id)} className="cursor-pointer transition-colors hover:bg-slate-50/80">
                      <td className="table-cell max-w-[22rem]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">{i.incident_code}</span>
                          {i.is_demo && <Badge className="bg-violet-bg text-violet">Sample</Badge>}
                          {linkCount > 0 && <span className="text-[11px] text-ink-muted">{linkCount} linked feedback</span>}
                        </div>
                        <p className="mt-0.5 truncate text-sm font-medium text-ink">{i.title}</p>
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <p className="text-sm text-ink">{productName(data, i.product_id)}</p>
                        <p className="text-xs text-ink-muted">{i.os_version ?? '—'}</p>
                      </td>
                      <td className="table-cell text-xs text-ink-secondary">{i.category}</td>
                      <td className="table-cell"><Badge className={SEVERITY_CLASSES[i.severity]}>{SEVERITY_LABELS[i.severity]}</Badge></td>
                      <td className="table-cell"><Badge className={INCIDENT_STATUS_CLASSES[i.status]}>{INCIDENT_STATUS_LABELS[i.status]}</Badge></td>
                      <td className="table-cell whitespace-nowrap text-xs text-ink-secondary">{profileName(data, i.assigned_to)}</td>
                      <td className="table-cell"><SyncBadge status={ref?.sync_status} error={ref?.error_message} lastSyncedAt={ref?.last_synced_at} /></td>
                      <td className="table-cell text-right">
                        <button
                          type="button"
                          className="btn-ghost px-2 py-1 text-xs text-violet hover:bg-violet-bg"
                          title="Run AI Investigation — Hindsight Recall"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (canWrite) navigate(`/investigate?incident=${i.id}&autorun=1`);
                          }}
                          disabled={!canWrite}
                        >
                          <Sparkles className="h-3.5 w-3.5" /> Investigate
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-3">
              <p className="text-xs text-ink-secondary">Page {safePage} of {totalPages}</p>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>
                  <ArrowLeft className="h-3.5 w-3.5" /> Previous
                </button>
                <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>
                  Next <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </Card>
      )}

      <NewIncidentModal open={newOpen} onClose={() => setNewOpen(false)} onCreated={(inc) => setSelectedId(inc.id)} />

      {selected && <IncidentDetailModal incident={selected} onClose={closeDetail} onChanged={refresh} />}
    </div>
  );
}
