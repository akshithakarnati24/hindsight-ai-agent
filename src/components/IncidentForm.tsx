import { useEffect, useState, type FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useWorkspace } from '../lib/workspace';
import { useToast } from '../lib/toast';
import { CATEGORIES, INCIDENT_STATUSES, INCIDENT_STATUS_LABELS, SEVERITIES, SEVERITY_LABELS, ROLE_LABELS } from '../lib/constants';
import { createIncident, errorText, linkFeedbackToIncident, nextIncidentCode, retentionFeedback } from '../lib/actions';
import type { Feedback, Incident, IncidentStatus, Severity } from '../lib/types';
import { Alert, Field, Modal, Spinner } from './ui';

export interface NewIncidentModalProps {
  open: boolean;
  onClose: () => void;
  initial?: Partial<Pick<Incident, 'title' | 'description' | 'product_id' | 'category' | 'os_version' | 'severity' | 'status'>>;
  sourceFeedback?: Feedback | null;
  onCreated?: (incident: Incident) => void;
}

export function NewIncidentModal({ open, onClose, initial, sourceFeedback, onCreated }: NewIncidentModalProps) {
  const { profile } = useAuth();
  const { data, refresh } = useWorkspace();
  const { toast } = useToast();
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [productId, setProductId] = useState('');
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [severity, setSeverity] = useState<Severity>('high');
  const [status, setStatus] = useState<IncidentStatus>('open');
  const [osVersion, setOsVersion] = useState('');
  const [description, setDescription] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [suspected, setSuspected] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode(nextIncidentCode(data.incidents));
    setTitle(initial?.title ?? (sourceFeedback ? `${sourceFeedback.category}` : ''));
    setProductId(initial?.product_id ?? sourceFeedback?.product_id ?? data.products[0]?.id ?? '');
    setCategory(initial?.category ?? sourceFeedback?.category ?? CATEGORIES[0]);
    setSeverity(initial?.severity ?? sourceFeedback?.severity ?? 'high');
    setStatus(initial?.status ?? 'open');
    setOsVersion(initial?.os_version ?? sourceFeedback?.os_version ?? data.products[0]?.current_os_version ?? '');
    setDescription(initial?.description ?? sourceFeedback?.description ?? '');
    setAssignedTo('');
    setSuspected('');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!profile) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !title.trim() || !productId || !description.trim()) {
      setError('Incident code, title, product and description are required.');
      return;
    }
    if (data.incidents.some((i) => i.incident_code.toLowerCase() === code.trim().toLowerCase())) {
      setError('This incident code already exists. Use a unique code.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { incident, retention } = await createIncident(profile, {
        incident_code: code,
        title,
        product_id: productId,
        category,
        severity,
        status,
        os_version: osVersion,
        description,
        assigned_to: assignedTo || null,
        suspected_root_cause: suspected || null,
      });
      let finalRetention = retention;
      if (sourceFeedback) {
        try {
          const linked = await linkFeedbackToIncident(profile, incident, sourceFeedback);
          finalRetention = linked.retention;
        } catch (linkErr) {
          toast('error', 'Incident saved, but the feedback link failed', errorText(linkErr));
        }
      }
      const fb = retentionFeedback(finalRetention);
      toast(fb.tone, fb.title, fb.description);
      await refresh();
      onCreated?.(incident);
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const investigators = data.profiles.filter((p) => p.role === 'investigator' || p.role === 'admin');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={sourceFeedback ? 'Create incident from feedback' : 'New incident'}
      description={sourceFeedback ? `The new incident will be linked to feedback ${sourceFeedback.customer_ref}.` : 'The incident is saved in the database first, then retained in Hindsight.'}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" form="new-incident-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <Plus className="h-4 w-4" />}
            {saving ? 'Saving…' : 'Create incident'}
          </button>
        </>
      }
    >
      <form id="new-incident-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Incident code" htmlFor="inc-code" required>
            <input id="inc-code" className="input font-mono" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="Status" htmlFor="inc-status">
            <select id="inc-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
              {INCIDENT_STATUSES.map((s) => (
                <option key={s} value={s}>{INCIDENT_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Title" htmlFor="inc-title" required className="sm:col-span-2">
            <input id="inc-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short summary of the problem" maxLength={160} />
          </Field>
          <Field label="Product" htmlFor="inc-product" required>
            <select
              id="inc-product"
              className="input"
              value={productId}
              onChange={(e) => {
                setProductId(e.target.value);
                const p = data.products.find((x) => x.id === e.target.value);
                if (p?.current_os_version && !osVersion) setOsVersion(p.current_os_version);
              }}
            >
              <option value="">Select a product…</option>
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>{p.model_name}</option>
              ))}
            </select>
          </Field>
          <Field label="OS version" htmlFor="inc-os" required>
            <input id="inc-os" className="input" value={osVersion} onChange={(e) => setOsVersion(e.target.value)} placeholder="e.g. v4.1.2" />
          </Field>
          <Field label="Category" htmlFor="inc-category" required>
            <select id="inc-category" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="Severity" htmlFor="inc-severity" required>
            <select id="inc-severity" className="input" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>{SEVERITY_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Assign to" htmlFor="inc-assignee">
            <select id="inc-assignee" className="input" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
              <option value="">Unassigned</option>
              {investigators.map((p) => (
                <option key={p.id} value={p.id}>{p.full_name} ({ROLE_LABELS[p.role]})</option>
              ))}
            </select>
          </Field>
          <Field label="Description" htmlFor="inc-description" required className="sm:col-span-2">
            <textarea id="inc-description" className="input min-h-[96px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} />
          </Field>
          <Field label="Suspected root cause (unverified)" htmlFor="inc-suspected" className="sm:col-span-2" hint="Optional. This stays unverified until a human approves a resolution.">
            <textarea id="inc-suspected" className="input min-h-[64px]" value={suspected} onChange={(e) => setSuspected(e.target.value)} maxLength={1000} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

export function NewProductModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile } = useAuth();
  const { refresh } = useWorkspace();
  const { toast } = useToast();
  const [modelName, setModelName] = useState('');
  const [sku, setSku] = useState('');
  const [hw, setHw] = useState('');
  const [os, setOs] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setModelName('');
      setSku('');
      setHw('');
      setOs('');
      setError(null);
    }
  }, [open]);

  if (!profile) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile || modelName.trim().length < 2) {
      setError('Model name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await repo.insert('products', {
        organization_id: profile.organization_id,
        model_name: modelName.trim(),
        sku: sku.trim() || null,
        hardware_revision: hw.trim() || null,
        current_os_version: os.trim() || null,
      });
      toast('success', 'Product added', `${modelName.trim()} is now available for feedback and incidents.`);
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
      title="Add product"
      description="Products are managed by administrators. They organize feedback, incidents and patterns."
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" form="new-product-form" className="btn-primary" disabled={saving}>
            {saving ? <Spinner /> : <Plus className="h-4 w-4" />} Add product
          </button>
        </>
      }
    >
      <form id="new-product-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Model name" htmlFor="prod-name" required>
          <input id="prod-name" className="input" value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder="e.g. Nova X3" />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="SKU" htmlFor="prod-sku">
            <input id="prod-sku" className="input" value={sku} onChange={(e) => setSku(e.target.value)} />
          </Field>
          <Field label="Hardware revision" htmlFor="prod-hw">
            <input id="prod-hw" className="input" value={hw} onChange={(e) => setHw(e.target.value)} />
          </Field>
          <Field label="Current OS version" htmlFor="prod-os">
            <input id="prod-os" className="input" value={os} onChange={(e) => setOs(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-ink-muted">
          <X className="mr-1 inline h-3 w-3" /> Product catalog changes need administrator rights.
        </p>
      </form>
    </Modal>
  );
}

// Imported lazily to avoid circular import in some bundlers.
import { repo } from '../lib/repo';
