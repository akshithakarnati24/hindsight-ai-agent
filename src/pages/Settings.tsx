import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  CheckCircle2,
  CloudUpload,
  Database,
  HeartPulse,
  KeyRound,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace, memoryRefFor } from '../lib/workspace';
import { useToast } from '../lib/toast';
import { IS_PREVIEW, repo } from '../lib/repo';
import {
  HEALTH_CLASSES,
  MEMORY_BANK_ID,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
} from '../lib/constants';
import { excerpt, formatDate, formatRelative } from '../lib/utils';
import { errorText, logActivity, retentionFeedback, retainInHindsight } from '../lib/actions';
import type { HealthResult, MemoryReference, Profile, Role } from '../lib/types';
import { Alert, Badge, Card, EmptyState, Field, Modal, PageHeader, Spinner, SyncBadge, Tabs } from '../components/ui';

function AddUserModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { toast } = useToast();
  const { refresh } = useWorkspace();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [department, setDepartment] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFullName('');
    setEmail('');
    setRole('viewer');
    setDepartment('');
    setPassword('');
    setError(null);
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) return setError('Full name is required.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Initial password must be at least 8 characters.');
    setSaving(true);
    setError(null);
    try {
      const res = await repo.rpc<{ ok: boolean; error?: { message: string } }>('admin-create-user', {
        full_name: fullName.trim(),
        email: email.trim(),
        role,
        department: department.trim() || null,
        password,
      });
      if (!res.ok) {
        setError(res.error?.message ?? 'The user could not be created.');
        return;
      }
      toast('success', 'User created', `${fullName.trim()} can now sign in as ${ROLE_LABELS[role]}.`);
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
      title="Add user"
      description={IS_PREVIEW ? 'Preview mode: the user is stored in the local preview database.' : 'Supabase mode: the user is created in Supabase Authentication and linked to your organization.'}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="add-user-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <UserPlus className="h-4 w-4" />} {saving ? 'Creating…' : 'Create user'}
          </button>
        </>
      }
    >
      <form id="add-user-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="user-name" required>
            <input id="user-name" className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} />
          </Field>
          <Field label="Email address" htmlFor="user-email" required>
            <input id="user-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={160} />
          </Field>
          <Field label="Role" htmlFor="user-role" required hint={ROLE_DESCRIPTIONS[role]}>
            <select id="user-role" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </Field>
          <Field label="Department" htmlFor="user-dept">
            <input id="user-dept" className="input" value={department} onChange={(e) => setDepartment(e.target.value)} maxLength={100} />
          </Field>
          <Field label="Initial password" htmlFor="user-password" required hint="At least 8 characters. Share it securely; the user can change it later." className="sm:col-span-2">
            <input id="user-password" type="text" className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function entityLabel(ref: MemoryReference, data: ReturnType<typeof useWorkspace>['data']): string {
  if (ref.entity_type === 'feedback') {
    const f = data.feedback.find((x) => x.id === ref.entity_id);
    return f ? `${f.customer_ref} — ${excerpt(f.description, 50)}` : 'Deleted feedback';
  }
  if (ref.entity_type === 'incident') {
    const i = data.incidents.find((x) => x.id === ref.entity_id);
    return i ? `${i.incident_code} — ${i.title}` : 'Deleted incident';
  }
  const r = data.resolutions.find((x) => x.id === ref.entity_id);
  return r ? `${r.title}` : 'Deleted resolution';
}

