import crypto from 'node:crypto';
import { getDb, type DbRow } from './db.ts';
import { ApiError, logActivity } from './data.ts';
import { hashPassword, type AuthUser } from './auth.ts';
import { errorToJSON, IntegrationError, sanitizeErrorMessage } from '../supabase/functions/_shared/errors.ts';
import {
  checkHindsight,
  readHindsightConfig,
  recallMemories,
  reflectOnBank,
  retainForOrganization,
  type HindsightConfig,
  type RetainItem,
} from '../supabase/functions/_shared/hindsight.ts';
import { checkGemini, readGeminiConfig } from '../supabase/functions/_shared/gemini.ts';
import { analyzeIncident, buildInvestigationQuery, type InvestigationPromptContext } from '../supabase/functions/_shared/investigation.ts';
import {
  buildFeedbackRetainItem,
  buildIncidentRetainItem,
  buildResolutionRetainItem,
  type MemoryEntityType,
} from '../supabase/functions/_shared/memory.ts';

export type RpcResult = Record<string, unknown>;

const inFlight = new Set<string>();

function q(sql: string, params: Array<string | number | null> = []): DbRow[] {
  const rows = getDb().prepare(sql).all(...params) as DbRow[];
  return rows.map((r) => ({ ...r }));
}

function q1(sql: string, params: Array<string | number | null> = []): DbRow | null {
  const row = getDb().prepare(sql).get(...params) as DbRow | undefined;
  return row ? { ...row } : null;
}

function fail(err: unknown): RpcResult {
  if (err instanceof ApiError) return { ok: false, error: { code: err.code, message: err.message } };
  return { ok: false, error: errorToJSON(err) };
}

function forbidden(): RpcResult {
  return { ok: false, error: { code: 'forbidden', message: 'Your role cannot perform this action.' } };
}

function errorCode(err: unknown): string {
  return err instanceof IntegrationError ? err.code : 'unknown';
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : sanitizeErrorMessage(err);
}

// ─────────────────────────────────────────────────────────────
// Memory content assembly (shared builders, same as Supabase mode)
// ─────────────────────────────────────────────────────────────

interface BuiltMemory {
  item: RetainItem;
  entityLabel: string;
}

