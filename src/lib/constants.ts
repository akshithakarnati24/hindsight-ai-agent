import type {
  Decision,
  EffectivenessStatus,
  FeedbackStatus,
  HealthStatus,
  IncidentStatus,
  Role,
  Severity,
  SyncStatus,
} from './types';

export const CATEGORIES = [
  'Overheating while charging',
  'Rapid battery drainage',
  'USB-C charging failure',
  'OLED green-line display defect',
  'Camera autofocus crash',
  '5G modem connectivity drop',
] as const;

export const CATEGORY_COLORS: Record<string, string> = {
  'Overheating while charging': '#DC2626',
  'Rapid battery drainage': '#D97706',
  'USB-C charging failure': '#2563EB',
  'OLED green-line display defect': '#7C3AED',
  'Camera autofocus crash': '#0891B2',
  '5G modem connectivity drop': '#059669',
};

export const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low'];
export const FEEDBACK_STATUSES: FeedbackStatus[] = ['new', 'under_review', 'linked', 'resolved', 'closed'];
export const INCIDENT_STATUSES: IncidentStatus[] = ['open', 'investigating', 'pending_approval', 'resolved', 'closed'];
export const EFFECTIVENESS_STATUSES: EffectivenessStatus[] = ['unverified', 'verified', 'deprecated'];
export const ROLES: Role[] = ['admin', 'investigator', 'viewer'];

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const SEVERITY_CLASSES: Record<Severity, string> = {
  critical: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
  high: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  medium: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/15',
  low: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
};

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  open: 'Open',
  investigating: 'Investigating',
  pending_approval: 'Pending approval',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const INCIDENT_STATUS_CLASSES: Record<IncidentStatus, string> = {
  open: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
  investigating: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/15',
  pending_approval: 'bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-600/15',
  resolved: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  closed: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
};

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  new: 'New',
  under_review: 'Under review',
  linked: 'Linked to incident',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const FEEDBACK_STATUS_CLASSES: Record<FeedbackStatus, string> = {
  new: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
  under_review: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  linked: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/15',
  resolved: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  closed: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
};

export const EFFECTIVENESS_LABELS: Record<EffectivenessStatus, string> = {
  unverified: 'Unverified',
  verified: 'Verified',
  deprecated: 'Deprecated',
};

export const EFFECTIVENESS_CLASSES: Record<EffectivenessStatus, string> = {
  verified: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  unverified: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  deprecated: 'bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-500/15',
};

export const DECISION_LABELS: Record<Decision, string> = {
  pending: 'Awaiting human review',
  approved: 'Approved by investigator',
  modified: 'Modified and approved',
  rejected: 'Rejected by investigator',
};

export const DECISION_CLASSES: Record<Decision, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  approved: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  modified: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-600/15',
  rejected: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
};

export const SYNC_LABELS: Record<SyncStatus, string> = {
  pending: 'Pending sync',
  synced: 'Synced to Hindsight',
  failed: 'Sync failed',
};

export const SYNC_CLASSES: Record<SyncStatus, string> = {
  pending: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
  synced: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  failed: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
};

export const HEALTH_CLASSES: Record<HealthStatus, string> = {
  Connected: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  Degraded: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
  Unavailable: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/15',
  'Not Configured': 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-500/15',
};

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  investigator: 'Investigator',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Manages users, products and settings. Can investigate and approve resolutions.',
  investigator: 'Creates feedback and incidents, runs AI investigations, approves and retains resolutions.',
  viewer: 'Reads permitted records. Cannot create or change anything.',
};

export const BASIS_LABELS: Record<string, string> = {
  historical_evidence: 'Evidence supported',
  ai_hypothesis: 'AI hypothesis',
  needs_investigation: 'Needs investigation',
};

export const BASIS_CLASSES: Record<string, string> = {
  historical_evidence: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/15',
  ai_hypothesis: 'bg-violet-100 text-violet-700 ring-1 ring-inset ring-violet-600/15',
  needs_investigation: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20',
};

export const EVIDENCE_SOURCE_LABELS: Record<string, string> = {
  hindsight_memory: 'Hindsight memory (verified historical evidence)',
  incident_record: 'Incident record',
  resolution_record: 'Resolution record',
  ai_inference: 'AI inference (unverified)',
  needs_investigation: 'Needs investigation',
};

export const HINDSIGHT_MODE_LABELS: Record<string, string> = {
  hindsight_recall: 'Hindsight Recall used',
  degraded_no_memory: 'Degraded run — no historical memories',
};

export const DEMO_PASSWORD = 'connectai123';
export const DEMO_ACCOUNTS: Array<{ email: string; name: string; role: Role }> = [
  { email: 'admin@connectai.demo', name: 'Maya Chen', role: 'admin' },
  { email: 'investigator@connectai.demo', name: 'Arjun Patel', role: 'investigator' },
  { email: 'viewer@connectai.demo', name: 'Sofia Reyes', role: 'viewer' },
];

export const MEMORY_BANK_ID = 'connect-ai-memory';
