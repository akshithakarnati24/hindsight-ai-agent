import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BrainCircuit,
  CloudUpload,
  Database,
  History,
  Link2,
  RefreshCw,
  RotateCw,
  Search,
  Sparkles,
  Waypoints,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace } from '../lib/workspace';
import { useToast } from '../lib/toast';
import { MEMORY_BANK_ID } from '../lib/constants';
import { excerpt, formatDate, formatRelative } from '../lib/utils';
import { errorText, retentionFeedback, retainInHindsight } from '../lib/actions';
import { repo } from '../lib/repo';
import type { HealthResult, MemoryReference, RecallMemory, RecallResult, ReflectResult } from '../lib/types';
import { Alert, Badge, Card, EmptyState, PageHeader, Spinner, SyncBadge, Tabs } from '../components/ui';

function entityInfo(
  data: ReturnType<typeof useWorkspace>['data'],
  ref: MemoryReference,
): { title: string; subtitle: string } {
  if (ref.entity_type === 'feedback') {
    const f = data.feedback.find((x) => x.id === ref.entity_id);
    return f ? { title: f.customer_ref, subtitle: excerpt(f.description, 70) } : { title: ref.entity_id, subtitle: 'Record no longer exists' };
  }
  if (ref.entity_type === 'incident') {
    const i = data.incidents.find((x) => x.id === ref.entity_id);
    return i ? { title: i.incident_code, subtitle: i.title } : { title: ref.entity_id, subtitle: 'Record no longer exists' };
  }
  const r = data.resolutions.find((x) => x.id === ref.entity_id);
  return r ? { title: r.title, subtitle: `Resolution for ${data.incidents.find((i) => i.id === r.incident_id)?.incident_code ?? 'incident'}` } : { title: ref.entity_id, subtitle: 'Record no longer exists' };
}

function RecalledMemoryCard({ memory, index }: { memory: RecallMemory; index: number }) {
  return (
    <li className="rounded-xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15">Result {index + 1}</Badge>
        {memory.type && <Badge className="bg-slate-100 text-slate-600">{memory.type}</Badge>}
        {memory.scores && typeof memory.scores.final === 'number' && (
          <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15" title="Scores returned by Hindsight">
            final {memory.scores.final.toFixed(3)}
            {memory.scores.semantic != null ? ` · semantic ${memory.scores.semantic.toFixed(3)}` : ''}
            {memory.scores.keyword != null ? ` · keyword ${memory.scores.keyword.toFixed(3)}` : ''}
            {memory.scores.reranker != null ? ` · reranker ${memory.scores.reranker.toFixed(3)}` : ''}
          </Badge>
        )}
        {memory.proof_count != null && <Badge className="bg-slate-100 text-slate-600">proof count {memory.proof_count}</Badge>}
      </div>
      <p className="mt-2.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{memory.text}</p>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 border-t border-line pt-2.5 text-[11px] text-ink-secondary sm:grid-cols-2">
        <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Memory ID:</dt><dd className="truncate font-mono">{memory.id}</dd></div>
        {memory.context && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Context:</dt><dd className="truncate" title={memory.context}>{memory.context}</dd></div>}
        {memory.mentioned_at && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Mentioned at:</dt><dd>{formatDate(memory.mentioned_at, true)}</dd></div>}
        {memory.occurred_start && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Occurred:</dt><dd>{formatDate(memory.occurred_start)}</dd></div>}
        {memory.document_id && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Document:</dt><dd className="truncate font-mono">{memory.document_id}</dd></div>}
        {memory.tags && memory.tags.length > 0 && <div className="flex gap-1.5"><dt className="font-semibold text-ink-muted">Tags:</dt><dd className="truncate">{memory.tags.join(', ')}</dd></div>}
        {memory.metadata && Object.keys(memory.metadata).length > 0 && (
          <div className="flex gap-1.5 sm:col-span-2"><dt className="shrink-0 font-semibold text-ink-muted">Metadata:</dt><dd className="truncate font-mono">{Object.entries(memory.metadata).map(([k, v]) => `${k}=${v}`).join(' · ')}</dd></div>
        )}
      </dl>
    </li>
  );
}