function buildMemoryForEntity(orgId: string, entityType: MemoryEntityType, entityId: string): BuiltMemory | null {
  if (entityType === 'feedback') {
    const f = q1('SELECT * FROM feedback WHERE id = ? AND organization_id = ?', [entityId, orgId]);
    if (!f) return null;
    const product = f.product_id ? q1('SELECT * FROM products WHERE id = ? AND organization_id = ?', [String(f.product_id), orgId]) : null;
    const links = q("SELECT i.incident_code FROM incident_feedback_links l JOIN incidents i ON i.id = l.incident_id WHERE l.feedback_id = ? AND i.organization_id = ?", [entityId, orgId]);
    const item = buildFeedbackRetainItem(
      {
        id: f.id, customer_ref: f.customer_ref, category: f.category, severity: f.severity, os_version: f.os_version ?? '',
        description: f.description, status: f.status, created_at: f.created_at,
      },
      product as any,
      links.map((l) => String(l.incident_code)),
    );
    return { item, entityLabel: `feedback ${f.customer_ref}` };
  }
  if (entityType === 'incident') {
    const i = q1('SELECT * FROM incidents WHERE id = ? AND organization_id = ?', [entityId, orgId]);
    if (!i) return null;
    const product = i.product_id ? q1('SELECT * FROM products WHERE id = ? AND organization_id = ?', [String(i.product_id), orgId]) : null;
    const resolutions = q('SELECT * FROM resolutions WHERE incident_id = ? AND organization_id = ? ORDER BY created_at DESC', [entityId, orgId]);
    const feedback = q("SELECT f.customer_ref FROM incident_feedback_links l JOIN feedback f ON f.id = l.feedback_id WHERE l.incident_id = ? AND f.organization_id = ?", [entityId, orgId]);
    const item = buildIncidentRetainItem(
      {
        id: i.id, incident_code: i.incident_code, title: i.title, category: i.category, severity: i.severity, status: i.status,
        os_version: i.os_version ?? '', description: i.description, suspected_root_cause: i.suspected_root_cause,
        verified_root_cause: i.verified_root_cause, created_at: i.created_at, resolved_at: i.resolved_at,
      },
      product as any,
      resolutions as any,
      feedback.map((f) => String(f.customer_ref)),
    );
    return { item, entityLabel: `incident ${i.incident_code}` };
  }
  if (entityType === 'resolution') {
    const r = q1('SELECT * FROM resolutions WHERE id = ? AND organization_id = ?', [entityId, orgId]);
    if (!r) return null;
    const incident = q1('SELECT * FROM incidents WHERE id = ? AND organization_id = ?', [String(r.incident_id), orgId]);
    const product = incident?.product_id ? q1('SELECT * FROM products WHERE id = ? AND organization_id = ?', [String(incident.product_id), orgId]) : null;
    const item = buildResolutionRetainItem(
      {
        id: r.id, title: r.title, root_cause_summary: r.root_cause_summary, corrective_action: r.corrective_action,
        preventive_action: r.preventive_action, effectiveness_status: r.effectiveness_status, reuse_count: Number(r.reuse_count ?? 0),
        approved_at: r.approved_at, created_at: r.created_at,
      },
      incident
        ? ({
            id: incident.id, incident_code: incident.incident_code, title: incident.title, category: incident.category,
            severity: incident.severity, status: incident.status, os_version: incident.os_version ?? '', description: incident.description,
            suspected_root_cause: incident.suspected_root_cause, verified_root_cause: incident.verified_root_cause,
            created_at: incident.created_at, resolved_at: incident.resolved_at,
          } as any)
        : null,
      product as any,
    );
    return { item, entityLabel: `resolution "${r.title}"` };
  }
  return null;
}

function getMemoryRef(orgId: string, id: string): DbRow | null {
  return q1('SELECT * FROM memory_references WHERE id = ? AND organization_id = ?', [id, orgId]);
}

function serialiseRef(row: DbRow): DbRow {
  return { ...row };
}

async function retainReference(user: AuthUser, cfg: HindsightConfig, ref: DbRow): Promise<RpcResult> {
  const key = String(ref.idempotency_key);
  if (inFlight.has(key)) {
    return { ok: false, error: { code: 'conflict', message: 'Memory retention is already in progress for this record.' } };
  }
  inFlight.add(key);
  try {
    const entityType = ref.entity_type as MemoryEntityType;
    const built = buildMemoryForEntity(user.organization_id, entityType, String(ref.entity_id));
    const now = new Date().toISOString();
    const db = getDb();
    if (!built) {
      const message = 'The linked record no longer exists. Memory was not retained.';
      db.prepare("UPDATE memory_references SET sync_status = 'failed', error_message = ? WHERE id = ?").run(message, String(ref.id));
      return { ok: false, sync_status: 'failed', memory_reference: serialiseRef(getMemoryRef(user.organization_id, String(ref.id))!), error: { code: 'not_found', message } };
    }
    db.prepare('UPDATE memory_references SET hindsight_bank_id = ? WHERE id = ?').run(cfg.bankId, String(ref.id));
    try {
      // Single tenant-safe retain path: always tags metadata.organization_id.
      const response = await retainForOrganization(cfg, user.organization_id, [built.item]);
      db.prepare("UPDATE memory_references SET sync_status = 'synced', last_synced_at = ?, error_message = NULL, hindsight_bank_id = ? WHERE id = ?").run(now, cfg.bankId, String(ref.id));
      logActivity(user, 'memory.synced', entityType, String(ref.entity_id), { bank_id: cfg.bankId, reference_id: ref.id, label: built.entityLabel, items_count: response.items_count });
      return {
        ok: true,
        sync_status: 'synced',
        memory_reference: serialiseRef(getMemoryRef(user.organization_id, String(ref.id))!),
        hindsight_bank_id: cfg.bankId,
        message: `Retained in Hindsight bank ${cfg.bankId}.`,
      };
    } catch (err) {
      const serialized = errorToJSON(err);
      const safe = sanitizeErrorMessage(serialized.details ? `${serialized.message} — ${serialized.details}` : serialized.message, 280);
      db.prepare("UPDATE memory_references SET sync_status = 'failed', error_message = ? WHERE id = ?").run(safe, String(ref.id));
      logActivity(user, 'memory.sync_failed', entityType, String(ref.entity_id), { bank_id: cfg.bankId, reference_id: ref.id, error_code: serialized.code });
      return {
        ok: false,
        sync_status: 'failed',
        memory_reference: serialiseRef(getMemoryRef(user.organization_id, String(ref.id))!),
        error: serialized,
      };
    }
  } finally {
    inFlight.delete(key);
  }
}

