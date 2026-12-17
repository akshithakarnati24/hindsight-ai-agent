// Loads structured records and builds Hindsight Retain items for Edge Functions.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  buildFeedbackRetainItem,
  buildIncidentRetainItem,
  buildResolutionRetainItem,
  type MemoryEntityType,
} from '../memory.ts';
import type { RetainItem } from '../hindsight.ts';

export interface BuiltMemory {
  item: RetainItem;
  entityLabel: string;
}

export async function buildMemoryForEntity(
  admin: SupabaseClient,
  orgId: string,
  entityType: MemoryEntityType,
  entityId: string,
): Promise<BuiltMemory | null> {
  if (entityType === 'feedback') {
    const { data: f } = await admin.from('feedback').select('*').eq('id', entityId).eq('organization_id', orgId).maybeSingle();
    if (!f) return null;
    const { data: product } = f.product_id
      ? await admin.from('products').select('*').eq('id', f.product_id).eq('organization_id', orgId).maybeSingle()
      : { data: null };
    const { data: links } = await admin
      .from('incident_feedback_links')
      .select('incidents!inner(organization_id, incident_code)')
      .eq('feedback_id', entityId)
      .eq('incidents.organization_id', orgId);
    const incidentCodes = ((links ?? []) as Array<{ incidents?: { incident_code?: string } }>)
      .map((l) => l.incidents?.incident_code)
      .filter((c): c is string => typeof c === 'string');
    const item = buildFeedbackRetainItem(
      {
        id: f.id, customer_ref: f.customer_ref, category: f.category, severity: f.severity,
        os_version: f.os_version ?? '', description: f.description, status: f.status, created_at: f.created_at,
      },
      product,
      incidentCodes,
    );
    return { item, entityLabel: `feedback ${f.customer_ref}` };
  }

  if (entityType === 'incident') {
    const { data: i } = await admin.from('incidents').select('*').eq('id', entityId).eq('organization_id', orgId).maybeSingle();
    if (!i) return null;
    const { data: product } = i.product_id
      ? await admin.from('products').select('*').eq('id', i.product_id).eq('organization_id', orgId).maybeSingle()
      : { data: null };
    const { data: resolutions } = await admin.from('resolutions').select('*').eq('incident_id', entityId).eq('organization_id', orgId).order('created_at', { ascending: false });
    const { data: links } = await admin.from('incident_feedback_links').select('feedback:feedback_id(customer_ref)').eq('incident_id', entityId);
    const refs = ((links ?? []) as Array<{ feedback?: { customer_ref?: string } | null }>)
      .map((l) => l.feedback?.customer_ref)
      .filter((r): r is string => typeof r === 'string');
    const item = buildIncidentRetainItem(
      {
        id: i.id, incident_code: i.incident_code, title: i.title, category: i.category, severity: i.severity,
        status: i.status, os_version: i.os_version ?? '', description: i.description,
        suspected_root_cause: i.suspected_root_cause, verified_root_cause: i.verified_root_cause,
        created_at: i.created_at, resolved_at: i.resolved_at,
      },
      product,
      (resolutions ?? []) as never,
      refs,
    );
    return { item, entityLabel: `incident ${i.incident_code}` };
  }

  if (entityType === 'resolution') {
    const { data: r } = await admin.from('resolutions').select('*').eq('id', entityId).eq('organization_id', orgId).maybeSingle();
    if (!r) return null;
    const { data: incident } = await admin.from('incidents').select('*').eq('id', r.incident_id).eq('organization_id', orgId).maybeSingle();
    const { data: product } = incident?.product_id
      ? await admin.from('products').select('*').eq('id', incident.product_id).eq('organization_id', orgId).maybeSingle()
      : { data: null };
    const item = buildResolutionRetainItem(
      {
        id: r.id, title: r.title, root_cause_summary: r.root_cause_summary, corrective_action: r.corrective_action,
        preventive_action: r.preventive_action, effectiveness_status: r.effectiveness_status,
        reuse_count: Number(r.reuse_count ?? 0), approved_at: r.approved_at, created_at: r.created_at,
      },
      incident
        ? {
            id: incident.id, incident_code: incident.incident_code, title: incident.title, category: incident.category,
            severity: incident.severity, status: incident.status, os_version: incident.os_version ?? '',
            description: incident.description, suspected_root_cause: incident.suspected_root_cause,
            verified_root_cause: incident.verified_root_cause, created_at: incident.created_at, resolved_at: incident.resolved_at,
          }
        : null,
      product,
    );
    return { item, entityLabel: `resolution "${r.title}"` };
  }

  return null;
}

export async function edgeLogActivity(
  admin: SupabaseClient,
  actor: { id: string | null; organization_id: string },
  action: string,
  entityType: string | null,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  try {
    await admin.from('activity_logs').insert({
      organization_id: actor.organization_id,
      actor_id: actor.id ?? null,
      action,
      entity_type: entityType,
      entity_id: entityId,
      details_json: details,
    });
  } catch {
    // Activity logging is best-effort and must never break the main operation.
  }
}
