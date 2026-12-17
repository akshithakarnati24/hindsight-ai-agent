import { IntegrationError, sanitizeErrorMessage } from './errors.ts';
import { generateJson, type GeminiConfig } from './gemini.ts';
import type { RecallMemory } from './hindsight.ts';
import type {
  ConfidenceLevel,
  EvidenceTraceItem,
  Hypothesis,
  HypothesisBasis,
  InvestigationResult,
  RecommendedAction,
  RootCauseCandidate,
  SuggestedStep,
} from './types.ts';

export interface IncidentPromptInput {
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
  product: { model_name: string; sku?: string | null; hardware_revision?: string | null; current_os_version?: string | null } | null;
}

export interface RelatedIncidentInput {
  incident_code: string;
  title: string;
  category: string;
  severity: string;
  status: string;
  os_version: string;
  verified_root_cause: string | null;
  suspected_root_cause: string | null;
}

export interface ResolutionPromptInput {
  title: string;
  root_cause_summary: string;
  corrective_action: string;
  preventive_action: string;
  effectiveness_status: string;
  incident_code?: string | null;
}

export interface LinkedFeedbackInput {
  customer_ref: string;
  category: string;
  severity: string;
  os_version: string;
  description: string;
}

export interface InvestigationPromptContext {
  incident: IncidentPromptInput;
  relatedIncidents: RelatedIncidentInput[];
  resolutions: ResolutionPromptInput[];
  linkedFeedback: LinkedFeedbackInput[];
  memories: RecallMemory[];
  degradedReason?: string | null;
}

function clip(text: string | null | undefined, max: number): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function buildInvestigationQuery(incident: IncidentPromptInput): string {
  const product = incident.product?.model_name ?? 'Smartphone';
  return clip(
    `${product} running OS ${incident.os_version}. New ${incident.severity} severity incident ${incident.incident_code}: ${incident.title}. Category: ${incident.category}. ${incident.description}`,
    1500,
  );
}

export const INVESTIGATION_SYSTEM_INSTRUCTION = [
  "You are CONNECT AI's incident investigation assistant for a smartphone manufacturer. You reason like a senior quality engineer.",
  'Follow these rules strictly:',
  '1. Ground every factual claim in the provided evidence: Hindsight memories, incident records, resolution records, or the new incident itself.',
  '2. Never present an AI hypothesis as a verified root cause. The new incident has no verified root cause yet.',
  '3. Each hypothesis must set basis to one of: historical_evidence (supported by recalled historical records), ai_hypothesis (a plausible AI-generated possibility), or needs_investigation (requires data or tests you do not have).',
  '4. In supportingEvidence and evidenceTrace, cite the exact identifiers provided: "Hindsight memory <id>" or an incident code such as "INC-2026-001" or a resolution title. Never invent identifiers, memory IDs, scores, or quotes.',
  '5. If Hindsight returned no memories, say so in uncertaintyNotes and mark hypotheses as ai_hypothesis or needs_investigation. Do not imply historical evidence exists.',
  '6. If a recalled historical resolution closely matches the new incident, describe it as historical evidence and recommend checking whether the same cause applies — do not declare the new root cause verified.',
  '7. Include at least one corrective and one preventive recommended action when reasonable, plus concrete investigative steps with expected signals.',
  '8. Output only JSON that matches the required schema.',
].join('\n');

