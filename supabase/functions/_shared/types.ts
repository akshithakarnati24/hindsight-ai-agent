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

export interface EvidenceTraceItem {
  claim: string;
  source: 'hindsight_memory' | 'incident_record' | 'resolution_record' | 'ai_inference' | 'needs_investigation';
  reference: string;
  quote: string;
}

export interface InvestigationResult {
  summary: string;
  hypotheses: Hypothesis[];
  possibleRootCauses: RootCauseCandidate[];
  suggestedSteps: SuggestedStep[];
  recommendedActions: RecommendedAction[];
  evidenceTrace: EvidenceTraceItem[];
  uncertaintyNotes: string[];
  confidenceExplanation: string;
}

export const HYPOTHESIS_BASIS_LABELS: Record<HypothesisBasis, string> = {
  historical_evidence: 'Evidence supported',
  ai_hypothesis: 'AI hypothesis',
  needs_investigation: 'Needs investigation',
};

export const EVIDENCE_SOURCE_LABELS: Record<EvidenceTraceItem['source'], string> = {
  hindsight_memory: 'Hindsight memory',
  incident_record: 'Incident record',
  resolution_record: 'Resolution record',
  ai_inference: 'AI inference',
  needs_investigation: 'Needs investigation',
};
