import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  CloudUpload,
  FlaskConical,
  History,
  Lightbulb,
  ListChecks,
  PencilLine,
  Play,
  RotateCw,
  Sparkles,
  Target,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { productName, profileName, useWorkspace } from '../lib/workspace';
import { useToast } from '../lib/toast';
import {
  BASIS_CLASSES,
  BASIS_LABELS,
  DECISION_CLASSES,
  DECISION_LABELS,
  EFFECTIVENESS_CLASSES,
  EFFECTIVENESS_LABELS,
  EVIDENCE_SOURCE_LABELS,
  HINDSIGHT_MODE_LABELS,
  INCIDENT_STATUS_CLASSES,
  INCIDENT_STATUS_LABELS,
  SEVERITY_CLASSES,
  SEVERITY_LABELS,
} from '../lib/constants';
import { excerpt, formatDate } from '../lib/utils';
import {
  errorText,
  logActivity,
  retentionFeedback,
  retainInHindsight,
  verifyAndRetainResolution,
} from '../lib/actions';
import { repo } from '../lib/repo';
import type {
  EvidenceTraceItem,
  Hypothesis,
  Incident,
  Investigation,
  InvestigationRpcResult,
  RecallMemory,
  RpcError,
} from '../lib/types';
import { Alert, Badge, Card, EmptyState, Field, PageHeader, Spinner, SyncBadge } from '../components/ui';

interface RunError {
  error: RpcError;
  stage?: string;
  recalledMemories?: RecallMemory[];
  hindsightMode?: string;
  degradedReason?: string | null;
}

function SectionTitle({ icon: Icon, title, subtitle, tone = 'slate' }: { icon: ComponentType<{ className?: string }>; title: string; subtitle?: string; tone?: 'slate' | 'green' | 'violet' | 'blue' | 'amber' }) {
  const tones = {
    slate: 'bg-slate-100 text-ink-secondary',
    green: 'bg-emerald-50 text-resolved',
    violet: 'bg-violet-bg text-violet',
    blue: 'bg-primary-50 text-primary',
    amber: 'bg-amber-50 text-high',
  };
  return (
    <div className="mb-3 flex items-start gap-3">
      <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tones[tone]}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">{subtitle}</p>}
      </div>
    </div>
  );
}

function MemoryCard({ memory, index }: { memory: RecallMemory; index: number }) {
  const score = memory.scores?.final;
  return (
    <li className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Hindsight memory {index + 1}</Badge>
        {memory.type && <Badge className="bg-white text-ink-secondary ring-1 ring-inset ring-line">{memory.type}</Badge>}
        {typeof score === 'number' && (
          <Badge className="bg-white text-ink-secondary ring-1 ring-inset ring-line" title="Final relevance score returned by Hindsight. Not calculated by CONNECT AI.">
            relevance {score.toFixed(3)}
          </Badge>
        )}
        {memory.mentioned_at && <span className="text-[11px] text-ink-muted">mentioned {formatDate(memory.mentioned_at)}</span>}
      </div>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-ink">{memory.text}</p>
      <dl className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-1 border-t border-emerald-200/60 pt-2 text-[11px] text-ink-secondary sm:grid-cols-2">
        <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Memory ID:</dt><dd className="truncate font-mono">{memory.id}</dd></div>
        {memory.context && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Context:</dt><dd className="truncate" title={memory.context}>{memory.context}</dd></div>}
        {memory.document_id && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Document:</dt><dd className="truncate font-mono">{memory.document_id}</dd></div>}
        {memory.tags && memory.tags.length > 0 && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Tags:</dt><dd className="truncate">{memory.tags.join(', ')}</dd></div>}
        {memory.entities && memory.entities.length > 0 && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Entities:</dt><dd className="truncate">{memory.entities.join(', ')}</dd></div>}
        {memory.proof_count != null && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Proof count:</dt><dd>{memory.proof_count}</dd></div>}
      </dl>
    </li>
  );
}

function BasisBadge({ hypothesis }: { hypothesis: Hypothesis }) {
  return (
    <span className={`badge ${BASIS_CLASSES[hypothesis.basis] ?? BASIS_CLASSES.ai_hypothesis}`}>
      {hypothesis.basis === 'historical_evidence' ? <CheckCircle2 className="h-3 w-3" /> : hypothesis.basis === 'ai_hypothesis' ? <Lightbulb className="h-3 w-3" /> : <FlaskConical className="h-3 w-3" />}
      {BASIS_LABELS[hypothesis.basis] ?? hypothesis.basis}
    </span>
  );
}

function EvidenceTraceRow({ item }: { item: EvidenceTraceItem }) {
  const sourceClass =
    item.source === 'hindsight_memory' || item.source === 'incident_record' || item.source === 'resolution_record'
      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15'
      : item.source === 'ai_inference'
        ? 'bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-600/15'
        : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20';
  return (
    <tr className="align-top">
      <td className="px-3 py-2.5 text-sm text-ink">{item.claim}</td>
      <td className="px-3 py-2.5"><Badge className={sourceClass}>{EVIDENCE_SOURCE_LABELS[item.source] ?? item.source}</Badge></td>
      <td className="px-3 py-2.5 font-mono text-[11px] text-ink-secondary break-words">{item.reference || '—'}</td>
      <td className="px-3 py-2.5 text-xs leading-relaxed text-ink-secondary">{item.quote || '—'}</td>
    </tr>
  );
}