export default function MemoryPage() {
  const { profile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const { toast } = useToast();
  const canWrite = !!profile && profile.role !== 'viewer';

  const [tab, setTab] = useState('search');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState<'recall' | 'reflect' | null>(null);
  const [recallError, setRecallError] = useState<{ message: string; details?: string; code?: string } | null>(null);
  const [recall, setRecall] = useState<RecallResult | null>(null);
  const [reflect, setReflect] = useState<ReflectResult | null>(null);
  const [reflectError, setReflectError] = useState<{ message: string; details?: string; code?: string } | null>(null);

  const [health, setHealth] = useState<HealthResult | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [syncLog, setSyncLog] = useState<Array<{ id: string; label: string; ok: boolean; message: string }>>([]);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await repo.rpc<HealthResult>('health-check', {});
      if (res.ok) setHealth(res);
      else setHealthError(res.error?.message ?? 'The health check did not complete.');
    } catch (err) {
      setHealthError(errorText(err));
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const stats = useMemo(() => {
    const total = data.memoryRefs.length;
    const synced = data.memoryRefs.filter((r) => r.sync_status === 'synced').length;
    const pending = data.memoryRefs.filter((r) => r.sync_status === 'pending').length;
    const failed = data.memoryRefs.filter((r) => r.sync_status === 'failed').length;
    return { total, synced, pending, failed };
  }, [data.memoryRefs]);

  const runRecall = async () => {
    const q = query.trim();
    if (q.length < 2) {
      setRecallError({ message: 'Enter a search query with at least 2 characters.' });
      return;
    }
    setSearching('recall');
    setRecallError(null);
    setRecall(null);
    try {
      const res = await repo.rpc<RecallResult>('hindsight-recall', { query: q });
      if (res.ok) {
        setRecall(res);
      } else {
        setRecallError({ message: res.error?.message ?? 'Hindsight recall failed.', details: res.error?.details, code: res.error?.code });
      }
    } catch (err) {
      setRecallError({ message: errorText(err), code: 'request_failed' });
    } finally {
      setSearching(null);
    }
  };

  const runReflect = async () => {
    const q = query.trim();
    if (q.length < 2) {
      setReflectError({ message: 'Enter a question with at least 2 characters.' });
      return;
    }
    setSearching('reflect');
    setReflectError(null);
    setReflect(null);
    try {
      const res = await repo.rpc<ReflectResult>('hindsight-reflect', { query: q });
      if (res.ok) {
        setReflect(res);
      } else {
        setReflectError({ message: res.error?.message ?? 'Hindsight reflect failed.', details: res.error?.details, code: res.error?.code });
      }
    } catch (err) {
      setReflectError({ message: errorText(err), code: 'request_failed' });
    } finally {
      setSearching(null);
    }
  };

  const retryOne = async (ref: MemoryReference) => {
    if (!canWrite) return;
    setRetryingId(ref.id);
    setSyncLog([]);
    try {
      const result = await retainInHindsight(ref.entity_type, ref.entity_id);
      const info = entityInfo(data, ref);
      setSyncLog([{ id: ref.id, label: `${info.title} — ${info.subtitle}`, ok: !!result.ok, message: result.ok ? result.message ?? 'Retained in Hindsight.' : `${result.error?.message ?? 'Retain failed'}${result.error?.details ? ` — ${result.error.details}` : ''}` }]);
      const rt = retentionFeedback(result);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
    } finally {
      setRetryingId(null);
    }
  };

  const syncPending = async () => {
    if (!canWrite || syncing) return;
    const targets = data.memoryRefs.filter((r) => r.sync_status === 'pending' || r.sync_status === 'failed');
    if (targets.length === 0) {
      toast('info', 'Nothing to sync', 'Every memory reference is already synced to Hindsight.');
      return;
    }
    setSyncing(true);
    setProgress({ done: 0, total: targets.length });
    setSyncLog([]);
    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const ref = targets[i];
      const info = entityInfo(data, ref);
      const result = await retainInHindsight(ref.entity_type, ref.entity_id);
      if (result.ok) okCount += 1;
      else failCount += 1;
      setSyncLog((prev) => [
        ...prev,
        {
          id: ref.id,
          label: `${info.title} — ${info.subtitle}`,
          ok: !!result.ok,
          message: result.ok ? result.message ?? 'Retained in Hindsight.' : `${result.error?.message ?? 'Retain failed'}${result.error?.details ? ` — ${result.error.details}` : ''}`,
        },
      ]);
      setProgress({ done: i + 1, total: targets.length });
    }
    await refresh();
    setSyncing(false);
    if (okCount > 0 && failCount === 0) toast('success', 'All selected memories synced', `${okCount} records were retained in Hindsight bank ${MEMORY_BANK_ID}.`);
    else if (okCount > 0) toast('error', 'Some memories were not synced', `${okCount} synced, ${failCount} failed. See the sync log and retry failed items.`);
    else toast('error', 'No memories were synced', `${failCount} retain call${failCount === 1 ? '' : 's'} failed. Records stay safe in the database. See the sync log for the reason.`);
  };

  const products = data.products;
  const hindsightHealth = health?.hindsight;

  if (loading) return <div className="card p-8 text-sm text-ink-secondary">Loading organizational memory…</div>;

  return (
    <div>
      <PageHeader
        icon={BrainCircuit}
        title="Organizational Memory Explorer"
        description="Search real Hindsight memories, follow the synchronization queue, and inspect product → incident → resolution relationships from stored records."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={() => void loadHealth()} disabled={healthLoading}>
              {healthLoading ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Refresh Hindsight status
            </button>
            <button type="button" className="btn-primary" onClick={() => setTab('search')}>
              <Search className="h-4 w-4" /> Search memory
            </button>
          </>
        }
      />

      {/* Active bank panel */}
      <Card className="mb-4 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-bg text-violet">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Active Hindsight memory bank</p>
              <p className="mt-0.5 font-mono text-lg font-bold text-ink">{MEMORY_BANK_ID}</p>
              <p className="mt-0.5 text-xs text-ink-secondary">
                {healthLoading && !health
                  ? 'Checking Hindsight status…'
                  : healthError
                    ? `Health check failed: ${healthError}`
                    : hindsightHealth
                      ? hindsightHealth.detail
                      : 'Hindsight status not loaded yet.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hindsightHealth && (
              <>
                <Badge className={hindsightHealth.status === 'Connected' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15' : hindsightHealth.status === 'Degraded' ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20' : hindsightHealth.status === 'Unavailable' ? 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15' : 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15'}>
                  Hindsight: {hindsightHealth.status}
                </Badge>
                {hindsightHealth.bankFound === false && <Badge className="bg-amber-50 text-amber-700">Bank not found</Badge>}
                {typeof hindsightHealth.factCount === 'number' && <Badge className="bg-slate-100 text-slate-600">{hindsightHealth.factCount} facts in bank</Badge>}
              </>
            )}
            <Badge className="bg-slate-100 text-slate-600">{stats.synced}/{stats.total} records synced</Badge>
          </div>
        </div>
        {hindsightHealth && hindsightHealth.status !== 'Connected' && (
          <Alert tone={hindsightHealth.status === 'Not Configured' ? 'warning' : 'error'} className="mt-4" title={`Hindsight is ${hindsightHealth.status}`}>
            {hindsightHealth.detail} Memory retention and recall are real integrations only. CONNECT AI does not simulate them. Configure the server secret <span className="font-mono">HINDSIGHT_API_KEY</span> and retry.
          </Alert>
        )}
      </Card>

      <div className="mb-4">
        <Tabs
          tabs={[
            { id: 'search', label: 'Search Hindsight memory', icon: Search },
            { id: 'sync', label: 'Sync queue', icon: CloudUpload, count: stats.pending + stats.failed },
            { id: 'graph', label: 'Knowledge relationships', icon: Waypoints },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'search' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Semantic search of organizational memory</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              This sends the documented Hindsight Recall request <span className="font-mono">{'{ "query": "…" }'}</span> to bank <span className="font-mono">{MEMORY_BANK_ID}</span>. Only the query field is sent. Hindsight does not return scores unless it calculates them; CONNECT AI never invents them.
            </p>
            <label htmlFor="memory-query" className="label mt-3">Search query or question</label>
            <textarea
              id="memory-query"
              className="input min-h-[76px]"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Nova X1 Pro overheating during fast charging thermal throttling"
              maxLength={2000}
            />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn-primary" onClick={() => void runRecall()} disabled={searching !== null || query.trim().length < 2}>
                {searching === 'recall' ? <Spinner /> : <Search className="h-4 w-4" />}
                {searching === 'recall' ? 'Searching Hindsight…' : 'Search Hindsight Memory'}
              </button>
              <button
                type="button"
                className="btn-violet"
                onClick={() => void runReflect()}
                disabled
                title="Temporarily disabled: Hindsight Reflect cannot yet be restricted to one organization, so it is turned off to prevent cross-organization disclosure. Use Hindsight Recall."
              >
                <Sparkles className="h-4 w-4" />
                Synthesize with Hindsight Reflect
              </button>
              <span className="text-[11px] text-ink-muted">
                Reflect is temporarily disabled until memory banks are isolated per organization. Recall is scoped to your organization.
              </span>
            </div>
          </Card>

          {recallError && (
            <Alert tone="error" title="Hindsight Recall did not return memories">
              <p>{recallError.message}</p>
              {recallError.details && <p className="mt-1 text-xs opacity-80">Details: {recallError.details}</p>}
              {recallError.code && <p className="mt-1 text-xs opacity-80">Error code: <span className="font-mono">{recallError.code}</span></p>}
            </Alert>
          )}

          {recall && (
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Hindsight results ({recall.count ?? recall.results?.length ?? 0})</h2>
                  <p className="text-xs text-ink-secondary">Bank <span className="font-mono">{recall.bank_id ?? MEMORY_BANK_ID}</span> · query: “{excerpt(recall.query ?? query, 120)}”</p>
                </div>
                <Badge className="bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15">Live response from Hindsight</Badge>
              </div>
              {!recall.results || recall.results.length === 0 ? (
                <Alert tone="info" title="Hindsight returned no memories for your organization">
                  The request succeeded, but no memories tagged with your organization matched this query. If you expect results, check the sync queue: records must be retained after tenant tagging was added. Memories retained without an organization tag are excluded on purpose.
                </Alert>
              ) : (
                <ul className="space-y-3">
                  {recall.results.map((m, idx) => (
                    <RecalledMemoryCard key={m.id} memory={m} index={idx} />
                  ))}
                </ul>
              )}
            </Card>
          )}

          {reflectError && (
            <Alert tone="error" title="Hindsight Reflect did not complete">
              <p>{reflectError.message}</p>
              {reflectError.details && <p className="mt-1 text-xs opacity-80">Details: {reflectError.details}</p>}
            </Alert>
          )}

          {reflect && (
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Hindsight Reflect synthesis</h2>
                  <p className="text-xs text-ink-secondary">Generated by Hindsight from bank memory. Treat it as a synthesis to verify, not a verified finding.</p>
                </div>
                <Badge className="bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-600/15">Live response from Hindsight Reflect</Badge>
              </div>
              <div className="whitespace-pre-wrap rounded-xl bg-violet-bg/50 p-4 text-sm leading-relaxed text-ink">{reflect.text}</div>
              {reflect.memories && reflect.memories.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Memories Hindsight used ({reflect.memories.length})</p>
                  <ul className="mt-1.5 space-y-1.5">
                    {reflect.memories.map((m, idx) => (
                      <li key={m.id ?? idx} className="rounded-lg border border-line p-2.5 text-xs leading-relaxed text-ink-secondary">
                        {m.id && <span className="mr-1.5 font-mono text-[10px] text-primary">{m.id}</span>}
                        {excerpt(m.text, 260)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {tab === 'sync' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { label: 'Total memory references', value: stats.total, tone: 'text-ink' },
              { label: 'Synced', value: stats.synced, tone: 'text-resolved' },
              { label: 'Pending', value: stats.pending, tone: 'text-ink-secondary' },
              { label: 'Failed', value: stats.failed, tone: 'text-critical' },
            ].map((s) => (
              <Card key={s.label} className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{s.label}</p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${s.tone}`}>{s.value}</p>
              </Card>
            ))}
          </div>

          <Card className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Hindsight synchronization</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                  Structured records are always saved first. A memory becomes “Synced to Hindsight” only after the documented Retain API call succeeds. Failed records stay saved and can be retried safely (document <span className="font-mono">document_id</span> upsert prevents duplicates).
                </p>
              </div>
              <button type="button" className="btn-primary shrink-0" onClick={() => void syncPending()} disabled={!canWrite || syncing || stats.pending + stats.failed === 0} title={!canWrite ? 'Viewers cannot sync memories.' : undefined}>
                {syncing ? <Spinner /> : <CloudUpload className="h-4 w-4" />}
                {syncing ? `Syncing ${progress.done}/${progress.total}…` : `Sync pending & failed (${stats.pending + stats.failed})`}
              </button>
            </div>

            {!hindsightHealth?.configured && (
              <Alert tone="warning" className="mt-3" title="Hindsight credential is not configured">
                Every retain attempt will fail until <span className="font-mono">HINDSIGHT_API_KEY</span> is set as a server secret. In preview mode put it in <span className="font-mono">.env</span> (or Freebuff project secrets) and restart. In production use <span className="font-mono">npx supabase secrets set</span>. Never put keys in frontend code.
              </Alert>
            )}

            {syncing && progress.total > 0 && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-ink-secondary"><span>Retaining records in Hindsight…</span><span>{progress.done}/{progress.total}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                </div>
              </div>
            )}

            {syncLog.length > 0 && (
              <div className="mt-4 max-h-56 overflow-y-auto rounded-xl border border-line bg-slate-50 p-3">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">Sync log</p>
                <ul className="space-y-1.5">
                  {syncLog.map((line) => (
                    <li key={line.id} className="flex items-start gap-2 text-xs">
                      <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${line.ok ? 'bg-resolved' : 'bg-critical'}`} />
                      <span className="min-w-0">
                        <span className="font-medium text-ink">{line.label}</span>
                        <span className={line.ok ? 'text-resolved' : 'text-critical'}> — {line.message}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            {data.memoryRefs.length === 0 ? (
              <div className="p-6">
                <EmptyState icon={CloudUpload} title="No memory references yet" description="Feedback, incidents and resolutions create memory references automatically." />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-line">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="table-head">Record</th>
                      <th className="table-head">Type</th>
                      <th className="table-head">Hindsight bank</th>
                      <th className="table-head">Status</th>
                      <th className="table-head">Last synced</th>
                      <th className="table-head">Error</th>
                      <th className="table-head text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line bg-white">
                    {data.memoryRefs
                      .slice()
                      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                      .map((ref) => {
                        const info = entityInfo(data, ref);
                        return (
                          <tr key={ref.id}>
                            <td className="table-cell max-w-[20rem]">
                              <p className="truncate text-sm font-medium text-ink">{info.title}</p>
                              <p className="truncate text-xs text-ink-muted">{info.subtitle}</p>
                            </td>
                            <td className="table-cell capitalize text-xs text-ink-secondary">{ref.entity_type}</td>
                            <td className="table-cell font-mono text-[11px] text-ink-secondary">{ref.hindsight_bank_id}</td>
                            <td className="table-cell"><SyncBadge status={ref.sync_status} error={ref.error_message} lastSyncedAt={ref.last_synced_at} /></td>
                            <td className="table-cell whitespace-nowrap text-xs text-ink-secondary">{ref.last_synced_at ? formatRelative(ref.last_synced_at) : '—'}</td>
                            <td className="table-cell max-w-[16rem] text-xs text-critical">{ref.error_message ?? '—'}</td>
                            <td className="table-cell text-right">
                              <button
                                type="button"
                                className="btn-secondary px-2.5 py-1.5 text-xs"
                                onClick={() => void retryOne(ref)}
                                disabled={!canWrite || syncing || retryingId === ref.id}
                                title={!canWrite ? 'Viewers cannot sync memories.' : ref.sync_status === 'synced' ? 'Retain again (replaces the Hindsight document with the latest record content)' : 'Retry Hindsight retain'}
                              >
                                {retryingId === ref.id ? <Spinner /> : ref.sync_status === 'synced' ? <RotateCw className="h-3.5 w-3.5" /> : <CloudUpload className="h-3.5 w-3.5" />}
                                {ref.sync_status === 'synced' ? 'Retain again' : 'Retry'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'graph' && (
        <div>
          {products.length === 0 ? (
            <EmptyState icon={Waypoints} title="No products yet" description="Products, incidents and resolutions will appear here as a relationship map." />
          ) : (
            <div className="space-y-4">
              <Alert tone="info">
                This map is built from <strong>actual database records</strong>. It is not a Hindsight result. Memory text is listed separately in the Search tab and in the sync queue.
              </Alert>
              {products.map((p) => {
                const pIncidents = data.incidents.filter((i) => i.product_id === p.id);
                const pFeedback = data.feedback.filter((f) => f.product_id === p.id);
                return (
                  <Card key={p.id} className="p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-50 text-primary"><Database className="h-4 w-4" /></div>
                        <div>
                          <h2 className="text-sm font-semibold text-ink">{p.model_name}</h2>
                          <p className="text-xs text-ink-muted">{p.sku ?? 'No SKU'} · HW {p.hardware_revision ?? '—'} · OS {p.current_os_version ?? '—'}</p>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Badge className="bg-slate-100 text-slate-600">{pIncidents.length} incidents</Badge>
                        <Badge className="bg-violet-bg text-violet">{pFeedback.length} feedback</Badge>
                      </div>
                    </div>
                    {pIncidents.length === 0 ? (
                      <p className="mt-3 rounded-xl border border-dashed border-line p-3 text-sm text-ink-secondary">No incidents recorded for this product. {pFeedback.length > 0 ? `${pFeedback.length} feedback record${pFeedback.length === 1 ? '' : 's'} exist without an incident yet.` : ''}</p>
                    ) : (
                      <ul className="mt-4 space-y-2.5">
                        {pIncidents.map((inc) => {
                          const res = data.resolutions.filter((r) => r.incident_id === inc.id);
                          const fbCount = data.links.filter((l) => l.incident_id === inc.id).length;
                          return (
                            <li key={inc.id} className="rounded-xl border border-line p-3.5">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <Link2 className="h-3.5 w-3.5 text-primary" />
                                    <span className="font-mono text-xs font-semibold text-primary">{inc.incident_code}</span>
                                    <Badge className="bg-slate-100 text-slate-600">{inc.status.replace('_', ' ')}</Badge>
                                    <span className="text-[11px] text-ink-muted">{fbCount} linked feedback</span>
                                  </div>
                                  <p className="mt-1 text-sm font-medium text-ink">{inc.title}</p>
                                </div>
                                <Link to={`/investigate?incident=${inc.id}`} className="btn-ghost shrink-0 px-2 py-1 text-xs">
                                  <Sparkles className="h-3.5 w-3.5" /> Investigate
                                </Link>
                              </div>
                              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                                <History className="h-3.5 w-3.5 text-ink-muted" />
                                {res.length === 0 ? (
                                  <span className="text-xs text-ink-muted">No resolution linked yet</span>
                                ) : (
                                  res.map((r) => (
                                    <Link key={r.id} to="/resolutions" className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100">
                                      {r.title} <ArrowRight className="h-3 w-3" />
                                    </Link>
                                  ))
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
