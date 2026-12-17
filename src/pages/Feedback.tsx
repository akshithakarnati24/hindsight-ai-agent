import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CloudUpload,
  FilterX,
  Link2,
  MessageSquareText,
  Plus,
  Search,
  Sparkles,
  Unlink,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace, memoryRefFor, productName } from '../lib/workspace';
import { useToast } from '../lib/toast';
import {
  CATEGORIES,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_CLASSES,
  FEEDBACK_STATUS_LABELS,
  SEVERITIES,
  SEVERITY_CLASSES,
  SEVERITY_LABELS,
} from '../lib/constants';
import { formatDate, excerpt } from '../lib/utils';
import {
  createFeedback,
  errorText,
  linkFeedbackToIncident,
  logActivity,
  retentionFeedback,
  retainInHindsight,
  unlinkFeedbackFromIncident,
} from '../lib/actions';
import type { Feedback, FeedbackStatus, Severity } from '../lib/types';
import { repo } from '../lib/repo';
import { Alert, Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, SyncBadge } from '../components/ui';
import { NewIncidentModal } from '../components/IncidentForm';

const PAGE_SIZE = 8;

function NewFeedbackModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (f: Feedback) => void }) {
  const { profile } = useAuth();
  const { data, refresh } = useWorkspace();
  const { toast } = useToast();
  const [productId, setProductId] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [severity, setSeverity] = useState<Severity>('high');
  const [osVersion, setOsVersion] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const first = data.products[0];
    setProductId(first?.id ?? '');
    setOsVersion(first?.current_os_version ?? '');
    setCustomerRef(`CUST-${Math.floor(1500 + Math.random() * 500)}`);
    setCategory(CATEGORIES[0]);
    setSeverity('high');
    setDescription('');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!profile) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!productId) return setError('Select a product.');
    if (!customerRef.trim()) return setError('Enter a customer reference.');
    if (!osVersion.trim()) return setError('Enter the operating-system version.');
    if (description.trim().length < 10) return setError('Describe the complaint with at least 10 characters.');
    setSaving(true);
    setError(null);
    try {
      const { feedback, retention } = await createFeedback(profile, {
        product_id: productId,
        customer_ref: customerRef,
        category,
        severity,
        os_version: osVersion,
        description,
      });
      toast('success', 'Feedback saved', `${feedback.customer_ref} is stored in the database.`);
      const rt = retentionFeedback(retention);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
      onCreated?.(feedback);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New customer feedback"
      description="Saved in structured storage first. Then CONNECT AI sends it to Hindsight with the Retain operation."
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="new-feedback-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <Plus className="h-4 w-4" />}
            {saving ? 'Saving…' : 'Save feedback'}
          </button>
        </>
      }
    >
      <form id="new-feedback-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Product" htmlFor="fb-product" required>
            <select
              id="fb-product"
              className="input"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                const p = data.products.find((x) => x.id === e.target.value);
                if (p?.current_os_version) setOsVersion(p.current_os_version);
              }}
            >
              <option value="">Select a product…</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>{p.model_name}</option>
              ))}
            </select>
          </Field>
          <Field label="Customer reference" htmlFor="fb-ref" required>
            <input id="fb-ref" className="input" value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} placeholder="e.g. CUST-1477" maxLength={60} />
          </Field>
          <Field label="Issue category" htmlFor="fb-category" required>
            <select id="fb-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Severity" htmlFor="fb-severity" required>
            <select id="fb-severity" className="input" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Operating-system version" htmlFor="fb-os" required hint="Use the version the customer reported, e.g. v4.1.2.">
            <input id="fb-os" className="input" value={osVersion} onChange={(e) => setOsVersion(e.target.value)} placeholder="v4.1.2" />
          </Field>
          <Field label="Complaint description" htmlFor="fb-desc" required className="sm:col-span-2">
            <textarea
              id="fb-desc"
              className="input min-h-[110px]"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what the customer reported…"
              maxLength={4000}
            />
          </Field>
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">
          Example for the live demo: “Nova X1 Pro becomes unusually hot while fast charging after extended use.” OS version v4.1.2.
        </p>
      </form>
    </Modal>
  );
}

