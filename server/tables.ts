export type Role = 'admin' | 'investigator' | 'viewer';

export interface TableMeta {
  name: string;
  /** Column used to scope rows to the caller's organization. null means the table has no org column (links). */
  orgColumn: 'organization_id' | null;
  jsonColumns: string[];
  boolColumns: string[];
  /** Columns that may be inserted through the generic API. */
  insertable: string[];
  /** Columns that may be updated through the generic API. */
  editable: string[];
  /** Roles allowed to insert. */
  insertRoles: Role[];
  /** Roles allowed to update. */
  updateRoles: Role[];
  orderBy?: { column: string; dir: 'ASC' | 'DESC' };
}

const ALL_ROLES: Role[] = ['admin', 'investigator', 'viewer'];
const WRITERS: Role[] = ['admin', 'investigator'];
const ADMINS: Role[] = ['admin'];

export const TABLES: Record<string, TableMeta> = {
  organizations: {
    name: 'organizations',
    orgColumn: null,
    jsonColumns: [],
    boolColumns: [],
    insertable: [],
    editable: ['name', 'domain'],
    insertRoles: [],
    updateRoles: ADMINS,
    orderBy: { column: 'created_at', dir: 'ASC' },
  },
  profiles: {
    name: 'profiles',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: [],
    insertable: [],
    editable: ['full_name', 'role', 'department'],
    insertRoles: [],
    updateRoles: ADMINS,
    orderBy: { column: 'created_at', dir: 'ASC' },
  },
  products: {
    name: 'products',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: [],
    insertable: ['model_name', 'sku', 'hardware_revision', 'current_os_version'],
    editable: ['model_name', 'sku', 'hardware_revision', 'current_os_version'],
    insertRoles: ADMINS,
    updateRoles: ADMINS,
    orderBy: { column: 'model_name', dir: 'ASC' },
  },
  feedback: {
    name: 'feedback',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: ['is_demo'],
    insertable: ['product_id', 'customer_ref', 'category', 'severity', 'os_version', 'description', 'status', 'is_demo', 'created_by', 'created_at'],
    editable: ['product_id', 'customer_ref', 'category', 'severity', 'os_version', 'description', 'status'],
    insertRoles: WRITERS,
    updateRoles: WRITERS,
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
  incidents: {
    name: 'incidents',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: ['is_demo'],
    insertable: [
      'incident_code', 'title', 'product_id', 'category', 'severity', 'status', 'os_version', 'description',
      'assigned_to', 'suspected_root_cause', 'verified_root_cause', 'is_demo', 'created_by', 'created_at', 'resolved_at',
    ],
    editable: [
      'title', 'product_id', 'category', 'severity', 'status', 'os_version', 'description',
      'assigned_to', 'suspected_root_cause', 'verified_root_cause', 'resolved_at', 'incident_code',
    ],
    insertRoles: WRITERS,
    updateRoles: WRITERS,
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
  incident_feedback_links: {
    name: 'incident_feedback_links',
    orgColumn: null,
    jsonColumns: [],
    boolColumns: [],
    insertable: ['incident_id', 'feedback_id'],
    editable: [],
    insertRoles: WRITERS,
    updateRoles: [],
  },
  resolutions: {
    name: 'resolutions',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: ['is_demo'],
    insertable: [
      'incident_id', 'title', 'root_cause_summary', 'corrective_action', 'preventive_action',
      'effectiveness_status', 'reuse_count', 'approved_by', 'approved_at', 'is_demo', 'created_at',
    ],
    editable: ['title', 'root_cause_summary', 'corrective_action', 'preventive_action', 'effectiveness_status', 'reuse_count', 'approved_by', 'approved_at'],
    insertRoles: WRITERS,
    updateRoles: WRITERS,
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
  investigations: {
    name: 'investigations',
    orgColumn: 'organization_id',
    jsonColumns: [
      'hypotheses_json', 'recalled_memory_ids', 'recalled_memories_json', 'recommended_actions_json',
      'suggested_steps_json', 'root_causes_json', 'evidence_trace_json',
    ],
    boolColumns: [],
    insertable: [
      'incident_id', 'ai_summary', 'hypotheses_json', 'recalled_memory_ids', 'recalled_memories_json',
      'recommended_actions_json', 'suggested_steps_json', 'root_causes_json', 'evidence_trace_json',
      'uncertainty_notes', 'confidence_explanation', 'hindsight_mode', 'decision', 'investigator_notes', 'decided_by', 'created_at',
    ],
    editable: ['decision', 'investigator_notes', 'decided_by'],
    insertRoles: WRITERS,
    updateRoles: WRITERS,
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
  memory_references: {
    name: 'memory_references',
    orgColumn: 'organization_id',
    jsonColumns: [],
    boolColumns: [],
    insertable: [],
    editable: [],
    insertRoles: [],
    updateRoles: [],
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
  activity_logs: {
    name: 'activity_logs',
    orgColumn: 'organization_id',
    jsonColumns: ['details_json'],
    boolColumns: [],
    insertable: ['action', 'entity_type', 'entity_id', 'details_json'],
    editable: [],
    insertRoles: ALL_ROLES,
    updateRoles: [],
    orderBy: { column: 'created_at', dir: 'DESC' },
  },
};

export const READABLE_TABLES = Object.keys(TABLES);
export { ALL_ROLES, WRITERS, ADMINS };