export default function InvestigatePage() {
  const { profile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [incidentId, setIncidentId] = useState('');
  const [activeInvId, setActiveInvId] = useState<string | null>(null);
  const [running, setRunning] = useState<null | 'recall' | 'degraded'>(null);
  const [runError, setRunError] = useState<RunError | null>(null);
  const [notes, setNotes] = useState('');
  const [decisionBusy, setDecisionBusy] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedResolutionId, setVerifiedResolutionId] = useState<string | null>(null);
  const [retainingResolution, setRetainingResolution] = useState(false);
  const [draft, setDraft] = useState({ title: '', root_cause_summary: '', corrective_action: '', preventive_action: '' });
  const autorunRef = useRef(false);

  // Initial selection from URL (?incident=...&investigation=...).
  useEffect(() => {
    const p = params.get('incident');
    if (!p || incidentId) return;
    if (!data.incidents.some((i) => i.id === p)) return;
    const invs = data.investigations.filter((i) => i.incident_id === p).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const wanted = invs.find((i) => i.id === params.get('investigation')) ?? invs[0];
    setIncidentId(p);
    setActiveInvId(wanted?.id ?? null);
  }, [params, data.incidents, data.investigations, incidentId]);

  const incident = useMemo(() => data.incidents.find((i) => i.id === incidentId) ?? null, [data.incidents, incidentId]);
  const product = useMemo(() => data.products.find((p) => p.id === incident?.product_id) ?? null, [data.products, incident]);
  const incidentInvestigations = useMemo(
    () => data.investigations.filter((i) => i.incident_id === incidentId).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [data.investigations, incidentId],
  );
  const activeInv: Investigation | null = useMemo(
    () => incidentInvestigations.find((i) => i.id === activeInvId) ?? incidentInvestigations[0] ?? null,
    [incidentInvestigations, activeInvId],
  );

  const relatedIncidents = useMemo(() => {
    if (!incident) return [];
    return data.incidents
      .filter((i) => i.id !== incident.id && (i.product_id === incident.product_id || i.category === incident.category))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 5);
  }, [data.incidents, incident]);

  const linkedFeedback = useMemo(() => {
    if (!incident) return [];
    return data.links.filter((l) => l.incident_id === incident.id).map((l) => data.feedback.find((f) => f.id === l.feedback_id)).filter(Boolean);
  }, [data.links, data.feedback, incident]);

  const existingResolutions = useMemo(
    () => data.resolutions.filter((r) => r.incident_id === incidentId),
    [data.resolutions, incidentId],
  );

  const patterns = useMemo(() => {
    if (!incident) return [];
    const out: Array<{ label: string; count: number; detail: string }> = [];
    const productLabel = product?.model_name ?? 'This product';
    const sameCombo = data.incidents.filter((i) => i.product_id === incident.product_id && i.category === incident.category);
    const comboFeedback = data.feedback.filter((f) => f.product_id === incident.product_id && f.category === incident.category);
    if (sameCombo.length + comboFeedback.length >= 2) {
      out.push({
        label: `${productLabel} · ${incident.category}`,
        count: sameCombo.length + comboFeedback.length,
        detail: `${sameCombo.length} incident${sameCombo.length === 1 ? '' : 's'} (${sameCombo.map((i) => i.incident_code).join(', ')}) and ${comboFeedback.length} feedback record${comboFeedback.length === 1 ? '' : 's'} (${comboFeedback.map((f) => f.customer_ref).join(', ')})`,
      });
    }
    if (incident.os_version) {
      const sameOs = data.incidents.filter((i) => i.os_version === incident.os_version);
      if (sameOs.length >= 2) {
        out.push({
          label: `OS ${incident.os_version}`,
          count: sameOs.length,
          detail: `Incidents on this OS version: ${sameOs.map((i) => i.incident_code).join(', ')}`,
        });
      }}
    const withVerified = relatedIncidents.filter((i) => i.verified_root_cause);
    if (withVerified.length >= 2) {
      out.push({
        label: 'Repeated verified root-cause records',
        count: withVerified.length,
        detail: `Related incidents with human-verified root causes: ${withVerified.map((i) => i.incident_code).join(', ')}`,
      });
    }
    return out;
  }, [incident, product, data.incidents, data.feedback, relatedIncidents]);

  // Prefill investigator notes and resolution draft when the selected investigation changes.
  useEffect(() => {
    const inv = incidentInvestigations.find((i) => i.id === activeInvId) ?? incidentInvestigations[0] ?? null;
    setNotes(inv?.investigator_notes ?? '');
    setPanelError(null);
    setVerifyOpen(false);
    setVerifiedResolutionId(null);
    if (inv) {
      const corrective = (inv.recommended_actions_json ?? []).filter((a) => a.type === 'corrective').map((a) => a.action).join(' ');
      const preventive = (inv.recommended_actions_json ?? []).filter((a) => a.type === 'preventive').map((a) => a.action).join(' ');
      const rootCause = inv.root_causes_json?.[0]?.cause ?? inv.hypotheses_json?.find((h) => h.basis === 'historical_evidence')?.statement ?? '';
      setDraft({
        title: `${product?.model_name ?? 'Product'}: ${incident?.category ?? 'incident'} resolution`,
        root_cause_summary: rootCause,
        corrective_action: corrective,
        preventive_action: preventive,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInvId, incidentId]);

  // Auto-run when arriving from "Run AI Investigation".
  useEffect(() => {
    if (autorunRef.current) return;
    if (!incidentId || !profile || profile.role === 'viewer') return;
    if (params.get('autorun') !== '1') return;
    if (!data.incidents.some((i) => i.id === incidentId)) return;
    autorunRef.current = true;
    const next = new URLSearchParams(params);
    next.delete('autorun');
    setParams(next, { replace: true });
    void runInvestigation(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentId, params, profile, data.incidents]);

  function selectIncident(id: string) {
    setIncidentId(id);
    const invs = data.investigations.filter((i) => i.incident_id === id).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    setActiveInvId(invs[0]?.id ?? null);
    setRunError(null);
    setPanelError(null);
    setVerifiedResolutionId(null);
    const next = new URLSearchParams();
    if (id) next.set('incident', id);
    setParams(next, { replace: true });
  }

  async function runInvestigation(allowDegraded: boolean) {
    if (!incidentId || !profile || profile.role === 'viewer') return;
    setRunning(allowDegraded ? 'degraded' : 'recall');
    setRunError(null);
    setPanelError(null);
    setVerifiedResolutionId(null);
    try {
      const res = await repo.rpc<InvestigationRpcResult>('investigate-incident', { incidentId, allowDegraded });
      if (res.ok && res.investigation) {
        setActiveInvId(res.investigation.id);
        if (res.hindsightMode === 'degraded_no_memory') {
          toast('info', 'Degraded investigation saved', 'Hindsight was unavailable, so no historical memories were used. This is recorded on the investigation.');
        } else {
          toast('success', 'AI investigation complete', `${res.recalledMemories?.length ?? 0} Hindsight memories were passed to Gemini as evidence.`);
        }
        const next = new URLSearchParams(params);
        next.delete('autorun');
        next.delete('investigation');
        setParams(next, { replace: true });
        await refresh();
      } else {
        setRunError({
          error: res.error ?? { code: 'unknown', message: 'The investigation did not complete.' },
          stage: res.stage,
          recalledMemories: res.recalledMemories ?? [],
          hindsightMode: res.hindsightMode,
          degradedReason: res.degradedReason,
        });
      }
    } catch (err) {
      setRunError({ error: { code: 'request_failed', message: errorText(err) } });
    } finally {
      setRunning(null);
    }
  }

  async function saveDecision(decision: 'approved' | 'modified' | 'rejected') {
    if (!activeInv || !profile || !incident) return;
    setDecisionBusy(decision);
    setPanelError(null);
    try {
      await repo.update('investigations', activeInv.id, {
        decision,
        investigator_notes: notes.trim() || null,
        decided_by: profile.id,
      });
      await logActivity(profile, 'investigation.decided', 'incident', incident.id, {
        code: incident.incident_code,
        title: `Investigation ${DECISION_LABELS[decision].toLowerCase()}`,
        investigation_id: activeInv.id,
      });
      toast('success', 'Decision recorded', DECISION_LABELS[decision]);
      if (decision !== 'rejected') setVerifyOpen(true);
      await refresh();
    } catch (err) {
      setPanelError(errorText(err));
    } finally {
      setDecisionBusy(null);
    }
  }

  async function saveNotesOnly() {
    if (!activeInv || !profile) return;
    setDecisionBusy('notes');
    setPanelError(null);
    try {
      await repo.update('investigations', activeInv.id, { investigator_notes: notes.trim() || null, decided_by: profile.id });
      await logActivity(profile, 'investigation.decided', 'incident', incidentId, { title: 'Investigator notes updated', investigation_id: activeInv.id });
      toast('success', 'Investigator notes saved');
      await refresh();
    } catch (err) {
      setPanelError(errorText(err));
    } finally {
      setDecisionBusy(null);
    }
  }

  async function verifyResolution() {
    if (!incident || !profile) return;
    if (!draft.title.trim() || !draft.root_cause_summary.trim() || !draft.corrective_action.trim() || !draft.preventive_action.trim()) {
      setPanelError('Title, root cause, corrective action and preventive action are required before verification.');
      return;
    }
    setVerifying(true);
    setPanelError(null);
    try {
      const { resolution, retention } = await verifyAndRetainResolution(profile, {
        incident,
        title: draft.title,
        root_cause_summary: draft.root_cause_summary,
        corrective_action: draft.corrective_action,
        preventive_action: draft.preventive_action,
      });
      setVerifiedResolutionId(resolution.id);
      toast('success', 'Verified resolution saved', 'The incident is resolved and the verified root cause is stored as a human-approved finding.');
      const rt = retentionFeedback(retention);
      toast(rt.tone, rt.title, rt.description);
      setVerifyOpen(false);
      await refresh();
    } catch (err) {
      setPanelError(errorText(err));
    } finally {
      setVerifying(false);
    }
  }

  async function retryResolutionRetain(resolutionId: string) {
    setRetainingResolution(true);
    setPanelError(null);
    try {
      const result = await retainInHindsight('resolution', resolutionId);
      const rt = retentionFeedback(result);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
    } finally {
      setRetainingResolution(false);
    }
  }

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading investigations…</div>;

  const recalledMemories = activeInv?.recalled_memories_json ?? [];
  const uncertaintyNotes = (activeInv?.uncertainty_notes ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
  const hypotheses = activeInv?.hypotheses_json ?? [];
  const rootCauses = activeInv?.root_causes_json ?? [];
  const steps = activeInv?.suggested_steps_json ?? [];
  const actions = activeInv?.recommended_actions_json ?? [];
  const evidenceTrace = activeInv?.evidence_trace_json ?? [];
  const verifiedResolution = existingResolutions.find((r) => r.id === verifiedResolutionId) ?? existingResolutions[0] ?? null;
  const verifiedResolutionRef = verifiedResolution ? data.memoryRefs.find((r) => r.entity_type === 'resolution' && r.entity_id === verifiedResolution.id) : undefined;

  return (
    <div>
      <PageHeader
        icon={Sparkles}
        title="AI Investigation Assistant"
        description="For a new incident, CONNECT AI recalls historical experiences from Hindsight, then asks Gemini for an evidence-grounded investigation. A human makes the final decision."
      />

      {/* Incident picker + primary action */}
      <Card className="mb-4 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="investigate-incident" className="label">Choose an incident to investigate</label>
            <select id="investigate-incident" className="input" value={incidentId} onChange={(e) => selectIncident(e.target.value)}>
              <option value="">Select an incident…</option>
              {data.incidents.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.incident_code} — {i.title} ({INCIDENT_STATUS_LABELS[i.status]})
                </option>
              ))}
            </select>
          </div>
          {activeInv && incidentInvestigations.length > 1 && (
            <div className="w-full xl:w-64">
              <label htmlFor="investigate-history" className="label">Investigation run</label>
              <select id="investigate-history" className="input" value={activeInv.id} onChange={(e) => setActiveInvId(e.target.value)}>
                {incidentInvestigations.map((inv) => (
                  <option key={inv.id} value={inv.id}>{formatDate(inv.created_at, true)} · {HINDSIGHT_MODE_LABELS[inv.hindsight_mode]}</option>
                ))}
              </select>
            </div>
          )}
          <button
            type="button"
            className="btn-primary shrink-0"
            onClick={() => void runInvestigation(false)}
            disabled={!incident || !canWrite || running !== null}
            title={!canWrite ? 'Viewers cannot run investigations.' : !incident ? 'Choose an incident first.' : 'Calls Hindsight Recall, then Gemini for evidence-grounded analysis.'}
          >
            {running === 'recall' ? <Spinner /> : <Play className="h-4 w-4" />}
            {running === 'recall' ? 'Running AI investigation…' : 'Run AI Investigation — Hindsight Recall'}
          </button>
        </div>
        {running && (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[
              { step: '1', label: 'Load incident & related records', state: 'done' },
              { step: '2', label: running === 'degraded' ? 'Skip Hindsight (recorded as degraded)' : 'Hindsight Recall — search organizational memory', state: 'active' },
              { step: '3', label: 'Gemini structured analysis + save', state: 'pending' },
            ].map((s) => (
              <div key={s.step} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${s.state === 'active' ? 'border-primary/40 bg-primary-50 text-primary' : s.state === 'done' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-line bg-slate-50 text-ink-muted'}`}>
                {s.state === 'active' ? <Spinner className="h-3.5 w-3.5" /> : <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] font-bold">{s.step}</span>}
                {s.label}
              </div>
            ))}
          </div>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-ink-muted">
          Hindsight bank: <span className="font-mono">connect-ai-memory</span>. The investigation only uses memories actually returned by Hindsight. If Hindsight or Gemini is not configured, the run stops and reports the error; no result is simulated.
        </p>
      </Card>

      {runError && (
        <div className="mb-4 space-y-3">
          <Alert tone="error" title={runError.stage === 'hindsight_recall' ? 'Hindsight Recall did not complete' : runError.stage === 'llm' ? 'Gemini analysis did not complete' : 'Investigation did not complete'}>
            <p>{runError.error.message}</p>
            {runError.error.details && <p className="mt-1 text-xs opacity-80">Details: {runError.error.details}</p>}
            <p className="mt-1 text-xs opacity-80">Error code: <span className="font-mono">{runError.error.code}</span></p>
            {runError.stage === 'hindsight_recall' && canWrite && (
              <div className="mt-3">
                <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void runInvestigation(true)} disabled={running !== null}>
                  {running === 'degraded' ? <Spinner /> : <TriangleAlert className="h-3.5 w-3.5" />}
                  Run without historical memory (degraded mode)
                </button>
                <p className="mt-1.5 text-xs">Degraded mode is explicit. The result is labelled “no historical memories” and the missing evidence is recorded in uncertainty notes.</p>
              </div>
            )}
          </Alert>
          {runError.recalledMemories && runError.recalledMemories.length > 0 && (
            <Card className="p-4">
              <SectionTitle icon={History} tone="green" title="Hindsight recall succeeded, but the AI step failed" subtitle="These memories were actually returned by Hindsight for this incident. They were not saved as an investigation." />
              <ul className="space-y-2.5">
                {runError.recalledMemories.map((m, idx) => (
                  <MemoryCard key={m.id} memory={m} index={idx} />
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {!incident ? (
        <div>
          {data.incidents.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title="No incidents to investigate"
              description="Create an incident first, then run an AI investigation to search Hindsight organizational memory."
              action={<Link to="/incidents" className="btn-primary">Open Incident Management <ArrowRight className="h-4 w-4" /></Link>}
            />
          ) : (
            <Card className="p-5">
              <h2 className="text-sm font-semibold text-ink">Select an incident to begin</h2>
              <p className="mt-1 text-xs text-ink-secondary">Active incidents that need attention:</p>
              <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                {data.incidents
                  .filter((i) => !['resolved', 'closed'].includes(i.status))
                  .slice(0, 6)
                  .map((i) => (
                    <button key={i.id} type="button" onClick={() => selectIncident(i.id)} className="flex items-start justify-between gap-3 rounded-xl border border-line p-3.5 text-left hover:border-primary/40 hover:bg-primary-50/40">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-primary">{i.incident_code}</p>
                        <p className="mt-0.5 truncate text-sm font-medium text-ink">{i.title}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">{productName(data, i.product_id)} · {i.category}</p>
                      </div>
                      <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-ink-muted" />
                    </button>
                  ))}
              </div>
            </Card>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* 1. New incident summary */}
          <Card className="p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">New incident under investigation</span>
                {incident.is_demo && <Badge className="bg-violet-bg text-violet">Sample Data</Badge>}
              </div>
              <Link to={`/incidents?open=${incident.id}`} className="text-xs font-semibold text-primary hover:underline">Open incident record</Link>
            </div>
            <h2 className="text-lg font-bold tracking-tight text-ink">{incident.incident_code} — {incident.title}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge className={SEVERITY_CLASSES[incident.severity]}>{SEVERITY_LABELS[incident.severity]}</Badge>
              <Badge className={INCIDENT_STATUS_CLASSES[incident.status]}>{INCIDENT_STATUS_LABELS[incident.status]}</Badge>
              <Badge className="bg-slate-100 text-slate-600">{incident.category}</Badge>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Product</p><p className="mt-0.5 text-sm text-ink">{productName(data, incident.product_id)}</p></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">OS version</p><p className="mt-0.5 text-sm text-ink">{incident.os_version ?? '—'}</p></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Assigned to</p><p className="mt-0.5 text-sm text-ink">{profileName(data, incident.assigned_to)}</p></div>
              <div><p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Reported</p><p className="mt-0.5 text-sm text-ink">{formatDate(incident.created_at)}</p></div>
            </div>
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3.5 text-sm leading-relaxed text-ink">{incident.description}</p>
            {linkedFeedback.length > 0 && (
              <p className="mt-2 text-xs text-ink-secondary">
                Linked feedback: {linkedFeedback.map((f) => f?.customer_ref).filter(Boolean).join(', ')}
              </p>
            )}
            {incident.verified_root_cause && (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Human-approved verified root cause</p>
                <p className="mt-1 text-sm leading-relaxed text-ink">{incident.verified_root_cause}</p>
              </div>
            )}
          </Card>

          {!activeInv && running === null && (
            <EmptyState
              icon={Sparkles}
              title="No AI investigation for this incident yet"
              description="Run an AI investigation to search Hindsight for related historical experiences, then generate an evidence-grounded analysis with Gemini. The result stays on this page until you approve, modify or reject it."
              action={
                <button type="button" className="btn-primary" onClick={() => void runInvestigation(false)} disabled={!canWrite} title={!canWrite ? 'Viewers cannot run investigations.' : undefined}>
                  <Play className="h-4 w-4" /> Run AI Investigation — Hindsight Recall
                </button>
              }
            />
          )}

          {activeInv && (
            <>
              {/* Provenance legend */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                <span className="font-semibold text-ink">How to read this analysis:</span>
                <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15"><CheckCircle2 className="h-3 w-3" /> Verified historical evidence (Hindsight)</Badge>
                <Badge className="bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-600/15"><Lightbulb className="h-3 w-3" /> Unverified AI hypotheses</Badge>
                <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15"><ThumbsUp className="h-3 w-3" /> Human-approved findings</Badge>
              </div>

              {/* 2. Summary */}
              <Card className="p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <SectionTitle icon={BrainCircuit} tone="violet" title="AI investigation summary" subtitle={`Generated ${formatDate(activeInv.created_at, true)} from the evidence below. This is an AI analysis, not a verified root cause.`} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className={activeInv.hindsight_mode === 'hindsight_recall' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15' : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20'}>
                      {HINDSIGHT_MODE_LABELS[activeInv.hindsight_mode]}
                    </Badge>
                    <Badge className={DECISION_CLASSES[activeInv.decision]}>{DECISION_LABELS[activeInv.decision]}</Badge>
                  </div>
                </div>
                {activeInv.hindsight_mode === 'degraded_no_memory' && (
                  <Alert tone="warning" className="mb-3">
                    This run used <strong>no historical memories</strong> because Hindsight Recall failed or was not configured. Treat every hypothesis as ungrounded and rely on local testing.
                  </Alert>
                )}
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{activeInv.ai_summary}</p>
                {activeInv.confidence_explanation && (
                  <div className="mt-3 rounded-xl bg-violet-bg/60 p-3.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-violet">Confidence explanation</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-secondary">{activeInv.confidence_explanation}</p>
                  </div>
                )}
                {uncertaintyNotes.length > 0 && (
                  <div className="mt-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Uncertainty notes</p>
                    <ul className="mt-1.5 space-y-1">
                      {uncertaintyNotes.map((n, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-sm leading-relaxed text-ink-secondary">
                          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-high" /> {n}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Card>

              {/* 2b. Historical Hindsight memories */}
              <Card className="p-5">
                <SectionTitle
                  icon={History}
                  tone="green"
                  title={`Historical Hindsight memories (${recalledMemories.length})`}
                  subtitle="Actual results returned by Hindsight Recall for this incident. They are historical records, not conclusions about the new incident."
                />
                {recalledMemories.length === 0 ? (
                  <Alert tone={activeInv.hindsight_mode === 'degraded_no_memory' ? 'warning' : 'info'} title="No historical memories were returned">
                    {activeInv.hindsight_mode === 'degraded_no_memory'
                      ? 'Hindsight Recall was unavailable for this run. No memories were invented or substituted.'
                      : 'Hindsight answered the query, but returned no matching memories. Future investigations will improve as more verified resolutions are retained.'}
                  </Alert>
                ) : (
                  <ul className="space-y-2.5">
                    {recalledMemories.map((m, idx) => (
                      <MemoryCard key={m.id} memory={m} index={idx} />
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-[11px] text-ink-muted">
                  Query sent to Hindsight: “{excerpt(
                    `${product?.model_name ?? 'Smartphone'} running OS ${incident.os_version ?? ''}. New ${incident.severity} severity incident ${incident.incident_code}: ${incident.title}. Category: ${incident.category}. ${incident.description}`,
                    180,
                  )}”
                </p>
              </Card>

              {/* 3 + 4. Related incidents and recurring patterns */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Card className="p-5">
                  <SectionTitle icon={ListChecks} tone="blue" title="Related incidents" subtitle="Structured records from the database with the same product or category." />
                  {relatedIncidents.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No other incidents share this product or category yet.</p>
                  ) : (
                    <ul className="space-y-2">
                      {relatedIncidents.map((ri) => (
                        <li key={ri.id} className="rounded-xl border border-line p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary">{ri.incident_code}</span>
                            <Badge className={INCIDENT_STATUS_CLASSES[ri.status]}>{INCIDENT_STATUS_LABELS[ri.status]}</Badge>
                            {ri.verified_root_cause && <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Verified root cause</Badge>}
                          </div>
                          <p className="mt-1 text-sm font-medium text-ink">{ri.title}</p>
                          <p className="mt-0.5 text-xs text-ink-secondary">
                            {ri.verified_root_cause ? ri.verified_root_cause : ri.suspected_root_cause ? `Suspected (unverified): ${ri.suspected_root_cause}` : 'No root cause recorded yet.'}
                          </p>
                          <button type="button" className="mt-1.5 text-xs font-semibold text-primary hover:underline" onClick={() => selectIncident(ri.id)}>
                            Investigate this incident
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="p-5">
                  <SectionTitle icon={Target} tone="amber" title="Possible recurring patterns" subtitle="Computed from stored records. Low counts are leads, not proof." />
                  {patterns.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No recurring pattern is visible yet. CONNECT AI needs at least two related records.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {patterns.map((p) => (
                        <li key={p.label} className="rounded-xl border border-amber-200/70 bg-amber-50/50 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-ink">{p.label}</p>
                            <Badge className="bg-white text-amber-700 ring-1 ring-inset ring-amber-600/20">{p.count} records</Badge>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{p.detail}</p>
                          {p.count < 3 && <p className="mt-1 text-[11px] text-ink-muted">Small sample — check before treating this as a trend.</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="mt-3 text-[11px] text-ink-muted">Pattern strength is shown as a record count only. CONNECT AI does not claim statistical significance.</p>
                </Card>
              </div>

              {/* 5. AI hypotheses */}
              <Card className="p-5">
                <SectionTitle icon={Lightbulb} tone="violet" title="AI-generated hypotheses (unverified)" subtitle="Each hypothesis is labelled by its basis: historical evidence, AI possibility, or still needs investigation." />
                {hypotheses.length === 0 ? (
                  <p className="text-sm text-ink-secondary">The model returned no hypotheses.</p>
                ) : (
                  <ul className="space-y-3">
                    {hypotheses.map((h, idx) => (
                      <li key={idx} className="rounded-xl border border-line p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <BasisBadge hypothesis={h} />
                          <Badge className={h.confidence === 'high' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15' : h.confidence === 'medium' ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20' : 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15'}>
                            {h.confidence} confidence
                          </Badge>
                        </div>
                        <p className="mt-2 text-sm font-semibold text-ink">{h.statement}</p>
                        <p className="mt-1 text-sm leading-relaxed text-ink-secondary">{h.reasoning}</p>
                        {h.supportingEvidence.length > 0 && (
                          <div className="mt-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Supporting evidence</p>
                            <ul className="mt-1 space-y-0.5">
                              {h.supportingEvidence.map((e, j) => (
                                <li key={j} className="flex items-start gap-1.5 text-xs text-ink-secondary">
                                  <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-ink-muted" /> {e}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* 6 + 7. Root cause candidates and steps */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Card className="p-5">
                  <SectionTitle icon={FlaskConical} tone="amber" title="Possible root causes (candidates, not verified)" subtitle="These are candidate causes to test. A human must verify before any cause is recorded as verified." />
                  {rootCauses.length === 0 ? (
                    <p className="text-sm text-ink-secondary">No candidate root causes were returned.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {rootCauses.map((rc, idx) => (
                        <li key={idx} className="rounded-xl border border-line p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-medium text-ink">{rc.cause}</p>
                            <Badge className={rc.likelihood === 'high' ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20' : 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15'}>{rc.likelihood} likelihood</Badge>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{rc.evidenceBasis}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="p-5">
                  <SectionTitle icon={ListChecks} tone="blue" title="Recommended investigative steps" subtitle="Checks that confirm or rule out each hypothesis before action." />
                  {steps.length === 0 ? (
                    <p className="text-sm text-ink-secondary">No steps were returned.</p>
                  ) : (
                    <ol className="space-y-2.5">
                      {steps.map((s, idx) => (
                        <li key={idx} className="flex gap-3 rounded-xl border border-line p-3.5">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-bold text-primary">{idx + 1}</span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink">{s.step}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink-secondary">Purpose:</span> {s.purpose}</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink-secondary">Expected signal:</span> {s.expectedSignal}</p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </Card>
              </div>

              {/* 8. Recommended actions */}
              <Card className="p-5">
                <SectionTitle icon={Wrench} tone="violet" title="Recommended corrective and preventive actions" subtitle="AI recommendations. Nothing is applied until an investigator approves or modifies it." />
                {actions.length === 0 ? (
                  <p className="text-sm text-ink-secondary">No actions were returned.</p>
                ) : (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {(['corrective', 'preventive'] as const).map((type) => {
                      const list = actions.filter((a) => a.type === type);
                      return (
                        <div key={type}>
                          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">{type === 'corrective' ? 'Corrective actions' : 'Preventive actions'}</p>
                          {list.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">None recommended.</p>
                          ) : (
                            <ul className="space-y-2">
                              {list.map((a, idx) => (
                                <li key={idx} className="rounded-xl border border-violet/15 bg-violet-bg/50 p-3.5">
                                  <p className="text-sm leading-relaxed text-ink">{a.action}</p>
                                  {a.linkedEvidence && <p className="mt-1 text-xs text-ink-secondary"><span className="font-semibold">Evidence link:</span> {a.linkedEvidence}</p>}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* 9. Evidence traceability */}
              <Card className="p-5">
                <SectionTitle icon={ListChecks} tone="slate" title="Evidence traceability" subtitle="Every claim mapped to its source. Hindsight memory IDs and incident codes come from the evidence passed to Gemini." />
                {evidenceTrace.length === 0 ? (
                  <p className="text-sm text-ink-secondary">No evidence trace was returned.</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-line">
                    <table className="min-w-full divide-y divide-line">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="table-head">Claim</th>
                          <th className="table-head">Source</th>
                          <th className="table-head">Reference</th>
                          <th className="table-head">Quote / evidence</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line bg-white">
                        {evidenceTrace.map((item, idx) => (
                          <EvidenceTraceRow key={idx} item={item} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              {/* 10. Human decision */}
              <Card className="p-5">
                <SectionTitle icon={ThumbsUp} tone="blue" title="Human decision and verified resolution" subtitle="CONNECT AI never verifies its own output. Approve, modify or reject the recommendations. Only a human-verified resolution is stored as a fixed finding and retained in Hindsight." />

                {!canWrite && <Alert tone="info">You are signed in as a viewer. Only investigators and administrators can record decisions.</Alert>}

                {canWrite && (
                  <div className="space-y-4">
                    {panelError && <Alert tone="error">{panelError}</Alert>}

                    <div>
                      <label htmlFor="investigator-notes" className="label">Investigator notes</label>
                      <textarea
                        id="investigator-notes"
                        className="input min-h-[84px]"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Record what you checked, what you agree with, and what you changed…"
                        maxLength={3000}
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => void saveNotesOnly()} disabled={decisionBusy !== null}>
                          {decisionBusy === 'notes' ? <Spinner /> : <PencilLine className="h-3.5 w-3.5" />} Save notes only
                        </button>
                        <span className="text-[11px] text-ink-muted">Current decision: <span className="font-semibold text-ink-secondary">{DECISION_LABELS[activeInv.decision]}</span>{activeInv.decided_by ? ` · by ${profileName(data, activeInv.decided_by)}` : ''}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="btn-primary" onClick={() => void saveDecision('approved')} disabled={decisionBusy !== null}>
                        {decisionBusy === 'approved' ? <Spinner /> : <ThumbsUp className="h-4 w-4" />} Approve recommendations
                      </button>
                      <button type="button" className="btn-secondary" onClick={() => void saveDecision('modified')} disabled={decisionBusy !== null}>
                        {decisionBusy === 'modified' ? <Spinner /> : <PencilLine className="h-4 w-4" />} Modify and approve
                      </button>
                      <button type="button" className="btn-secondary text-critical hover:bg-red-50" onClick={() => void saveDecision('rejected')} disabled={decisionBusy !== null}>
                        {decisionBusy === 'rejected' ? <Spinner /> : <ThumbsDown className="h-4 w-4" />} Reject
                      </button>
                    </div>
                    <p className="text-xs leading-relaxed text-ink-muted">
                      Approve or Modify opens the resolution form. Verification saves a <strong>verified resolution</strong> in the database, marks the incident resolved, stores the verified root cause, and retains the resolution in Hindsight so future investigations can recall it.
                    </p>

                    {/* Existing resolution */}
                    {verifiedResolution && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Human-approved verified resolution</p>
                          <div className="flex items-center gap-2">
                            <Badge className={EFFECTIVENESS_CLASSES[verifiedResolution.effectiveness_status]}>{EFFECTIVENESS_LABELS[verifiedResolution.effectiveness_status]}</Badge>
                            <SyncBadge status={verifiedResolutionRef?.sync_status} error={verifiedResolutionRef?.error_message} lastSyncedAt={verifiedResolutionRef?.last_synced_at} />
                          </div>
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-ink">{verifiedResolution.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Root cause:</span> {verifiedResolution.root_cause_summary}</p>
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Corrective:</span> {verifiedResolution.corrective_action}</p>
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary"><span className="font-semibold text-ink">Preventive:</span> {verifiedResolution.preventive_action}</p>
                        <p className="mt-2 text-[11px] text-ink-muted">Approved by {profileName(data, verifiedResolution.approved_by)} on {formatDate(verifiedResolution.approved_at, true)}</p>
                        {verifiedResolutionRef?.sync_status === 'failed' && (
                          <Alert tone="warning" className="mt-3">
                            The verified resolution is saved, but Hindsight retain failed: {verifiedResolutionRef.error_message ?? 'Unknown error'}
                            <div className="mt-2">
                              <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void retryResolutionRetain(verifiedResolution.id)} disabled={retainingResolution}>
                                {retainingResolution ? <Spinner /> : <RotateCw className="h-3.5 w-3.5" />} Retry Hindsight retain
                              </button>
                            </div>
                          </Alert>
                        )}
                        {verifiedResolutionRef?.sync_status === 'pending' && (
                          <div className="mt-3">
                            <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => void retryResolutionRetain(verifiedResolution.id)} disabled={retainingResolution}>
                              {retainingResolution ? <Spinner /> : <CloudUpload className="h-3.5 w-3.5" />} Retain resolution in Hindsight
                            </button>
                          </div>
                        )}
                        {verifiedResolutionRef?.sync_status === 'synced' && (
                          <p className="mt-2 text-xs text-emerald-800">Retained in Hindsight bank {verifiedResolutionRef.hindsight_bank_id}. A future related investigation can now recall it.</p>
                        )}
                        <p className="mt-2 text-[11px] text-ink-muted">Next step: <Link to="/memory" className="font-semibold text-primary hover:underline">search Hindsight memory</Link> or <button type="button" className="font-semibold text-primary hover:underline" onClick={() => void runInvestigation(false)}>run another investigation</button> to see the new resolution being recalled.</p>
                      </div>
                    )}

                    {/* Verification form */}
                    {!verifiedResolution && verifyOpen && (
                      <div className="rounded-xl border border-primary/25 bg-primary-50/40 p-4">
                        <p className="text-sm font-semibold text-ink">Verify and retain resolution</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">Draft filled from the AI recommendations. Review and edit it. When you verify, this becomes a human-approved finding.</p>
                        <div className="mt-3 space-y-3">
                          <Field label="Resolution title" htmlFor="res-title" required>
                            <input id="res-title" className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={160} />
                          </Field>
                          <Field label="Verified root cause summary" htmlFor="res-root" required>
                            <textarea id="res-root" className="input min-h-[72px]" value={draft.root_cause_summary} onChange={(e) => setDraft({ ...draft, root_cause_summary: e.target.value })} maxLength={2000} />
                          </Field>
                          <Field label="Corrective action" htmlFor="res-corrective" required>
                            <textarea id="res-corrective" className="input min-h-[72px]" value={draft.corrective_action} onChange={(e) => setDraft({ ...draft, corrective_action: e.target.value })} maxLength={2000} />
                          </Field>
                          <Field label="Preventive action" htmlFor="res-preventive" required>
                            <textarea id="res-preventive" className="input min-h-[72px]" value={draft.preventive_action} onChange={(e) => setDraft({ ...draft, preventive_action: e.target.value })} maxLength={2000} />
                          </Field>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button type="button" className="btn-primary" onClick={() => void verifyResolution()} disabled={verifying}>
                            {verifying ? <Spinner /> : <CloudUpload className="h-4 w-4" />}
                            {verifying ? 'Saving and retaining…' : 'Verify resolution & retain in Hindsight'}
                          </button>
                          <button type="button" className="btn-secondary" onClick={() => setVerifyOpen(false)} disabled={verifying}>Cancel</button>
                        </div>
                      </div>
                    )}

                    {!verifiedResolution && !verifyOpen && (
                      <p className="rounded-xl border border-dashed border-line p-3 text-xs text-ink-secondary">
                        {activeInv.decision === 'rejected'
                          ? 'This investigation was rejected. No resolution will be verified from it. You can still run a new investigation after gathering more evidence.'
                          : 'Choose Approve or Modify to open the verified resolution form. Nothing is stored as verified until you complete that step.'}
                      </p>
                    )}
                  </div>
                )}

                {!canWrite && existingResolutions.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {existingResolutions.map((r) => (
                      <div key={r.id} className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-ink">{r.title}</p>
                          <Badge className={EFFECTIVENESS_CLASSES[r.effectiveness_status]}>{EFFECTIVENESS_LABELS[r.effectiveness_status]}</Badge>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{r.root_cause_summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      )}
    </div>
  );
}
