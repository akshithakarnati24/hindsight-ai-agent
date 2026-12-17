import type { RetainItem } from './hindsight.ts';

export type MemoryEntityType = 'feedback' | 'incident' | 'resolution';

export const MEMORY_CONTEXT = 'CONNECT AI organizational memory — smartphone manufacturing quality, incidents and resolutions';

/**
 * Tenant tag required by Hindsight Recall. Every retain path MUST go through
 * retainForOrganization() (or this helper) so that no memory is stored untagged:
 * recall filters out memories without an exact organization_id match (fail closed).
 */
export function withOrganization(item: RetainItem, organizationId: string): RetainItem {
  const org = organizationId.trim();
  if (!org) throw new Error('organizationId is required to tag a memory for Hindsight.');
  return {
    ...item,
    metadata: { ...(item.metadata ?? {}), organization_id: org },
  };
}

export function memoryDocumentId(entityType: MemoryEntityType, entityId: string): string {
  return `connectai-${entityType}-${entityId}`;
}

export function memoryIdempotencyKey(entityType: MemoryEntityType, entityId: string): string {
  return `${entityType}:${entityId}`;
}

export interface ProductInfo {
  model_name: string;
  sku?: string | null;
  hardware_revision?: string | null;
  current_os_version?: string | null;
}

export interface FeedbackMemoryInput {
  id: string;
  customer_ref: string;
  category: string;
  severity: string;
  os_version: string;
  description: string;
  status: string;
  created_at: string;
}

export interface IncidentMemoryInput {
  id: string;
  incident_code: string;
  title: string;
  category: string;
  severity: string;
  status: string;
  os_version: string;
  description: string;
  suspected_root_cause: string | null;
  verified_root_cause: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ResolutionMemoryInput {
  id: string;
  title: string;
  root_cause_summary: string;
  corrective_action: string;
  preventive_action: string;
  effectiveness_status: string;
  reuse_count: number;
  approved_at: string | null;
  created_at: string;
}

function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function productLine(product: ProductInfo | null | undefined): string {
  if (!product) return 'Product: not specified.';
  const parts = [product.model_name];
  if (product.sku) parts.push(`SKU ${product.sku}`);
  if (product.hardware_revision) parts.push(`hardware revision ${product.hardware_revision}`);
  return `Product: ${parts.join(', ')}.`;
}

export function buildFeedbackRetainItem(
  f: FeedbackMemoryInput,
  product: ProductInfo | null | undefined,
  linkedIncidentCodes: string[],
): RetainItem {
  const content = [
    `Customer feedback ${f.customer_ref} for ${product?.model_name ?? 'an unspecified product'} (OS ${f.os_version}).`,
    productLine(product),
    `Category: ${f.category}. Severity: ${f.severity}. Status: ${f.status}.`,
    `Complaint: "${clean(f.description)}"`,
    linkedIncidentCodes.length ? `Linked incidents: ${linkedIncidentCodes.join(', ')}.` : 'No linked incident at the time of retention.',
    `Received on ${f.created_at.slice(0, 10)}.`,
  ].join('\n');
  return {
    content,
    context: MEMORY_CONTEXT,
    timestamp: f.created_at || undefined,
    document_id: memoryDocumentId('feedback', f.id),
    metadata: {
      entity_type: 'feedback',
      entity_id: f.id,
      customer_ref: f.customer_ref,
      product: product?.model_name ?? '',
      category: f.category,
      severity: f.severity,
      os_version: f.os_version,
    },
  };
}

export function buildIncidentRetainItem(
  i: IncidentMemoryInput,
  product: ProductInfo | null | undefined,
  resolutions: ResolutionMemoryInput[],
  linkedFeedbackRefs: string[],
): RetainItem {
  const lines = [
    `Incident ${i.incident_code}: "${clean(i.title)}".`,
    productLine(product),
    `Software version: ${i.os_version}. Category: ${i.category}. Severity: ${i.severity}. Status: ${i.status}.`,
    `Description: ${clean(i.description)}`,
  ];
  if (i.suspected_root_cause) lines.push(`Suspected root cause (unverified at intake): ${clean(i.suspected_root_cause)}`);
  if (i.verified_root_cause) lines.push(`Verified root cause: ${clean(i.verified_root_cause)}`);
  if (linkedFeedbackRefs.length) lines.push(`Linked customer feedback: ${linkedFeedbackRefs.join(', ')}.`);
  if (resolutions.length) {
    for (const r of resolutions) {
      lines.push(
        `${r.effectiveness_status === 'verified' ? 'Verified resolution' : 'Resolution'} "${clean(r.title)}": Root cause summary: ${clean(r.root_cause_summary)}. Corrective action: ${clean(r.corrective_action)}. Preventive action: ${clean(r.preventive_action)}. Effectiveness: ${r.effectiveness_status}.`,
      );
    }
  } else {
    lines.push('No resolution has been documented for this incident yet.');
  }
  lines.push(`Reported on ${i.created_at.slice(0, 10)}${i.resolved_at ? `; resolved on ${i.resolved_at.slice(0, 10)}` : '; not yet resolved'}.`);
  return {
    content: lines.join('\n'),
    context: MEMORY_CONTEXT,
    timestamp: i.created_at || undefined,
    document_id: memoryDocumentId('incident', i.id),
    metadata: {
      entity_type: 'incident',
      entity_id: i.id,
      incident_code: i.incident_code,
      product: product?.model_name ?? '',
      category: i.category,
      severity: i.severity,
      status: i.status,
      os_version: i.os_version,
    },
  };
}

export function buildResolutionRetainItem(
  r: ResolutionMemoryInput,
  incident: IncidentMemoryInput | null,
  product: ProductInfo | null | undefined,
): RetainItem {
  const lines = [
    `${r.effectiveness_status === 'verified' ? 'Verified resolution' : 'Resolution'} "${clean(r.title)}"${incident ? ` for incident ${incident.incident_code} ("${clean(incident.title)}")` : ''}.`,
    productLine(product),
    incident ? `Software version: ${incident.os_version}. Category: ${incident.category}. Severity: ${incident.severity}.` : '',
    `Root cause summary: ${clean(r.root_cause_summary)}`,
    `Corrective action: ${clean(r.corrective_action)}`,
    `Preventive action: ${clean(r.preventive_action)}`,
    `Effectiveness status: ${r.effectiveness_status}. Reuse count: ${r.reuse_count}.`,
    r.approved_at ? `Approved on ${r.approved_at.slice(0, 10)}.` : '',
  ].filter(Boolean);
  return {
    content: lines.join('\n'),
    context: MEMORY_CONTEXT,
    timestamp: r.approved_at || r.created_at || undefined,
    document_id: memoryDocumentId('resolution', r.id),
    metadata: {
      entity_type: 'resolution',
      entity_id: r.id,
      incident_code: incident?.incident_code ?? '',
      product: product?.model_name ?? '',
      effectiveness_status: r.effectiveness_status,
    },
  };
}
