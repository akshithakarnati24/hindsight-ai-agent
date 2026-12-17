export type Role = 'admin' | 'investigator' | 'viewer';
export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type FeedbackStatus = 'new' | 'under_review' | 'linked' | 'resolved' | 'closed';
export type IncidentStatus = 'open' | 'investigating' | 'pending_approval' | 'resolved' | 'closed';
export type EffectivenessStatus = 'unverified' | 'verified' | 'deprecated';
export type Decision = 'pending' | 'approved' | 'modified' | 'rejected';
export type SyncStatus = 'pending' | 'synced' | 'failed';
export type MemoryEntityType = 'feedback' | 'incident' | 'resolution';
export type HindsightMode = 'hindsight_recall' | 'degraded_no_memory';
export type HealthStatus = 'Connected' | 'Degraded' | 'Unavailable' | 'Not Configured';

export interface Organization {
  id: string;
  name: string;
  domain: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  organization_id: string;
  full_name: string;
  email: string;
  role: Role;
  department: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  organization_id: string;
  model_name: string;
  sku: string | null;
  hardware_revision: string | null;
  current_os_version: string | null;
  created_at: string;
}

export interface Feedback {
  id: string;
  organization_id: string;
  product_id: string | null;
  customer_ref: string;
  category: string;
  severity: Severity;
  os_version: string | null;
  description: string;
  status: FeedbackStatus;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
}

export interface Incident {
  id: string;
  organization_id: string;
  incident_code: string;
  title: string;
  product_id: string | null;
  category: string;
  severity: Severity;
  status: IncidentStatus;
  os_version: string | null;
  description: string;
  assigned_to: string | null;
  suspected_root_cause: string | null;
  verified_root_cause: string | null;
  is_demo: boolean;
  created_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface IncidentFeedbackLink {
  incident_id: string;
  feedback_id: string;
}

export interface Resolution {
  id: string;
  organization_id: string;
  incident_id: string;
  title: string;
  root_cause_summary: string;
  corrective_action: string;
  preventive_action: string;
  effectiveness_status: EffectivenessStatus;
  reuse_count: number;
  approved_by: string | null;
  approved_at: string | null;
  is_demo: boolean;
  created_at: string;
}

export type HypothesisBasis = 'historical_evidence' | 'ai_hypothesis' | 'needs_investigation';
export type ConfidenceLevel = 'low' | 'medium' | 'high';

export interface Hypothesis {
  statement: string;
  basis: HypothesisBasis;
  confidence: ConfidenceLevel;
  supportingEvidence: string[];
  reasoning: string;
}

export interface RootCauseCandidate {
  cause: string;
  likelihood: ConfidenceLevel;
  evidenceBasis: string;
}

export interface SuggestedStep {
  step: string;
  purpose: string;
  expectedSignal: string;
}

export interface RecommendedAction {
  type: 'corrective' | 'preventive';
  action: string;
  linkedEvidence: string;
}

export type EvidenceSource = 'hindsight_memory' | 'incident_record' | 'resolution_record' | 'ai_inference' | 'needs_investigation';

export interface EvidenceTraceItem {
  claim: string;
  source: EvidenceSource;
  reference: string;
  quote: string;
}

export interface RecallScores {
  final: number | null;
  reranker: number | null;
  semantic: number | null;
  keyword: number | null;
}

export interface RecallMemory {
  id: string;
  text: string;
  type: string | null;
  context: string | null;
  entities: string[] | null;
  occurred_start: string | null;
  occurred_end: string | null;
  mentioned_at: string | null;
  document_id: string | null;
  metadata: Record<string, string> | null;
  tags: string[] | null;
  chunk_id: string | null;
  proof_count: number | null;
  scores: RecallScores | null;
}

export interface Investigation {
  id: string;
  organization_id: string;
  incident_id: string;
  ai_summary: string | null;
  hypotheses_json: Hypothesis[] | null;
  recalled_memory_ids: string[] | null;
  recalled_memories_json: RecallMemory[] | null;
  recommended_actions_json: RecommendedAction[] | null;
  suggested_steps_json: SuggestedStep[] | null;
  root_causes_json: RootCauseCandidate[] | null;
  evidence_trace_json: EvidenceTraceItem[] | null;
  uncertainty_notes: string | null;
  confidence_explanation: string | null;
  hindsight_mode: HindsightMode;
  decision: Decision;
  investigator_notes: string | null;
  decided_by: string | null;
  created_at: string;
}

export interface MemoryReference {
  id: string;
  organization_id: string;
  entity_type: MemoryEntityType;
  entity_id: string;
  hindsight_bank_id: string;
  sync_status: SyncStatus;
  last_synced_at: string | null;
  error_message: string | null;
  idempotency_key: string;
  created_at: string;
}

export interface ActivityLog {
  id: string;
  organization_id: string;
  actor_id: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details_json: Record<string, unknown> | null;
  created_at: string;
}

export interface RpcError {
  code: string;
  message: string;
  details?: string;
  status?: number;
}

/** Result shape returned by all server functions (local preview API and Supabase Edge Functions). */
export interface RpcEnvelope {
  ok: boolean;
  error?: RpcError;
  [key: string]: unknown;
}

export interface HindsightHealthPayload {
  status: HealthStatus;
  detail: string;
  bankId: string;
  bankFound?: boolean;
  factCount?: number | null;
  latencyMs?: number;
  configured: boolean;
}

export interface LlmHealthPayload {
  status: HealthStatus;
  detail: string;
  model: string;
  configured: boolean;
  latencyMs?: number;
}

export interface HealthResult {
  ok: boolean;
  error?: RpcError;
  mode: 'preview-sqlite' | 'supabase';
  previewOnly: boolean;
  checkedAt: string;
  database: { status: HealthStatus; detail: string };
  hindsight: HindsightHealthPayload;
  llm: LlmHealthPayload;
  bank: { id: string };
}

export interface RetentionResult extends RpcEnvelope {
  sync_status?: SyncStatus;
  memory_reference?: MemoryReference;
  hindsight_bank_id?: string;
  message?: string;
}

export interface RecallResult extends RpcEnvelope {
  bank_id?: string;
  query?: string;
  results?: RecallMemory[];
  count?: number;
}

export interface ReflectResult extends RpcEnvelope {
  bank_id?: string;
  text?: string;
  memories?: Array<{ id: string | null; text: string; type: string | null }>;
}

export interface InvestigationRpcResult extends RpcEnvelope {
  investigation?: Investigation;
  recalledMemories?: RecallMemory[];
  hindsightMode?: HindsightMode;
  degradedReason?: string | null;
  stage?: string;
  query?: string;
}
