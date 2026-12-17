// Edge Function: investigate-incident
// 1. Loads incident + product + related records (scoped to the caller's organization).
// 2. Calls Hindsight Recall with a contextual query.
// 3. Calls Gemini with structured JSON output using only the actual recalled memories.
// 4. Saves the investigation in Supabase and returns the analysis + evidence.
// No AI result is simulated. If Hindsight fails, the caller may choose an explicit degraded run.
import { authenticate, EdgeAuthError, jsonResponse, preflight, readBody, envObject, logSafe } from '../_shared/edge/auth.ts';
import { errorToJSON, IntegrationError } from '../_shared/errors.ts';
import { readHindsightConfig, recallMemories, type RecallMemory } from '../_shared/hindsight.ts';
import { readGeminiConfig } from '../_shared/gemini.ts';
import { analyzeIncident, buildInvestigationQuery, type InvestigationPromptContext } from '../_shared/investigation.ts';
import { edgeLogActivity } from '../_shared/edge/memoryData.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: { code: 'invalid_request', message: 'Use POST.' } }, 405);

  try {
    const ctx = await authenticate(req);
    const { profile, admin } = ctx;
    if (profile.role === 'viewer') {
      return jsonResponse({ ok: false, error: { code: 'forbidden', message: 'Viewers cannot run investigations.' } });
    }
    const body = await readBody(req);
    const incidentId = typeof body.incidentId === 'string' ? body.incidentId : '';
    const allowDegraded = body.allowDegraded === true;
    if (!incidentId) throw new IntegrationError('validation_error', 'incidentId is required.');
    const orgId = profile.organization_id;

    const { data: incident } = await admin.from('incidents').select('*').eq('id', incidentId).eq('organization_id', orgId).maybeSingle();
    if (!incident) return jsonResponse({ ok: false, error: { code: 'not_found', message: 'Incident was not found in your organization.' } });

    const { data: product } = incident.product_id
      ? await admin.from('products').select('*').eq('id', incident.product_id).eq('organization_id', orgId).maybeSingle()
      : { data: null };

    const { data: allIncidents } = await admin
      .from('incidents').select('*').eq('organization_id', orgId).neq('id', incidentId).order('created_at', { ascending: false }).limit(60);
    const related = (allIncidents ?? [])
      .filter((r) => (incident.product_id && r.product_id === incident.product_id) || r.category === incident.category)
      .slice(0, 8);
    const relatedIds = new Set(related.map((r) => r.id));

    const { data: allResolutions } = await admin
      .from('resolutions').select('*, incidents(incident_code)').eq('organization_id', orgId).order('created_at', { ascending: false }).limit(100);
    const resolutions = (allResolutions ?? [])
      .filter((r) => r.incident_id === incidentId || relatedIds.has(r.incident_id))
      .slice(0, 8)
      .map((r) => ({
        title: r.title, root_cause_summary: r.root_cause_summary, corrective_action: r.corrective_action,
        preventive_action: r.preventive_action, effectiveness_status: r.effectiveness_status,
        incident_code: (r.incidents as { incident_code?: string } | null)?.incident_code ?? null,
      }));

    const { data: linkRows } = await admin.from('incident_feedback_links').select('feedback_id').eq('incident_id', incidentId);
    const feedbackIds = (linkRows ?? []).map((l) => l.feedback_id);
    const { data: linked } = feedbackIds.length
      ? await admin.from('feedback').select('*').in('id', feedbackIds).eq('organization_id', orgId)
      : { data: [] };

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
        ? { model_name: product.model_name, sku: product.sku, hardware_revision: product.hardware_revision, current_os_version: product.current_os_version }
        : null,
    };

    const context: InvestigationPromptContext = {
      incident: promptIncident,
      relatedIncidents: related.map((r) => ({
        incident_code: r.incident_code, title: r.title, category: r.category, severity: r.severity, status: r.status,
        os_version: r.os_version ?? '', verified_root_cause: r.verified_root_cause, suspected_root_cause: r.suspected_root_cause,
      })),
      resolutions,
      linkedFeedback: (linked ?? []).map((f) => ({
        customer_ref: f.customer_ref, category: f.category, severity: f.severity, os_version: f.os_version ?? '', description: f.description,
      })),
      memories: [],
    };

    const hCfg = readHindsightConfig(envObject());
    const query = buildInvestigationQuery(promptIncident);
    let memories: RecallMemory[] = [];
    let hindsightMode: 'hindsight_recall' | 'degraded_no_memory' = 'hindsight_recall';
    let degradedReason: string | null = null;

    try {
      memories = await recallMemories(hCfg, query, orgId);
    } catch (err) {
      const serialized = errorToJSON(err);
      if (!allowDegraded) {
        logSafe('investigate recall failed', { code: serialized.code, incident: incident.incident_code });
        return jsonResponse({ ok: false, stage: 'hindsight_recall', error: serialized, query });
      }
      hindsightMode = 'degraded_no_memory';
      degradedReason = serialized.message;
      memories = [];
    }
    context.memories = memories;
    context.degradedReason = degradedReason;

    let result: Awaited<ReturnType<typeof analyzeIncident>>;
    try {
      result = await analyzeIncident({ gemini: readGeminiConfig(envObject()), context });
    } catch (err) {
      const serialized = errorToJSON(err);
      logSafe('investigate llm failed', { code: serialized.code, incident: incident.incident_code, mode: hindsightMode });
      return jsonResponse({
        ok: false, stage: 'llm', error: serialized, hindsightMode, degradedReason,
        recalledMemories: memories, query,
      });
    }

    const uncertaintyNotes = [...result.uncertaintyNotes];
    if (hindsightMode === 'degraded_no_memory') {
      uncertaintyNotes.push(`Hindsight Recall was unavailable (${degradedReason}). This analysis used no historical memories.`);
    }

    const { data: saved, error: saveError } = await admin
      .from('investigations')
      .insert({
        organization_id: orgId,
        incident_id: incidentId,
        ai_summary: result.summary,
        hypotheses_json: result.hypotheses,
        recalled_memory_ids: memories.map((m) => m.id),
        recalled_memories_json: memories,
        recommended_actions_json: result.recommendedActions,
        suggested_steps_json: result.suggestedSteps,
        root_causes_json: result.possibleRootCauses,
        evidence_trace_json: result.evidenceTrace,
        uncertainty_notes: uncertaintyNotes.join('\n'),
        confidence_explanation: result.confidenceExplanation,
        hindsight_mode: hindsightMode,
        decision: 'pending',
      })
      .select()
      .single();
    if (saveError || !saved) {
      logSafe('investigate save failed', { code: saveError?.code ?? 'unknown', incident: incident.incident_code });
      return jsonResponse({ ok: false, stage: 'save', error: { code: 'db_error', message: 'The investigation result could not be saved.' }, recalledMemories: memories, hindsightMode });
    }

    await edgeLogActivity(admin, profile, 'investigation.created', 'incident', incidentId, {
      code: incident.incident_code, hindsight_mode: hindsightMode, recalled_memories: memories.length, investigation_id: saved.id,
    });

    return jsonResponse({
      ok: true,
      investigation: saved,
      recalledMemories: memories,
      hindsightMode,
      degradedReason,
      query,
    });
  } catch (err) {
    logSafe('investigate-incident error', { code: err instanceof EdgeAuthError ? err.code : err instanceof IntegrationError ? err.code : 'unknown' });
    return jsonResponse({ ok: false, error: errorToJSON(err) }, err instanceof EdgeAuthError ? err.status : 200);
  }
});