export function buildInvestigationPrompt(ctx: InvestigationPromptContext): string {
  const { incident } = ctx;
  const lines: string[] = [];
  lines.push('=== NEW INCIDENT (current case) ===');
  lines.push(`Incident code: ${incident.incident_code}`);
  lines.push(`Title: ${incident.title}`);
  lines.push(`Product: ${incident.product?.model_name ?? 'Unknown'}${incident.product?.sku ? ` (SKU ${incident.product.sku}, hardware ${incident.product.hardware_revision ?? 'n/a'})` : ''}`);
  lines.push(`OS version: ${incident.os_version}`);
  lines.push(`Category: ${incident.category} | Severity: ${incident.severity} | Status: ${incident.status}`);
  lines.push(`Description: ${clip(incident.description, 2000)}`);
  lines.push(`Suspected root cause at intake (unverified): ${clip(incident.suspected_root_cause, 600) || 'none recorded'}`);
  lines.push(`Verified root cause: ${clip(incident.verified_root_cause, 600) || 'none — this incident is not verified'}`);
  if (ctx.linkedFeedback.length) {
    lines.push('');
    lines.push('Linked customer feedback:');
    for (const f of ctx.linkedFeedback.slice(0, 6)) {
      lines.push(`- ${f.customer_ref} (${f.severity}, OS ${f.os_version}): ${clip(f.description, 500)}`);
    }
  }

  lines.push('');
  lines.push('=== HISTORICAL HINDSIGHT MEMORIES (actual results returned by Hindsight Recall) ===');
  if (ctx.memories.length === 0) {
    lines.push(ctx.degradedReason ? `No memories were retrieved. Hindsight Recall failed: ${ctx.degradedReason}` : 'No memories were returned for this query.');
  } else {
    ctx.memories.slice(0, 10).forEach((m, idx) => {
      lines.push(`[Memory ${idx + 1}] id: ${m.id} | type: ${m.type ?? 'unknown'} | context: ${m.context ?? 'n/a'} | relevance(final): ${m.scores?.final != null ? m.scores.final.toFixed(3) : 'not returned'} | mentioned_at: ${m.mentioned_at ?? 'n/a'}`);
      lines.push(clip(m.text, 1600));
    });
  }

  lines.push('');
  lines.push('=== RELATED STRUCTURED INCIDENT RECORDS (database) ===');
  if (ctx.relatedIncidents.length === 0) {
    lines.push('No other incidents were found for this product or category.');
  } else {
    for (const r of ctx.relatedIncidents.slice(0, 6)) {
      lines.push(`- ${r.incident_code} | ${r.title} | ${r.severity} | ${r.status} | OS ${r.os_version} | category: ${r.category}`);
      if (r.verified_root_cause) lines.push(`  Verified root cause: ${clip(r.verified_root_cause, 500)}`);
      else if (r.suspected_root_cause) lines.push(`  Suspected (unverified): ${clip(r.suspected_root_cause, 400)}`);
    }
  }

  lines.push('');
  lines.push('=== DOCUMENTED RESOLUTIONS (database) ===');
  if (ctx.resolutions.length === 0) {
    lines.push('No resolutions are documented for related incidents.');
  } else {
    for (const r of ctx.resolutions.slice(0, 6)) {
      lines.push(`- ${r.title}${r.incident_code ? ` (for ${r.incident_code})` : ''} | effectiveness: ${r.effectiveness_status}`);
      lines.push(`  Root cause: ${clip(r.root_cause_summary, 500)}`);
      lines.push(`  Corrective: ${clip(r.corrective_action, 500)}`);
      lines.push(`  Preventive: ${clip(r.preventive_action, 400)}`);
    }
  }

  lines.push('');
  lines.push('Produce the investigation JSON now. Remember: cite exact memory IDs and incident codes, and separate verified historical evidence from AI hypotheses.');
  return lines.join('\n');
}

export const INVESTIGATION_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Concise evidence-grounded investigation summary for the new incident.' },
    hypotheses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          statement: { type: 'string' },
          basis: { type: 'string', enum: ['historical_evidence', 'ai_hypothesis', 'needs_investigation'] },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          supportingEvidence: { type: 'array', items: { type: 'string' } },
          reasoning: { type: 'string' },
        },
        required: ['statement', 'basis', 'confidence', 'supportingEvidence', 'reasoning'],
      },
    },
    possibleRootCauses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          cause: { type: 'string' },
          likelihood: { type: 'string', enum: ['low', 'medium', 'high'] },
          evidenceBasis: { type: 'string' },
        },
        required: ['cause', 'likelihood', 'evidenceBasis'],
      },
    },
    suggestedSteps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          step: { type: 'string' },
          purpose: { type: 'string' },
          expectedSignal: { type: 'string' },
        },
        required: ['step', 'purpose', 'expectedSignal'],
      },
    },
    recommendedActions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['corrective', 'preventive'] },
          action: { type: 'string' },
          linkedEvidence: { type: 'string' },
        },
        required: ['type', 'action', 'linkedEvidence'],
      },
    },
    evidenceTrace: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          claim: { type: 'string' },
          source: { type: 'string', enum: ['hindsight_memory', 'incident_record', 'resolution_record', 'ai_inference', 'needs_investigation'] },
          reference: { type: 'string' },
          quote: { type: 'string' },
        },
        required: ['claim', 'source', 'reference', 'quote'],
      },
    },
    uncertaintyNotes: { type: 'array', items: { type: 'string' } },
    confidenceExplanation: { type: 'string' },
  },
  required: [
    'summary',
    'hypotheses',
    'possibleRootCauses',
    'suggestedSteps',
    'recommendedActions',
    'evidenceTrace',
    'uncertaintyNotes',
    'confidenceExplanation',
  ],
};

function invalid(path: string): never {
  throw new IntegrationError('invalid_response', 'The AI response did not match the expected investigation format.', { details: `Invalid field: ${path}` });
}

function asString(v: unknown, path: string): string {
  if (typeof v !== 'string') invalid(path);
  return v;
}

function asEnum<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) invalid(path);
  return v as T;
}

function asArray(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) invalid(path);
  return v;
}

function asObject(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid(path);
  return v as Record<string, unknown>;
}