export default function SettingsPage() {
  const { profile, refreshProfile } = useAuth();
  const { data, loading, refresh } = useWorkspace();
  const { toast } = useToast();
  const isAdmin = profile?.role === 'admin';
  const canWrite = !!profile && profile.role !== 'viewer';

  const [tab, setTab] = useState('users');
  const [addOpen, setAddOpen] = useState(false);
  const [roleBusy, setRoleBusy] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);

  const [orgName, setOrgName] = useState('');
  const [orgDomain, setOrgDomain] = useState('');
  const [orgSaving, setOrgSaving] = useState(false);
  const [orgError, setOrgError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResult | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [syncing, setSyncing] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [syncLog, setSyncLog] = useState<Array<{ id: string; label: string; ok: boolean; message: string }>>([]);

  useEffect(() => {
    if (data.organization) {
      setOrgName(data.organization.name);
      setOrgDomain(data.organization.domain ?? '');
    }
  }, [data.organization]);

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

  const changeRole = async (target: Profile, role: Role) => {
    if (!profile || !isAdmin) return;
    setRoleBusy(target.id);
    setRoleError(null);
    try {
      await repo.update('profiles', target.id, { role });
      await logActivity(profile, 'user.updated', 'profile', target.id, { title: `${target.full_name} role changed to ${ROLE_LABELS[role]}`, email: target.email });
      toast('success', 'Role updated', `${target.full_name} is now ${ROLE_LABELS[role]}.`);
      await refresh();
      if (target.id === profile.id) await refreshProfile();
    } catch (err) {
      setRoleError(errorText(err));
    } finally {
      setRoleBusy(null);
    }
  };

  const saveOrganization = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || !data.organization || !isAdmin) return;
    if (orgName.trim().length < 2) {
      setOrgError('Organization name is required.');
      return;
    }
    setOrgSaving(true);
    setOrgError(null);
    try {
      await repo.update('organizations', data.organization.id, { name: orgName.trim(), domain: orgDomain.trim() || null });
      await logActivity(profile, 'organization.updated', 'organization', data.organization.id, { title: 'Organization settings updated' });
      toast('success', 'Organization updated');
      await refresh();
    } catch (err) {
      setOrgError(errorText(err));
    } finally {
      setOrgSaving(false);
    }
  };

  const retryOne = async (ref: MemoryReference) => {
    if (!canWrite) return;
    setRetryingId(ref.id);
    setSyncLog([]);
    try {
      const result = await retainInHindsight(ref.entity_type, ref.entity_id);
      setSyncLog([{ id: ref.id, label: entityLabel(ref, data), ok: !!result.ok, message: result.ok ? result.message ?? 'Retained in Hindsight.' : `${result.error?.message ?? 'Retain failed'}${result.error?.details ? ` — ${result.error.details}` : ''}` }]);
      const rt = retentionFeedback(result);
      toast(rt.tone, rt.title, rt.description);
      await refresh();
      await loadHealth();
    } finally {
      setRetryingId(null);
    }
  };

  const syncPending = async () => {
    if (!canWrite || syncing) return;
    const targets = data.memoryRefs.filter((r) => r.sync_status === 'pending' || r.sync_status === 'failed');
    if (targets.length === 0) {
      toast('info', 'Nothing to sync', 'All memory references are already synced.');
      return;
    }
    setSyncing(true);
    setProgress({ done: 0, total: targets.length });
    setSyncLog([]);
    let okCount = 0;
    let failCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const ref = targets[i];
      const label = entityLabel(ref, data);
      const result = await retainInHindsight(ref.entity_type, ref.entity_id);
      if (result.ok) okCount += 1;
      else failCount += 1;
      setSyncLog((prev) => [
        ...prev,
        {
          id: ref.id,
          label,
          ok: !!result.ok,
          message: result.ok ? result.message ?? 'Retained in Hindsight.' : `${result.error?.message ?? 'Retain failed'}${result.error?.details ? ` — ${result.error.details}` : ''}`,
        },
      ]);
      setProgress({ done: i + 1, total: targets.length });
    }
    await refresh();
    await loadHealth();
    setSyncing(false);
    if (okCount > 0 && failCount === 0) toast('success', 'Sync complete', `${okCount} records were retained in Hindsight.`);
    else if (okCount > 0) toast('error', 'Some memories were not synced', `${okCount} synced, ${failCount} failed.`);
    else toast('error', 'No memories were synced', `${failCount} retain call${failCount === 1 ? '' : 's'} failed. Records stay saved in the database.`);
  };

  if (loading || !profile) return <div className="card p-8 text-sm text-ink-secondary">Loading settings…</div>;

  const failedRefs = data.memoryRefs.filter((r) => r.sync_status === 'failed');
  const pendingRefs = data.memoryRefs.filter((r) => r.sync_status === 'pending');
  const hindsightStatus = health?.hindsight?.status;

  return (
    <div>
      <PageHeader
        icon={Server}
        title="Users, Roles and System Health"
        description="Manage users and roles, organization settings, the active Hindsight memory bank, and integration diagnostics for Supabase, Hindsight and Gemini."
      />

      <div className="mb-4">
        <Tabs
          tabs={[
            { id: 'users', label: 'Users & roles', icon: Users, count: data.profiles.length },
            { id: 'organization', label: 'Organization', icon: Building2 },
            { id: 'health', label: 'Integrations & health', icon: HeartPulse },
            { id: 'sync', label: 'Sync diagnostics', icon: CloudUpload, count: failedRefs.length },
          ]}
          active={tab}
          onChange={setTab}
        />
      </div>

      {tab === 'users' && (
        <div className="space-y-4">
          {!isAdmin && <Alert tone="info">Only administrators can change roles or create users. You can still view the user list.</Alert>}
          {roleError && <Alert tone="error">{roleError}</Alert>}

          <Card className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Organization users</h2>
                <p className="mt-0.5 text-xs text-ink-secondary">Role rules are enforced by the server and by Supabase Row Level Security, not only by this screen.</p>
              </div>
              <button type="button" className="btn-primary shrink-0" onClick={() => setAddOpen(true)} disabled={!isAdmin} title={!isAdmin ? 'Only administrators can add users.' : undefined}>
                <UserPlus className="h-4 w-4" /> Add user
              </button>
            </div>
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="min-w-full divide-y divide-line">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="table-head">User</th>
                    <th className="table-head">Role</th>
                    <th className="table-head">Department</th>
                    <th className="table-head">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-white">
                  {data.profiles.map((p) => (
                    <tr key={p.id}>
                      <td className="table-cell">
                        <p className="text-sm font-medium text-ink">{p.full_name} {p.id === profile.id && <span className="text-xs font-normal text-ink-muted">(you)</span>}</p>
                        <p className="text-xs text-ink-muted">{p.email}</p>
                      </td>
                      <td className="table-cell">
                        {isAdmin ? (
                          <select
                            className="input w-40 py-1.5 text-xs"
                            value={p.role}
                            disabled={roleBusy === p.id}
                            onChange={(e) => void changeRole(p, e.target.value as Role)}
                            aria-label={`Role for ${p.full_name}`}
                          >
                            {ROLES.map((r) => (
                              <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                            ))}
                          </select>
                        ) : (
                          <Badge className="bg-primary-50 text-primary ring-1 ring-inset ring-primary/15">{ROLE_LABELS[p.role]}</Badge>
                        )}
                      </td>
                      <td className="table-cell text-xs text-ink-secondary">{p.department ?? '—'}</td>
                      <td className="table-cell whitespace-nowrap text-xs text-ink-secondary">{formatDate(p.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {ROLES.map((r) => (
              <Card key={r} className="p-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <p className="text-sm font-semibold text-ink">{ROLE_LABELS[r]}</p>
                  <Badge className="ml-auto bg-slate-100 text-slate-600">{data.profiles.filter((p) => p.role === r).length} users</Badge>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{ROLE_DESCRIPTIONS[r]}</p>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'organization' && (
        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Organization settings</h2>
            <p className="mt-0.5 text-xs text-ink-secondary">Only administrators can edit organization details.</p>
            {orgError && <Alert tone="error" className="mt-3">{orgError}</Alert>}
            <form onSubmit={saveOrganization} className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2" noValidate>
              <Field label="Organization name" htmlFor="org-name" required>
                <input id="org-name" className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} disabled={!isAdmin} maxLength={120} />
              </Field>
              <Field label="Domain" htmlFor="org-domain" hint="Used for reference. Not enforced for sign-in in this version.">
                <input id="org-domain" className="input" value={orgDomain} onChange={(e) => setOrgDomain(e.target.value)} disabled={!isAdmin} maxLength={120} placeholder="example.com" />
              </Field>
              <div className="sm:col-span-2">
                <button type="submit" className="btn-primary" disabled={!isAdmin || orgSaving}>
                  {orgSaving ? <Spinner /> : <CheckCircle2 className="h-4 w-4" />} Save organization
                </button>
              </div>
            </form>
          </Card>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-violet" />
                <h2 className="text-sm font-semibold text-ink">Active Hindsight memory bank</h2>
              </div>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-3 border-b border-line pb-2"><dt className="text-ink-secondary">Bank ID</dt><dd className="font-mono font-semibold text-ink">{MEMORY_BANK_ID}</dd></div>
                <div className="flex items-center justify-between gap-3 border-b border-line pb-2"><dt className="text-ink-secondary">API base URL</dt><dd className="font-mono text-xs text-ink">https://api.hindsight.vectorize.io</dd></div>
                <div className="flex items-center justify-between gap-3 border-b border-line pb-2"><dt className="text-ink-secondary">Status</dt><dd>{healthLoading ? <Spinner /> : hindsightStatus ? <Badge className={HEALTH_CLASSES[hindsightStatus]}>{hindsightStatus}</Badge> : '—'}</dd></div>
                <div className="flex items-center justify-between gap-3"><dt className="text-ink-secondary">Synced records</dt><dd className="tabular-nums font-semibold text-ink">{stats.synced}/{stats.total}</dd></div>
              </dl>
              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-ink-secondary">
                This demonstration uses one organization and the existing <span className="font-mono">{MEMORY_BANK_ID}</span> bank. For future multi-organization deployment, give each organization its own Hindsight bank and resolve the bank from the organization record. A shared memory bank is <strong>not</strong> an organization-level security boundary.
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-primary" />
                <h2 className="text-sm font-semibold text-ink">Data backend mode</h2>
              </div>
              <div className={`mt-3 rounded-xl border p-3.5 text-sm leading-relaxed ${IS_PREVIEW ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>
                {IS_PREVIEW ? (
                  <>
                    <p className="font-semibold">Preview mode: local SQLite (preview only)</p>
                    <p className="mt-1 text-xs">Auth, data and role checks run in the local preview server. This is <strong>not Supabase</strong>. It uses the same tables and columns as the Supabase schema so the app can move to Supabase without a rewrite.</p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">Production mode: Supabase</p>
                    <p className="mt-1 text-xs">Supabase Auth, PostgreSQL and Row Level Security protect all records. Hindsight and Gemini calls run in Supabase Edge Functions.</p>
                  </>
                )}
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-ink-secondary">
                <li>• Structured records: {IS_PREVIEW ? 'preview SQLite file' : 'Supabase PostgreSQL'}</li>
                <li>• Authentication: {IS_PREVIEW ? 'preview sessions' : 'Supabase Auth'}</li>
                <li>• Access control: {IS_PREVIEW ? 'server-side role checks (preview)' : 'Supabase Row Level Security'}</li>
                <li>• Long-term memory: Hindsight Cloud ({MEMORY_BANK_ID}) — real API in both modes</li>
                <li>• AI reasoning: Gemini via server-side function — real API in both modes</li>
              </ul>
            </Card>
          </div>
        </div>
      )}

      {tab === 'health' && (
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><HeartPulse className="h-4 w-4 text-primary" /> Integration diagnostics</h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Honest status only: Connected, Degraded, Unavailable or Not Configured. No secrets are returned.
                  {health?.checkedAt ? ` Last checked ${formatDate(health.checkedAt, true)}.` : ''}
                </p>
              </div>
              <button type="button" className="btn-secondary shrink-0" onClick={() => void loadHealth()} disabled={healthLoading}>
                {healthLoading ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Re-run health check
              </button>
            </div>
            {healthError && <Alert tone="error" className="mt-3" title="Health check request failed">{healthError}</Alert>}
            {health && (
              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
                {/* Database */}
                <div className="rounded-xl border border-line p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><Database className="h-4 w-4 text-primary" /><p className="text-sm font-semibold text-ink">Database</p></div>
                    <Badge className={HEALTH_CLASSES[health.database.status]}>{health.database.status}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{health.database.detail}</p>
                  <p className="mt-2 text-[11px] text-ink-muted">Mode: <span className="font-mono">{health.mode}</span></p>
                </div>
                {/* Hindsight */}
                <div className="rounded-xl border border-line p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><CloudUpload className="h-4 w-4 text-violet" /><p className="text-sm font-semibold text-ink">Hindsight Cloud</p></div>
                    <Badge className={HEALTH_CLASSES[health.hindsight.status]}>{health.hindsight.status}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{health.hindsight.detail}</p>
                  <dl className="mt-2 space-y-1 text-[11px] text-ink-muted">
                    <div className="flex justify-between gap-2"><dt>Credential</dt><dd className="font-medium text-ink-secondary">{health.hindsight.configured ? 'Configured (value hidden)' : 'Not set'}</dd></div>
                    <div className="flex justify-between gap-2"><dt>Bank</dt><dd className="font-mono text-ink-secondary">{health.hindsight.bankId}</dd></div>
                    {health.hindsight.bankFound !== undefined && <div className="flex justify-between gap-2"><dt>Bank found</dt><dd className="text-ink-secondary">{health.hindsight.bankFound ? 'Yes' : 'No'}</dd></div>}
                    {typeof health.hindsight.factCount === 'number' && <div className="flex justify-between gap-2"><dt>Stored facts</dt><dd className="text-ink-secondary">{health.hindsight.factCount}</dd></div>}
                    {typeof health.hindsight.latencyMs === 'number' && <div className="flex justify-between gap-2"><dt>Latency</dt><dd className="text-ink-secondary">{health.hindsight.latencyMs} ms</dd></div>}
                  </dl>
                </div>
                {/* Gemini */}
                <div className="rounded-xl border border-line p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-violet" /><p className="text-sm font-semibold text-ink">Gemini (AI reasoning)</p></div>
                    <Badge className={HEALTH_CLASSES[health.llm.status]}>{health.llm.status}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{health.llm.detail}</p>
                  <dl className="mt-2 space-y-1 text-[11px] text-ink-muted">
                    <div className="flex justify-between gap-2"><dt>Credential</dt><dd className="font-medium text-ink-secondary">{health.llm.configured ? 'Configured (value hidden)' : 'Not set'}</dd></div>
                    <div className="flex justify-between gap-2"><dt>Model</dt><dd className="font-mono text-ink-secondary">{health.llm.model}</dd></div>
                    {typeof health.llm.latencyMs === 'number' && <div className="flex justify-between gap-2"><dt>Latency</dt><dd className="text-ink-secondary">{health.llm.latencyMs} ms</dd></div>}
                    <div className="flex justify-between gap-2"><dt>Secret name</dt><dd className="font-mono text-ink-secondary">LLM_API_KEY</dd></div>
                  </dl>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Where to put secrets safely</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3 text-xs leading-relaxed text-ink-secondary">
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-ink">Preview mode (this computer)</p>
                <p className="mt-1">Put <span className="font-mono">HINDSIGHT_API_KEY</span> and <span className="font-mono">LLM_API_KEY</span> in <span className="font-mono">.env</span> or in the project Secrets panel. Restart the server after adding them. Never use a <span className="font-mono">VITE_</span> prefix.</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-ink">Supabase Edge Functions</p>
                <p className="mt-1">Set them as Edge Function secrets: <span className="font-mono">npx supabase secrets set HINDSIGHT_API_KEY=… LLM_API_KEY=…</span>. The function reads them on the server. They never reach the browser.</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <p className="font-semibold text-ink">Browser build variables</p>
                <p className="mt-1">Only <span className="font-mono">VITE_SUPABASE_URL</span> and the public <span className="font-mono">VITE_SUPABASE_ANON_KEY</span> belong in the frontend build. Row Level Security protects data with the anon key.</p>
              </div>
            </div>
          </Card>
        </div>
      )}

      {tab === 'sync' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { label: 'Memory references', value: stats.total, cls: 'text-ink' },
              { label: 'Synced', value: stats.synced, cls: 'text-resolved' },
              { label: 'Pending', value: stats.pending, cls: 'text-ink-secondary' },
              { label: 'Failed', value: stats.failed, cls: 'text-critical' },
            ].map((s) => (
              <Card key={s.label} className="p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{s.label}</p>
                <p className={`mt-1 text-2xl font-bold tabular-nums ${s.cls}`}>{s.value}</p>
              </Card>
            ))}
          </div>

          <Card className="p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-ink">Memory synchronization</h2>
                <p className="mt-0.5 text-xs text-ink-secondary">Retry failed or pending records through the documented Hindsight Retain endpoint. Safe to retry: each record uses a stable Hindsight document ID, so a retry replaces instead of duplicating.</p>
              </div>
              <button type="button" className="btn-primary shrink-0" onClick={() => void syncPending()} disabled={!canWrite || syncing || stats.pending + stats.failed === 0}>
                {syncing ? <Spinner /> : <RotateCw className="h-4 w-4" />}
                {syncing ? `Syncing ${progress.done}/${progress.total}…` : `Sync pending & failed (${stats.pending + stats.failed})`}
              </button>
            </div>
            {syncing && progress.total > 0 && (
              <div className="mt-4">
                <div className="mb-1 flex justify-between text-xs text-ink-secondary"><span>Retaining records in Hindsight…</span><span>{progress.done}/{progress.total}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} /></div>
              </div>
            )}
            {syncLog.length > 0 && (
              <div className="mt-4 max-h-56 overflow-y-auto rounded-xl border border-line bg-slate-50 p-3">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-muted">Sync log</p>
                <ul className="space-y-1.5">
                  {syncLog.map((line) => (
                    <li key={line.id} className="flex items-start gap-2 text-xs">
                      <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${line.ok ? 'bg-resolved' : 'bg-critical'}`} />
                      <span><span className="font-medium text-ink">{line.label}</span><span className={line.ok ? 'text-resolved' : 'text-critical'}> — {line.message}</span></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Failed synchronization records</h2>
            <p className="mt-0.5 text-xs text-ink-secondary">The structured record is safe. Only the Hindsight copy failed.</p>
            {failedRefs.length === 0 ? (
              <div className="mt-3"><Alert tone="success">No failed memory synchronizations.</Alert></div>
            ) : (
              <ul className="mt-3 space-y-2">
                {failedRefs.map((ref) => (
                  <li key={ref.id} className="flex flex-col gap-2 rounded-xl border border-red-200 bg-red-50/50 p-3.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{entityLabel(ref, data)}</p>
                      <p className="mt-0.5 text-xs capitalize text-ink-muted">{ref.entity_type} · bank {ref.hindsight_bank_id} · {formatRelative(ref.created_at)}</p>
                      <p className="mt-1 break-words text-xs text-critical">{ref.error_message ?? 'Unknown error'}</p>
                    </div>
                    <button type="button" className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs" onClick={() => void retryOne(ref)} disabled={!canWrite || syncing || retryingId === ref.id}>
                      {retryingId === ref.id ? <Spinner /> : <RotateCw className="h-3.5 w-3.5" />} Retry
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold text-ink">Pending synchronization records</h2>
            {pendingRefs.length === 0 ? (
              <p className="mt-2 text-sm text-ink-secondary">No records are waiting for Hindsight retain.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {pendingRefs.map((ref) => (
                  <li key={ref.id} className="flex flex-col gap-2 rounded-xl border border-line p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{entityLabel(ref, data)}</p>
                      <p className="mt-0.5 text-xs capitalize text-ink-muted">{ref.entity_type} · queued {formatRelative(ref.created_at)}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <SyncBadge status={ref.sync_status} error={ref.error_message} />
                      <button type="button" className="btn-secondary px-2.5 py-1.5 text-xs" onClick={() => void retryOne(ref)} disabled={!canWrite || syncing || retryingId === ref.id}>
                        {retryingId === ref.id ? <Spinner /> : <CloudUpload className="h-3.5 w-3.5" />} Retain now
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <AddUserModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
