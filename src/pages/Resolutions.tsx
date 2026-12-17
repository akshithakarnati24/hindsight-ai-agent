import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  CloudUpload,
  FilterX,
  Plus,
  RotateCw,
  Search,
  ShieldQuestion,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace, memoryRefFor, productName, profileName } from '../lib/workspace';
import { useToast } from '../lib/toast';
import { EFFECTIVENESS_CLASSES, EFFECTIVENESS_LABELS, EFFECTIVENESS_STATUSES } from '../lib/constants';
import { formatDate } from '../lib/utils';
import { errorText, logActivity, retentionFeedback, retainInHindsight } from '../lib/actions';
import { repo } from '../lib/repo';
import type { EffectivenessStatus, Resolution } from '../lib/types';
import { Alert, Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, SyncBadge } from '../components/ui';

function NewResolutionModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth();
  const { data, refresh } = useWorkspace();
  const { toast } = useToast();
  const [incidentId, setIncidentId] = useState('');
  const [title, setTitle] = useState('');
  const [rootCause, setRootCause] = useState('');
  const [corrective, setCorrective] = useState('');
  const [preventive, setPreventive] = useState('');
  const [status, setStatus] = useState<EffectivenessStatus>('unverified');
  const [reuseCount, setReuseCount] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setIncidentId('');
    setTitle('');
    setRootCause('');
    setCorrective('');
    setPreventive('');
    setStatus('unverified');
    setReuseCount('0');
    setError(null);
  }, [open]);

  if (!profile) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!incidentId) return setError('Select the incident this resolution belongs to.');
    if (!title.trim() || !rootCause.trim() || !corrective.trim() || !preventive.trim()) return setError('Title, root cause, corrective action and preventive action are required.');
    const reuse = Number(reuseCount);
    if (!Number.isFinite(reuse) || reuse < 0 || !Number.isInteger(reuse)) return setError('Reuse count must be a whole number, 0 or higher.');
    setSaving(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const verified = status === 'verified';
      const resolution = await repo.insert<Resolution>('resolutions', {
        organization_id: profile.organization_id,
        incident_id: incidentId,
        title: title.trim(),
        root_cause_summary: rootCause.trim(),
        corrective_action: corrective.trim(),
        preventive_action: preventive.trim(),
        effectiveness_status: status,
        reuse_count: reuse,
        approved_by: verified ? profile.id : null,
        approved_at: verified ? now : null,
        is_demo: false,
      });
      const incident = data.incidents.find((i) => i.id === incidentId);
      if (verified && incident) {
        await repo.update('incidents', incident.id, {
          verified_root_cause: rootCause.trim(),
          status: incident.status === 'closed' ? 'closed' : 'resolved',
          resolved_at: incident.resolved_at ?? now,
        });
      }
      await logActivity(profile, verified ? 'resolution.verified' : 'resolution.created', 'resolution', resolution.id, {
        code: incident?.incident_code,
        title: resolution.title,
        effectiveness_status: status,
      });
      toast('success', verified ? 'Verified resolution saved' : 'Resolution saved', verified ? 'The incident is marked resolved with this verified root cause.' : 'Marked unverified until an investigator confirms it.');
      const retention = await retainInHindsight('resolution', resolution.id);
      const rt = retentionFeedback(retention);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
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
      title="Add resolution"
      description="Use Verified only after the fix has been checked. Verified resolutions can be reused and are retained in Hindsight."
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="new-resolution-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <Plus className="h-4 w-4" />} {saving ? 'Saving…' : 'Save resolution'}
          </button>
        </>
      }
    >
      <form id="new-resolution-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Incident" htmlFor="res-incident" required>
            <select id="res-incident" className="input" value={incidentId} onChange={(e) => setIncidentId(e.target.value)}>
              <option value="">Select an incident…</option>
              {data.incidents.map((i) => (
                <option key={i.id} value={i.id}>{i.incident_code} — {i.title}</option>
              ))}
            </select>
          </Field>
          <Field label="Effectiveness status" htmlFor="res-status" required>
            <select id="res-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as EffectivenessStatus)}>
              {EFFECTIVENESS_STATUSES.map((s) => (
                <option key={s} value={s}>{EFFECTIVENESS_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Title" htmlFor="res-title" required className="sm:col-span-2">
            <input id="res-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Short name of the fix" />
          </Field>
          <Field label="Root cause summary" htmlFor="res-root" required className="sm:col-span-2">
            <textarea id="res-root" className="input min-h-[70px]" value={rootCause} onChange={(e) => setRootCause(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="Corrective action" htmlFor="res-corrective" required className="sm:col-span-2">
            <textarea id="res-corrective" className="input min-h-[70px]" value={corrective} onChange={(e) => setCorrective(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="Preventive action" htmlFor="res-preventive" required className="sm:col-span-2">
            <textarea id="res-preventive" className="input min-h-[70px]" value={preventive} onChange={(e) => setPreventive(e.target.value)} maxLength={2000} />
          </Field>
          <Field label="Reuse count" htmlFor="res-reuse" hint="How many times this resolution has been reused.">
            <input id="res-reuse" type="number" min={0} className="input" value={reuseCount} onChange={(e) => setReuseCount(e.target.value)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

export default function ResolutionsPage() {
  const { profile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [newOpen, setNewOpen] = useState(false);
  const [retainingId, setRetainingId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(params.get('open'));

  useEffect(() => {
    const open = params.get('open');
    if (open) setHighlightId(open);
  }, [params]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.resolutions
      .filter((r) => {
        if (statusFilter !== 'all' && r.effectiveness_status !== statusFilter) return false;
        const inc = data.incidents.find((i) => i.id === r.incident_id);
        if (productFilter !== 'all' && inc?.product_id !== productFilter) return false;
        if (q && !`${r.title} ${r.root_cause_summary} ${r.corrective_action} ${r.preventive_action} ${inc?.incident_code ?? ''} ${inc?.title ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [data.resolutions, data.incidents, search, statusFilter, productFilter]);

  const filtersActive = search.trim() !== '' || statusFilter !== 'all' || productFilter !== 'all';
  const counts = {
    all: data.resolutions.length,
    verified: data.resolutions.filter((r) => r.effectiveness_status === 'verified').length,
    unverified: data.resolutions.filter((r) => r.effectiveness_status === 'unverified').length,
    deprecated: data.resolutions.filter((r) => r.effectiveness_status === 'deprecated').length,
  };

  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setProductFilter('all');
  };

  const retainResolution = async (resolution: Resolution) => {
    setRetainingId(resolution.id);
    try {
      const result = await retainInHindsight('resolution', resolution.id);
      const rt = retentionFeedback(result);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
    } finally {
      setRetainingId(null);
    }
  };

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading resolutions…</div>;

  return (
    <div>
      <PageHeader
        icon={BookOpenCheck}
        title="Resolution Knowledge Base"
        description="Verified fixes and unverified recommendations. Verified resolutions are human-approved findings and the core of CONNECT AI's learning loop."
        actions={
          <button type="button" className="btn-primary" onClick={() => setNewOpen(true)} disabled={!canWrite} title={!canWrite ? 'Viewers cannot add resolutions.' : undefined}>
            <Plus className="h-4 w-4" /> Add resolution
          </button>
        }
      />

      {!canWrite && (
        <div className="mb-4"><Alert tone="info">You are signed in as a viewer. You can read resolutions, but cannot add or retain them.</Alert></div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { key: 'all', label: 'All resolutions', value: counts.all, cls: 'bg-slate-100 text-slate-600', active: statusFilter === 'all' },
          { key: 'verified', label: 'Verified', value: counts.verified, cls: EFFECTIVENESS_CLASSES.verified, active: statusFilter === 'verified' },
          { key: 'unverified', label: 'Unverified', value: counts.unverified, cls: EFFECTIVENESS_CLASSES.unverified, active: statusFilter === 'unverified' },
          { key: 'deprecated', label: 'Deprecated', value: counts.deprecated, cls: EFFECTIVENESS_CLASSES.deprecated, active: statusFilter === 'deprecated' },
        ].map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setStatusFilter(s.key)}
            className={`rounded-2xl border bg-white p-4 text-left transition-colors ${statusFilter === s.key ? 'border-primary ring-2 ring-primary/15' : 'border-line hover:border-primary/30'}`}
            aria-pressed={statusFilter === s.key}
          >
            <span className={`badge ${s.cls}`}>{s.label}</span>
            <p className="mt-2 text-2xl font-bold tabular-nums text-ink">{s.value}</p>
          </button>
        ))}
      </div>

      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input type="search" className="input pl-9" placeholder="Search resolution title, root cause, action or incident code…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search resolutions" />
          </div>
          <select className="input sm:w-56" value={productFilter} onChange={(e) => setProductFilter(e.target.value)} aria-label="Filter resolutions by product">
            <option value="all">All products</option>
            {data.products.map((p) => (
              <option key={p.id} value={p.id}>{p.model_name}</option>
            ))}
          </select>
          {filtersActive && <button type="button" className="btn-ghost shrink-0" onClick={clearFilters}><FilterX className="h-4 w-4" /> Clear</button>}
        </div>
        <p className="mt-2 text-xs text-ink-muted">Showing {filtered.length} of {data.resolutions.length} resolutions.</p>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={BookOpenCheck}
          title={filtersActive ? 'No resolutions match these filters' : 'No resolutions yet'}
          description={filtersActive ? 'Try another search or clear the filters.' : 'Verify a resolution from an AI investigation to add a human-approved finding.'}
          action={filtersActive ? <button type="button" className="btn-secondary" onClick={clearFilters}>Clear filters</button> : <Link to="/investigate" className="btn-primary">Open AI Investigation</Link>}
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((r) => {
            const inc = data.incidents.find((i) => i.id === r.incident_id);
            const ref = memoryRefFor(data, 'resolution', r.id);
            const related = inc
              ? data.incidents.filter((i) => i.id !== inc.id && (i.product_id === inc.product_id || i.category === inc.category)).slice(0, 4)
              : [];
            const isHighlighted = highlightId === r.id;
            return (
              <Card key={r.id} className={`p-5 ${isHighlighted ? 'ring-2 ring-primary/30' : ''}`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={EFFECTIVENESS_CLASSES[r.effectiveness_status]}>
                        {r.effectiveness_status === 'verified' ? <CheckCircle2 className="h-3 w-3" /> : <ShieldQuestion className="h-3 w-3" />}
                        {EFFECTIVENESS_LABELS[r.effectiveness_status]}
                      </Badge>
                      {r.is_demo && <Badge className="bg-violet-bg text-violet">Sample Data</Badge>}
                      {r.effectiveness_status === 'verified' && <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15">Human-approved finding</Badge>}
                      <SyncBadge status={ref?.sync_status} error={ref?.error_message} lastSyncedAt={ref?.last_synced_at} />
                    </div>
                    <h2 className="mt-2 text-base font-semibold text-ink">{r.title}</h2>
                    {inc && (
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Incident: <Link to={`/incidents?open=${inc.id}`} className="font-mono font-semibold text-primary hover:underline">{inc.incident_code}</Link> — {inc.title} · {productName(data, inc.product_id)}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {inc && (
                      <Link to={`/investigate?incident=${inc.id}`} className="btn-secondary px-2.5 py-1.5 text-xs">
                        <ArrowRight className="h-3.5 w-3.5" /> Related investigation
                      </Link>
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        className="btn-secondary px-2.5 py-1.5 text-xs"
                        onClick={() => void retainResolution(r)}
                        disabled={retainingId === r.id}
                        title={ref?.sync_status === 'synced' ? 'Retain again (replaces the Hindsight document)' : 'Retain this resolution in Hindsight'}
                      >
                        {retainingId === r.id ? <Spinner /> : ref?.sync_status === 'synced' ? <RotateCw className="h-3.5 w-3.5" /> : <CloudUpload className="h-3.5 w-3.5" />}
                        {ref?.sync_status === 'synced' ? 'Retain again' : 'Retain in Hindsight'}
                      </button>
                    )}
                  </div>
                </div>

                {ref?.sync_status === 'failed' && (
                  <Alert tone="warning" className="mt-3" title="Not stored in Hindsight yet">
                    {ref.error_message ?? 'The retain call failed.'} The resolution is saved in the database. Use “Retain in Hindsight” to retry.
                  </Alert>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
                  <div className="rounded-xl bg-slate-50 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Root cause</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink">{r.root_cause_summary}</p>
                  </div>
                  <div className="rounded-xl bg-primary-50/50 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">Corrective action</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink">{r.corrective_action}</p>
                  </div>
                  <div className="rounded-xl bg-violet-bg/70 p-3.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-violet">Preventive action</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink">{r.preventive_action}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-line pt-3 text-xs text-ink-secondary">
                  <span>
                    {r.effectiveness_status === 'verified' ? (
                      <>Approved by <span className="font-semibold text-ink">{profileName(data, r.approved_by)}</span>{r.approved_at ? ` on ${formatDate(r.approved_at, true)}` : ''}</>
                    ) : (
                      <>Not approved yet{r.effectiveness_status === 'deprecated' ? ' — this resolution is deprecated' : ' — treat as an unverified recommendation'}</>
                    )}
                  </span>
                  <span>Reuse count: <span className="font-semibold tabular-nums text-ink">{r.reuse_count}</span></span>
                  {related.length > 0 && (
                    <span className="flex flex-wrap items-center gap-1.5">
                      Related incidents:
                      {related.map((ri) => (
                        <Link key={ri.id} to={`/investigate?incident=${ri.id}`} className="font-mono text-[11px] font-semibold text-primary hover:underline">{ri.incident_code}</Link>
                      ))}
                    </span>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <NewResolutionModal open={newOpen} onClose={() => setNewOpen(false)} />
    </div>
  );
}