async function handleRetain(user: AuthUser, body: Record<string, unknown>): Promise<RpcResult> {
  if (user.role === 'viewer') return forbidden();
  const cfg = readHindsightConfig(process.env);
  const db = getDb();
  let ref: DbRow | null = null;

  if (typeof body.memoryReferenceId === 'string' && body.memoryReferenceId) {
    ref = getMemoryRef(user.organization_id, body.memoryReferenceId);
    if (!ref) return { ok: false, error: { code: 'not_found', message: 'Memory reference was not found.' } };
  } else {
    const entityType = String(body.entityType ?? '') as MemoryEntityType;
    const entityId = String(body.entityId ?? '');
    if (!['feedback', 'incident', 'resolution'].includes(entityType) || !entityId) {
      throw new IntegrationError('validation_error', 'entityType (feedback, incident or resolution) and entityId are required.');
    }
    const built = buildMemoryForEntity(user.organization_id, entityType, entityId);
    if (!built) return { ok: false, error: { code: 'not_found', message: 'The record was not found in your organization.' } };
    const idem = `${entityType}:${entityId}`;
    ref = q1('SELECT * FROM memory_references WHERE organization_id = ? AND idempotency_key = ?', [user.organization_id, idem]);
    if (!ref) {
      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO memory_references (id, organization_id, entity_type, entity_id, hindsight_bank_id, sync_status, last_synced_at, error_message, idempotency_key, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, ?)`,
      ).run(id, user.organization_id, entityType, entityId, cfg.bankId, idem, new Date().toISOString());
      ref = getMemoryRef(user.organization_id, id);
    }
  }
  return retainReference(user, cfg, ref!);
}

async function handleRecall(user: AuthUser, body: Record<string, unknown>): Promise<RpcResult> {
  const query = typeof body.query === 'string' ? body.query.trim() : '';
  if (query.length < 2) throw new IntegrationError('validation_error', 'Enter a search query with at least 2 characters.');
  if (query.length > 2000) throw new IntegrationError('validation_error', 'Keep the search query under 2000 characters.');
  const cfg = readHindsightConfig(process.env);
  const results = await recallMemories(cfg, query, user.organization_id);
  return { ok: true, bank_id: cfg.bankId, query, results, count: results.length };
}

async function handleReflect(user: AuthUser, body: Record<string, unknown>): Promise<RpcResult> {
  void user;
  void body;
  return { ok: false, error: { code: 'tenant_isolation_required', message: 'Hindsight Reflect is temporarily unavailable until organization-isolated banks or provider-side tenant filters are configured. Use Hindsight Recall instead.' } };
}

async function handleInvestigate(user: AuthUser, body: Record<string, unknown>): Promise<RpcResult> {
  if (user.role === 'viewer') return forbidden();
  const incidentId = typeof body.incidentId === 'string' ? body.incidentId : '';
  const allowDegraded = body.allowDegraded === true;
  if (!incidentId) throw new IntegrationError('validation_error', 'incidentId is required.');
  const orgId = user.organization_id;
  const incident = q1('SELECT * FROM incidents WHERE id = ? AND organization_id = ?', [incidentId, orgId]);
  if (!incident) return { ok: false, error: { code: 'not_found', message: 'Incident was not found in your organization.' } };
  const product = incident.product_id ? q1('SELECT * FROM products WHERE id = ? AND organization_id = ?', [String(incident.product_id), orgId]) : null;
  const related = q(
    `SELECT * FROM incidents WHERE organization_id = ? AND id != ? AND (product_id = ? OR category = ?) ORDER BY created_at DESC LIMIT 8`,
    [orgId, incidentId, incident.product_id ?? '', incident.category],
  );
  const relatedIds = new Set(related.map((r) => String(r.id)));
  const allRes = q(
    `SELECT r.*, i.incident_code AS incident_code FROM resolutions r JOIN incidents i ON i.id = r.incident_id WHERE r.organization_id = ? ORDER BY r.created_at DESC`,
    [orgId],
  );
  const resolutions = allRes.filter((r) => r.incident_id === incidentId || relatedIds.has(String(r.incident_id))).slice(0, 8);
  const linked = q(
    `SELECT f.* FROM feedback f JOIN incident_feedback_links l ON l.feedback_id = f.id WHERE l.incident_id = ? AND f.organization_id = ?`,
    [incidentId, orgId],
  );

  const promptIncident: InvestigationPromptContext['incident'] = {
    incident_code: incident.incident_code,
    title: incident.title,
    category: incident.category,
    severity: incident.severity,
    status: incident.status,
    os_version: incident.os_version ?? '',
    description: incident.description,
    suspected_root_cause: incident.suspected_root_cause,
    verified_root_cause: incident.verified_root_cause,
    created_at: incident.created_at,
    product: product
      ? {
          model_name: product.model_name,
          sku: product.sku,
          hardware_revision: product.hardware_revision,
          current_os_version: product.current_os_version,
        }
      : null,
  };

  const context: InvestigationPromptContext = {
    incident: promptIncident,
    relatedIncidents: related.map((r) => ({
      incident_code: r.incident_code, title: r.title, category: r.category, severity: r.severity, status: r.status,
      os_version: r.os_version ?? '', verified_root_cause: r.verified_root_cause, suspected_root_cause: r.suspected_root_cause,
    })),
    resolutions: resolutions.map((r) => ({
      title: r.title, root_cause_summary: r.root_cause_summary, corrective_action: r.corrective_action,
      preventive_action: r.preventive_action, effectiveness_status: r.effectiveness_status, incident_code: r.incident_code,
    })),
    linkedFeedback: linked.map((f) => ({
      customer_ref: f.customer_ref, category: f.category, severity: f.severity, os_version: f.os_version ?? '', description: f.description,
    })),
    memories: [],
  };

  const cfg = readHindsightConfig(process.env);
  let memories: Awaited<ReturnType<typeof recallMemories>> = [];
  let hindsightMode: 'hindsight_recall' | 'degraded_no_memory' = 'hindsight_recall';
  let degradedReason: string | null = null;
  const query = buildInvestigationQuery(promptIncident);

  try {
    memories = await recallMemories(cfg, query, orgId);
  } catch (err) {
    const serialized = errorToJSON(err);
    if (!allowDegraded) {
      return { ok: false, stage: 'hindsight_recall', error: serialized, query };
    }
    hindsightMode = 'degraded_no_memory';
    degradedReason = serialized.message;
    memories = [];
  }
  context.memories = memories;
  context.degradedReason = degradedReason;

  const geminiCfg = readGeminiConfig(process.env);
  let result: Awaited<ReturnType<typeof analyzeIncident>>;
  try {
    result = await analyzeIncident({ gemini: geminiCfg, context });
  } catch (err) {
    return {
      ok: false,
      stage: 'llm',
      error: errorToJSON(err),
      hindsightMode,
      degradedReason,
      recalledMemories: memories,
      query,
    };
  }

  const uncertaintyNotes = [...result.uncertaintyNotes];
  if (hindsightMode === 'degraded_no_memory') {
    uncertaintyNotes.push(`Hindsight Recall was unavailable (${degradedReason}). This analysis used no historical memories.`);
  }

  const investigationId = crypto.randomUUID();
  const now = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT INTO investigations (id, organization_id, incident_id, ai_summary, hypotheses_json, recalled_memory_ids, recalled_memories_json, recommended_actions_json, suggested_steps_json, root_causes_json, evidence_trace_json, uncertainty_notes, confidence_explanation, hindsight_mode, decision, investigator_notes, decided_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, ?)`,
    )
    .run(
      investigationId, orgId, incidentId, result.summary, JSON.stringify(result.hypotheses), JSON.stringify(memories.map((m) => m.id)),
      JSON.stringify(memories), JSON.stringify(result.recommendedActions), JSON.stringify(result.suggestedSteps),
      JSON.stringify(result.possibleRootCauses), JSON.stringify(result.evidenceTrace), uncertaintyNotes.join('\n'),
      result.confidenceExplanation, hindsightMode, now,
    );
  logActivity(user, 'investigation.created', 'incident', incidentId, {
    code: incident.incident_code, hindsight_mode: hindsightMode, recalled_memories: memories.length, investigation_id: investigationId,
  });

  const investigation = q1('SELECT * FROM investigations WHERE id = ?', [investigationId]);
  return {
    ok: true,
    investigation: {
      ...investigation,
      hypotheses_json: result.hypotheses,
      recalled_memory_ids: memories.map((m) => m.id),
      recalled_memories_json: memories,
      recommended_actions_json: result.recommendedActions,
      suggested_steps_json: result.suggestedSteps,
      root_causes_json: result.possibleRootCauses,
      evidence_trace_json: result.evidenceTrace,
      uncertainty_notes: uncertaintyNotes.join('\n'),
    },
    recalledMemories: memories,
    hindsightMode,
    degradedReason,
    query,
  };
}

async function handleHealth(): Promise<RpcResult> {
  const cfg = readHindsightConfig(process.env);
  const geminiCfg = readGeminiConfig(process.env);
  let database: { status: string; detail: string };
  try {
    getDb().prepare('SELECT 1 AS ok').get();
    database = {
      status: 'Connected',
      detail: 'Preview-only SQLite database. It is not Supabase; production uses Supabase PostgreSQL with Auth and Row Level Security.',
    };
  } catch (err) {
    database = { status: 'Unavailable', detail: `Preview database error: ${sanitizeErrorMessage(err)}` };
  }
  const [hindsight, llm] = await Promise.all([checkHindsight(cfg), checkGemini(geminiCfg)]);
  return {
    ok: true,
    mode: 'preview-sqlite',
    previewOnly: true,
    checkedAt: new Date().toISOString(),
    database,
    hindsight,
    llm,
    bank: { id: cfg.bankId },
  };
}

async function handleAdminCreateUser(user: AuthUser, body: Record<string, unknown>): Promise<RpcResult> {
  if (user.role !== 'admin') return forbidden();
  const fullName = String(body.full_name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const role = String(body.role ?? 'viewer');
  const department = body.department ? String(body.department).trim() : null;
  const password = String(body.password ?? '');
  if (fullName.length < 2) throw new IntegrationError('validation_error', 'Full name is required.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new IntegrationError('validation_error', 'Enter a valid email address.');
  if (!['admin', 'investigator', 'viewer'].includes(role)) throw new IntegrationError('validation_error', 'Role must be admin, investigator or viewer.');
  if (password.length < 8) throw new IntegrationError('validation_error', 'Password must be at least 8 characters.');
  const existing = q1('SELECT id FROM profiles WHERE lower(email) = lower(?)', [email]);
  if (existing) throw new IntegrationError('conflict', 'A user with this email already exists.');
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const { hash, salt } = hashPassword(password);
  const db = getDb();
  db.prepare('INSERT INTO profiles (id, organization_id, full_name, email, role, department, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id, user.organization_id, fullName, email, role, department, now,
  );
  db.prepare('INSERT INTO local_credentials (user_id, password_hash, password_salt) VALUES (?, ?, ?)').run(id, hash, salt);
  logActivity(user, 'user.created', 'profile', id, { email, role });
  const profile = q1('SELECT id, organization_id, full_name, email, role, department, created_at FROM profiles WHERE id = ?', [id]);
  return { ok: true, profile };
}

export async function handleRpc(name: string, body: Record<string, unknown>, user: AuthUser): Promise<RpcResult> {
  try {
    switch (name) {
      case 'hindsight-retain':
        return await handleRetain(user, body);
      case 'hindsight-recall':
        return await handleRecall(user, body);
      case 'hindsight-reflect':
        return await handleReflect(user, body);
      case 'investigate-incident':
        return await handleInvestigate(user, body);
      case 'health-check':
        return await handleHealth();
      case 'admin-create-user':
        return await handleAdminCreateUser(user, body);
      default:
        return { ok: false, error: { code: 'not_found', message: `Unknown function: ${name}` } };
    }
  } catch (err) {
    return fail(err);
  }
}

/**
 * Real ingestion at startup: only when HINDSIGHT_API_KEY is configured.
 * Calls the documented Hindsight Retain endpoint for each pending demo record.
 * Nothing is marked "synced" unless the API call succeeds.
 */
export async function syncPendingOnBoot(): Promise<void> {
  const cfg = readHindsightConfig(process.env);
  if (!cfg.apiKey) {
    console.log('[memory] HINDSIGHT_API_KEY is not set. Demo memory references stay "pending" until you add the key and click Retry/Sync. No memory was simulated.');
    return;
  }
  const pending = q("SELECT * FROM memory_references WHERE sync_status = 'pending' ORDER BY created_at ASC");
  if (!pending.length) return;
  console.log(`[memory] Starting Hindsight ingestion for ${pending.length} pending records into bank "${cfg.bankId}"...`);
  let synced = 0;
  let failed = 0;
  for (const ref of pending) {
    const admin = q1("SELECT id, organization_id, full_name, email, role, department, created_at FROM profiles WHERE organization_id = ? AND role = 'admin' LIMIT 1", [String(ref.organization_id)]);
    if (!admin) break;
    const res = await retainReference(admin as unknown as AuthUser, cfg, ref);
    if (res.ok) {
      synced += 1;
      console.log(`[memory] retained ${ref.entity_type} ${ref.entity_id} (${synced + failed}/${pending.length})`);
    } else {
      failed += 1;
      console.log(`[memory] retain failed for ${ref.entity_type} ${ref.entity_id}: ${(res.error as { code?: string })?.code ?? 'unknown'} (${synced + failed}/${pending.length})`);
      if (errorCodeFromResult(res) === 'auth_error' || errorCodeFromResult(res) === 'insufficient_credits') {
        console.log('[memory] Stopping ingestion after a credential/credit error. Fix the secret and use Sync pending.');
        break;
      }
    }
  }
  console.log(`[memory] Ingestion attempt finished: ${synced} synced, ${failed} failed, ${pending.length - synced - failed} still pending.`);
}

function errorCodeFromResult(res: RpcResult): string {
  const err = res.error as { code?: string } | undefined;
  return err?.code ?? '';
}
