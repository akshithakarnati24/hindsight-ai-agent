import { repo } from './repo';
import type { Feedback, Incident, Profile, Resolution, RetentionResult } from './types';

export function errorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unexpected error.';
}

export async function logActivity(
  profile: Profile,
  action: string,
  entityType: string | null,
  entityId: string | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await repo.insert('activity_logs', {
      organization_id: profile.organization_id,
      actor_id: profile.id,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details_json: details,
    });
  } catch (err) {
    // Logging must never break the main action. Safe logging only.
    console.warn('[activity] log failed:', errorText(err).slice(0, 140));
  }
}

/** Calls the server-side retain function. A failed retain never deletes the structured record. */
export async function retainInHindsight(
  entityType: 'feedback' | 'incident' | 'resolution',
  entityId: string,
): Promise<RetentionResult> {
  try {
    return await repo.rpc<RetentionResult>('hindsight-retain', { entityType, entityId });
  } catch (err) {
    return { ok: false, error: { code: 'request_failed', message: errorText(err) } };
  }
}

export function retentionFeedback(result: RetentionResult): { tone: 'success' | 'error'; title: string; description: string } {
  if (result.ok) {
    return {
      tone: 'success',
      title: 'Stored in Hindsight memory',
      description: result.message ?? `Retained in bank ${result.hindsight_bank_id ?? 'connect-ai-memory'}.`,
    };
  }
  const e = result.error;
  return {
    tone: 'error',
    title: 'Record saved, but Hindsight retain failed',
    description: `${e?.message ?? 'The Hindsight operation did not succeed.'}${e?.details ? ` Details: ${e.details}` : ''} The record is saved and queued as failed. Use Retry later.`,
  };
}

export interface CreateFeedbackInput {
  product_id: string;
  customer_ref: string;
  category: string;
  severity: Feedback['severity'];
  os_version: string;
  description: string;
}

export async function createFeedback(profile: Profile, input: CreateFeedbackInput): Promise<{ feedback: Feedback; retention: RetentionResult }> {
  const feedback = await repo.insert<Feedback>('feedback', {
    organization_id: profile.organization_id,
    product_id: input.product_id,
    customer_ref: input.customer_ref.trim(),
    category: input.category,
    severity: input.severity,
    os_version: input.os_version.trim(),
    description: input.description.trim(),
    status: 'new',
    is_demo: false,
    created_by: profile.id,
  });
  await logActivity(profile, 'feedback.created', 'feedback', feedback.id, {
    ref: feedback.customer_ref,
    title: `New feedback: ${feedback.category}`,
    severity: feedback.severity,
  });
  const retention = await retainInHindsight('feedback', feedback.id);
  if (retention.ok) {
    await logActivity(profile, 'memory.synced', 'feedback', feedback.id, { bank_id: retention.hindsight_bank_id });
  }
  return { feedback, retention };
}

export interface CreateIncidentInput {
  incident_code: string;
  title: string;
  product_id: string;
  category: string;
  severity: Incident['severity'];
  status: Incident['status'];
  os_version: string;
  description: string;
  assigned_to?: string | null;
  suspected_root_cause?: string | null;
}

export async function createIncident(profile: Profile, input: CreateIncidentInput): Promise<{ incident: Incident; retention: RetentionResult }> {
  const incident = await repo.insert<Incident>('incidents', {
    organization_id: profile.organization_id,
    incident_code: input.incident_code.trim(),
    title: input.title.trim(),
    product_id: input.product_id,
    category: input.category,
    severity: input.severity,
    status: input.status,
    os_version: input.os_version.trim(),
    description: input.description.trim(),
    assigned_to: input.assigned_to || null,
    suspected_root_cause: input.suspected_root_cause?.trim() || null,
    verified_root_cause: null,
    is_demo: false,
    created_by: profile.id,
  });
  await logActivity(profile, 'incident.created', 'incident', incident.id, {
    code: incident.incident_code,
    title: incident.title,
    severity: incident.severity,
  });
  const retention = await retainInHindsight('incident', incident.id);
  if (retention.ok) {
    await logActivity(profile, 'memory.synced', 'incident', incident.id, { bank_id: retention.hindsight_bank_id, code: incident.incident_code });
  }
  return { incident, retention };
}

export async function linkFeedbackToIncident(profile: Profile, incident: Incident, feedback: Feedback): Promise<{ retention: RetentionResult }> {
  await repo.insert('incident_feedback_links', {
    incident_id: incident.id,
    feedback_id: feedback.id,
  });
  if (feedback.status === 'new' || feedback.status === 'under_review') {
    await repo.update('feedback', feedback.id, { status: 'linked' });
  }
  await logActivity(profile, 'incident.updated', 'incident', incident.id, {
    code: incident.incident_code,
    title: `Linked feedback ${feedback.customer_ref}`,
  });
  // Re-retain the incident so Hindsight memory includes the linked feedback reference.
  const retention = await retainInHindsight('incident', incident.id);
  return { retention };
}

export async function unlinkFeedbackFromIncident(profile: Profile, incident: Incident, feedback: Feedback): Promise<void> {
  await repo.remove('incident_feedback_links', { incident_id: incident.id, feedback_id: feedback.id });
  if (feedback.status === 'linked') {
    await repo.update('feedback', feedback.id, { status: 'under_review' });
  }
  await logActivity(profile, 'incident.updated', 'incident', incident.id, {
    code: incident.incident_code,
    title: `Unlinked feedback ${feedback.customer_ref}`,
  });
  await retainInHindsight('incident', incident.id);
}

export interface VerifyResolutionInput {
  incident: Incident;
  title: string;
  root_cause_summary: string;
  corrective_action: string;
  preventive_action: string;
  reuse_count?: number;
}

/** Human-approved resolution: saved as verified, incident resolved, then retained in Hindsight. */
export async function verifyAndRetainResolution(
  profile: Profile,
  input: VerifyResolutionInput,
): Promise<{ resolution: Resolution; retention: RetentionResult; incidentRetention: RetentionResult }> {
  const now = new Date().toISOString();
  const resolution = await repo.insert<Resolution>('resolutions', {
    organization_id: profile.organization_id,
    incident_id: input.incident.id,
    title: input.title.trim(),
    root_cause_summary: input.root_cause_summary.trim(),
    corrective_action: input.corrective_action.trim(),
    preventive_action: input.preventive_action.trim(),
    effectiveness_status: 'verified',
    reuse_count: input.reuse_count ?? 0,
    approved_by: profile.id,
    approved_at: now,
    is_demo: false,
  });
  await repo.update('incidents', input.incident.id, {
    verified_root_cause: input.root_cause_summary.trim(),
    status: 'resolved',
    resolved_at: now,
  });
  await logActivity(profile, 'resolution.verified', 'resolution', resolution.id, {
    code: input.incident.incident_code,
    title: resolution.title,
  });
  const retention = await retainInHindsight('resolution', resolution.id);
  if (retention.ok) {
    await logActivity(profile, 'memory.synced', 'resolution', resolution.id, { bank_id: retention.hindsight_bank_id, title: resolution.title });
  }
  // Refresh the incident memory so it also includes the verified resolution.
  const incidentRetention = await retainInHindsight('incident', input.incident.id);
  return { resolution, retention, incidentRetention };
}

/** Next suggested incident code, based on existing codes for the organization. */
export function nextIncidentCode(incidents: Incident[]): string {
  const year = new Date().getFullYear();
  let max = 0;
  for (const incident of incidents) {
    const match = /^INC-\d{4}-(\d+)$/.exec(incident.incident_code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `INC-${year}-${String(max + 1).padStart(3, '0')}`;
}