/** Runtime validation of the model output before anything is saved or shown as a finding. */
export function validateInvestigationResult(raw: unknown): InvestigationResult {
  const obj = asObject(raw, 'root');
  const summary = asString(obj.summary, 'summary');
  const confidenceExplanation = asString(obj.confidenceExplanation, 'confidenceExplanation');

  const hypotheses: Hypothesis[] = asArray(obj.hypotheses, 'hypotheses').map((h, i) => {
    const o = asObject(h, `hypotheses[${i}]`);
    return {
      statement: asString(o.statement, `hypotheses[${i}].statement`),
      basis: asEnum<HypothesisBasis>(o.basis, ['historical_evidence', 'ai_hypothesis', 'needs_investigation'], `hypotheses[${i}].basis`),
      confidence: asEnum<ConfidenceLevel>(o.confidence, ['low', 'medium', 'high'], `hypotheses[${i}].confidence`),
      supportingEvidence: asArray(o.supportingEvidence, `hypotheses[${i}].supportingEvidence`).map((e, j) => asString(e, `hypotheses[${i}].supportingEvidence[${j}]`)),
      reasoning: asString(o.reasoning, `hypotheses[${i}].reasoning`),
    };
  });

  const possibleRootCauses: RootCauseCandidate[] = asArray(obj.possibleRootCauses, 'possibleRootCauses').map((c, i) => {
    const o = asObject(c, `possibleRootCauses[${i}]`);
    return {
      cause: asString(o.cause, `possibleRootCauses[${i}].cause`),
      likelihood: asEnum<ConfidenceLevel>(o.likelihood, ['low', 'medium', 'high'], `possibleRootCauses[${i}].likelihood`),
      evidenceBasis: asString(o.evidenceBasis, `possibleRootCauses[${i}].evidenceBasis`),
    };
  });

  const suggestedSteps: SuggestedStep[] = asArray(obj.suggestedSteps, 'suggestedSteps').map((s, i) => {
    const o = asObject(s, `suggestedSteps[${i}]`);
    return {
      step: asString(o.step, `suggestedSteps[${i}].step`),
      purpose: asString(o.purpose, `suggestedSteps[${i}].purpose`),
      expectedSignal: asString(o.expectedSignal, `suggestedSteps[${i}].expectedSignal`),
    };
  });

  const recommendedActions: RecommendedAction[] = asArray(obj.recommendedActions, 'recommendedActions').map((a, i) => {
    const o = asObject(a, `recommendedActions[${i}]`);
    return {
      type: asEnum<'corrective' | 'preventive'>(o.type, ['corrective', 'preventive'], `recommendedActions[${i}].type`),
      action: asString(o.action, `recommendedActions[${i}].action`),
      linkedEvidence: asString(o.linkedEvidence, `recommendedActions[${i}].linkedEvidence`),
    };
  });

  const evidenceTrace: EvidenceTraceItem[] = asArray(obj.evidenceTrace, 'evidenceTrace').map((e, i) => {
    const o = asObject(e, `evidenceTrace[${i}]`);
    return {
      claim: asString(o.claim, `evidenceTrace[${i}].claim`),
      source: asEnum<EvidenceTraceItem['source']>(
        o.source,
        ['hindsight_memory', 'incident_record', 'resolution_record', 'ai_inference', 'needs_investigation'],
        `evidenceTrace[${i}].source`,
      ),
      reference: asString(o.reference, `evidenceTrace[${i}].reference`),
      quote: asString(o.quote, `evidenceTrace[${i}].quote`),
    };
  });

  const uncertaintyNotes = asArray(obj.uncertaintyNotes, 'uncertaintyNotes').map((n, i) => asString(n, `uncertaintyNotes[${i}]`));

  if (!hypotheses.length) invalid('hypotheses (empty)');
  if (!suggestedSteps.length) invalid('suggestedSteps (empty)');

  return { summary, hypotheses, possibleRootCauses, suggestedSteps, recommendedActions, evidenceTrace, uncertaintyNotes, confidenceExplanation };
}

export interface AnalyzeInput {
  gemini: GeminiConfig;
  context: InvestigationPromptContext;
}

export async function analyzeIncident(input: AnalyzeInput): Promise<InvestigationResult> {
  const raw = await generateJson(input.gemini, {
    systemInstruction: INVESTIGATION_SYSTEM_INSTRUCTION,
    prompt: buildInvestigationPrompt(input.context),
    schema: INVESTIGATION_JSON_SCHEMA,
    temperature: 0.2,
  });
  try {
    return validateInvestigationResult(raw);
  } catch (err) {
    if (err instanceof IntegrationError) {
      throw new IntegrationError('invalid_response', sanitizeErrorMessage(err.message), { details: err.details });
    }
    throw err;
  }
}