export default function FeedbackPage() {
  const { profile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [newOpen, setNewOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [incidentSource, setIncidentSource] = useState<Feedback | null>(null);
  const [linkIncidentId, setLinkIncidentId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const openParam = params.get('open');
  useEffect(() => {
    if (openParam && data.feedback.some((f) => f.id === openParam)) {
      setSelectedId(openParam);
    }
  }, [openParam, data.feedback]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, productFilter, severityFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.feedback
      .filter((f) => {
        if (statusFilter !== 'all' && f.status !== statusFilter) return false;
        if (productFilter !== 'all' && f.product_id !== productFilter) return false;
        if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
        if (q && !`${f.customer_ref} ${f.description} ${f.category} ${f.os_version ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [data.feedback, search, statusFilter, productFilter, severityFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selected = selectedId ? data.feedback.find((f) => f.id === selectedId) ?? null : null;
  const selectedLinks = selected ? data.links.filter((l) => l.feedback_id === selected.id).map((l) => data.incidents.find((i) => i.id === l.incident_id)).filter(Boolean) : [];
  const linkableIncidents = data.incidents.filter((i) => !selectedLinks.some((li) => li!.id === i.id));
  const filtersActive = search.trim() !== '' || statusFilter !== 'all' || productFilter !== 'all' || severityFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setProductFilter('all');
    setSeverityFilter('all');
  };

  const closeDetail = () => {
    setSelectedId(null);
    setActionError(null);
    setLinkIncidentId('');
    if (params.get('open')) {
      params.delete('open');
      setParams(params, { replace: true });
    }
  };

  const changeStatus = async (next: FeedbackStatus) => {
    if (!selected || !profile || !canWrite) return;
    setBusy('status');
    setActionError(null);
    try {
      await repo.update('feedback', selected.id, { status: next });
      await logActivity(profile, 'feedback.updated', 'feedback', selected.id, { ref: selected.customer_ref, title: `Status changed to ${FEEDBACK_STATUS_LABELS[next]}` });
      toast('success', 'Feedback status updated', `${selected.customer_ref} is now "${FEEDBACK_STATUS_LABELS[next]}".`);
      await refresh();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const retain = async () => {
    if (!selected) return;
    setBusy('retain');
    setActionError(null);
    try {
      const result = await retainInHindsight('feedback', selected.id);
      const rt = retentionFeedback(result);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const linkIncident = async () => {
    if (!selected || !profile || !linkIncidentId) return;
    const incident = data.incidents.find((i) => i.id === linkIncidentId);
    if (!incident) return;
    setBusy('link');
    setActionError(null);
    try {
      const { retention } = await linkFeedbackToIncident(profile, incident, selected);
      const rt = retentionFeedback(retention);
      toast('success', 'Feedback linked', `${selected.customer_ref} is now linked to ${incident.incident_code}.`);
      toast(rt.tone, rt.title, rt.description);
      setLinkIncidentId('');
      await refresh();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const unlink = async (incidentId: string) => {
    if (!selected || !profile) return;
    const incident = data.incidents.find((i) => i.id === incidentId);
    if (!incident) return;
    if (!window.confirm(`Unlink feedback ${selected.customer_ref} from ${incident.incident_code}?`)) return;
    setBusy('unlink');
    setActionError(null);
    try {
      await unlinkFeedbackFromIncident(profile, incident, selected);
      toast('success', 'Feedback unlinked', `${selected.customer_ref} was removed from ${incident.incident_code}.`);
      await refresh();
    } catch (err) {
      setActionError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading feedback…</div>;

  return (
    <div>
      <PageHeader
        icon={MessageSquareText}
        title="Customer Feedback Intelligence"
        description="Capture complaints, track them to incidents, and retain each experience in Hindsight so it is never lost."
        actions={
          <button type="button" className="btn-primary" onClick={() => setNewOpen(true)} disabled={!canWrite} title={!canWrite ? 'Viewers cannot create feedback.' : undefined}>
            <Plus className="h-4 w-4" /> New feedback
          </button>
        }
      />

      {!canWrite && (
        <div className="mb-4">
          <Alert tone="info">You are signed in as a viewer. You can read feedback, but cannot create or change records.</Alert>
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              className="input pl-9"
              placeholder="Search customer reference, complaint, category or OS…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search feedback"
            />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:w-auto">
            <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              {FEEDBACK_STATUSES.map((s) => (
                <option key={s} value={s}>{FEEDBACK_STATUS_LABELS[s]}</option>
              ))}
            </select>
            <select className="input" value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Filter by product">
              <option value="all">All products</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>{p.model_name}</option>
              ))}
            </select>
            <select className="input" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} aria-label="Filter by severity">
              <option value="all">All severities</option>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
              ))}
            </select>
          </div>
          {filtersActive && (
            <button type="button" className="btn-ghost shrink-0" onClick={clearFilters}>
              <FilterX className="h-4 w-4" /> Clear
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-ink-muted" aria-live="polite">
          Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} feedback records
          {filtersActive ? ' (filtered)' : ''}.
        </p>
      </Card>

      {visible.length === 0 ? (
        <EmptyState
          icon={MessageSquareText}
          title={filtersActive ? 'No feedback matches these filters' : 'No feedback yet'}
          description={filtersActive ? 'Try a different search or clear the filters.' : 'Record the first customer complaint to start organizational memory.'}
          action={filtersActive ? <button type="button" className="btn-secondary" onClick={clearFilters}>Clear filters</button> : canWrite ? <button type="button" className="btn-primary" onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" /> New feedback</button> : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-line">
              <thead className="bg-slate-50">
                <tr>
                  <th className="table-head">Customer / complaint</th>
                  <th className="table-head">Product &amp; OS</th>
                  <th className="table-head">Category</th>
                  <th className="table-head">Severity</th>
                  <th className="table-head">Status</th>
                  <th className="table-head">Hindsight</th>
                  <th className="table-head">Received</th>
                  <th className="table-head sr-only">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-white">
                {visible.map((f) => {
                  const ref = memoryRefFor(data, 'feedback', f.id);
                  return (
                    <tr key={f.id} onClick={() => setSelectedId(f.id)} className="cursor-pointer transition-colors hover:bg-slate-50/80">
                      <td className="table-cell max-w-[22rem]">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-primary">{f.customer_ref}</span>
                          {f.is_demo && <Badge className="bg-violet-bg text-violet">Sample</Badge>}
                        </div>
                        <p className="mt-0.5 text-xs text-ink-secondary">{excerpt(f.description, 100)}</p>
                      </td>
                      <td className="table-cell whitespace-nowrap">
                        <p className="text-sm font-medium text-ink">{productName(data, f.product_id)}</p>
                        <p className="text-xs text-ink-muted">{f.os_version ?? '—'}</p>
                      </td>
                      <td className="table-cell text-xs text-ink-secondary">{f.category}</td>
                      <td className="table-cell"><Badge className={SEVERITY_CLASSES[f.severity]}>{SEVERITY_LABELS[f.severity]}</Badge></td>
                      <td className="table-cell"><Badge className={FEEDBACK_STATUS_CLASSES[f.status]}>{FEEDBACK_STATUS_LABELS[f.status]}</Badge></td>
                      <td className="table-cell"><SyncBadge status={ref?.sync_status} error={ref?.error_message} lastSyncedAt={ref?.last_synced_at} /></td>
                      <td className="table-cell whitespace-nowrap text-xs text-ink-secondary">{formatDate(f.created_at)}</td>
                      <td className="table-cell text-right">
                        <button type="button" className="btn-ghost px-2 py-1 text-xs" onClick={(e) => { e.stopPropagation(); setSelectedId(f.id); }}>
                          View <ArrowRight className="h-3.5 w-3.5" />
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

      <NewFeedbackModal open={newOpen} onClose={() => setNewOpen(false)} />

      {/* Feedback detail */}
      <Modal
        open={!!selected}
        onClose={closeDetail}
        title={selected ? `Feedback ${selected.customer_ref}` : 'Feedback'}
        description={selected ? `Received ${formatDate(selected.created_at, true)} · ${productName(data, selected.product_id)} · OS ${selected.os_version ?? 'unknown'}` : undefined}
        size="lg"
        footer={
          selected && (
            <>
              <button type="button" className="btn-secondary" onClick={closeDetail}>Close</button>
              {canWrite && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => {
                    const current = selected;
                    closeDetail();
                    setIncidentSource(current);
                  }}
                >
                  <Sparkles className="h-4 w-4" /> Create incident from feedback
                </button>
              )}
              <button type="button" className="btn-primary" onClick={() => void retain()} disabled={!canWrite || busy === 'retain'} title={!canWrite ? 'Viewers cannot retain memories.' : undefined}>
                {busy === 'retain' ? <Spinner /> : <CloudUpload className="h-4 w-4" />}
                {busy === 'retain' ? 'Retaining…' : 'Retain in Hindsight'}
              </button>
            </>
          )
        }
      >
        {selected && (
          <div className="space-y-5">
            {actionError && <Alert tone="error">{actionError}</Alert>}
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={SEVERITY_CLASSES[selected.severity]}>{SEVERITY_LABELS[selected.severity]}</Badge>
              <Badge className={FEEDBACK_STATUS_CLASSES[selected.status]}>{FEEDBACK_STATUS_LABELS[selected.status]}</Badge>
              <Badge className="bg-slate-100 text-slate-600">{selected.category}</Badge>
              {selected.is_demo && <Badge className="bg-violet-bg text-violet">Sample Data</Badge>}
              <SyncBadge status={memoryRefFor(data, 'feedback', selected.id)?.sync_status} error={memoryRefFor(data, 'feedback', selected.id)?.error_message} lastSyncedAt={memoryRefFor(data, 'feedback', selected.id)?.last_synced_at} />
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Complaint</p>
              <p className="mt-1.5 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-ink">{selected.description}</p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-line p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Product</p>
                <p className="mt-1 text-sm font-medium text-ink">{productName(data, selected.product_id)}</p>
                <p className="text-xs text-ink-secondary">OS {selected.os_version ?? '—'}</p>
              </div>
              <div className="rounded-xl border border-line p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Update status</p>
                {canWrite ? (
                  <select
                    className="input mt-1.5 py-1.5 text-xs"
                    value={selected.status}
                    disabled={busy === 'status'}
                    onChange={(e) => void changeStatus(e.target.value as FeedbackStatus)}
                    aria-label="Change feedback status"
                  >
                    {FEEDBACK_STATUSES.map((s) => (
                      <option key={s} value={s}>{FEEDBACK_STATUS_LABELS[s]}</option>
                    ))}
                  </select>
                ) : (
                  <p className="mt-1 text-sm text-ink">{FEEDBACK_STATUS_LABELS[selected.status]}</p>
                )}
              </div>
            </div>

            {memoryRefFor(data, 'feedback', selected.id)?.sync_status === 'failed' && (
              <Alert tone="warning" title="Hindsight retain failed">
                {memoryRefFor(data, 'feedback', selected.id)?.error_message ?? 'The memory was not stored.'} The record is safe in the database. Use “Retain in Hindsight” to retry.
              </Alert>
            )}

            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Linked incidents</p>
                <Link2 className="h-3.5 w-3.5 text-ink-muted" />
              </div>
              {selectedLinks.length === 0 ? (
                <p className="mt-2 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">Not linked to an incident yet.</p>
              ) : (
                <ul className="mt-2 space-y-2">
                  {selectedLinks.map((inc) =>
                    inc ? (
                      <li key={inc.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{inc.incident_code} — {inc.title}</p>
                          <p className="text-xs text-ink-muted">{inc.category} · {inc.status.replace('_', ' ')}</p>
                        </div>
                        {canWrite && (
                          <button type="button" className="btn-ghost px-2 py-1 text-xs text-critical hover:bg-red-50" onClick={() => void unlink(inc.id)} disabled={busy === 'unlink'}>
                            <Unlink className="h-3.5 w-3.5" /> Unlink
                          </button>
                        )}
                      </li>
                    ) : null,
                  )}
                </ul>
              )}
              {canWrite && linkableIncidents.length > 0 && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <select className="input min-w-0 flex-1" value={linkIncidentId} onChange={(e) => setLinkIncidentId(e.target.value)} aria-label="Select incident to link">
                    <option value="">Select an existing incident…</option>
                    {linkableIncidents.map((i) => (
                      <option key={i.id} value={i.id}>{i.incident_code} — {i.title}</option>
                    ))}
                  </select>
                  <button type="button" className="btn-secondary shrink-0" onClick={() => void linkIncident()} disabled={!linkIncidentId || busy === 'link'}>
                    {busy === 'link' ? <Spinner /> : <Link2 className="h-4 w-4" />} Link to incident
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      <NewIncidentModal
        open={!!incidentSource}
        onClose={() => setIncidentSource(null)}
        sourceFeedback={incidentSource}
        initial={
          incidentSource
            ? {
                title: `${incidentSource.category} — ${productName(data, incidentSource.product_id)}`,
                description: incidentSource.description,
                product_id: incidentSource.product_id ?? undefined,
                category: incidentSource.category,
                os_version: incidentSource.os_version ?? undefined,
                severity: incidentSource.severity,
              }
            : undefined
        }
      />
    </div>
  );
}
