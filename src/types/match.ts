import type { ItemCategory } from '@/config/constants';

export type MatchEvidenceKind =
  | 'category'
  | 'color'
  | 'brand'
  | 'semantic'
  | 'visual'
  | 'location'
  | 'date'
  | 'distinctive';

export interface MatchEvidenceItem {
  kind: MatchEvidenceKind;
  label: string;
  detail: string;
}

export interface MatchContradiction {
  field: string;
  detail: string;
}

export type AgentRoleName =
  | 'Visual Analyst'
  | 'Description Analyst'
  | 'Location Analyst'
  | 'Match Analyst'
  | 'Verification Assistant'
  | 'Recovery Coordinator'
  | 'Safety Analyst';

export interface AgentTaskTrace {
  agent: AgentRoleName;
  task: string;
  outcome: string;
  durationMs: number;
  mode: 'live_ai' | 'deterministic' | 'demo_simulation';
  timestamp: string;
}

export type ConfidenceBand = 'high' | 'medium' | 'low';

export interface MatchCandidate {
  id: string;
  lostReportId: string;
  foundReportId: string;
  lostOwnerUid: string;
  foundOwnerUid: string;
  /** Estimated similarity score from 0 to 100 — never a guaranteed probability or proof of ownership */
  heuristicScore: number;
  confidenceBand: ConfidenceBand;
  confidenceLabel: string;
  isHeuristic: true;
  heuristicDisclaimer: string;
  approximateVisualNote?: string | undefined;
  stageBreakdown: {
    categoryScore: number;
    semanticScore: number;
    attributeScore: number;
    visualScore: number;
    locationScore: number;
    dateScore: number;
  };
  supportingEvidence: MatchEvidenceItem[];
  contradictions: MatchContradiction[];
  missingAttributes: string[];
  explanation: string;
  distanceKm: number;
  dateDeltaDays: number;
  status: 'suggested' | 'verification_requested' | 'verified' | 'rejected' | 'dismissed';
  agentTraces: AgentTaskTrace[];
  createdAt: string;
  updatedAt: string;
}

export interface NaturalLanguageQueryParsed {
  rawQuery: string;
  inferredKind?: 'lost' | 'found';
  inferredCategory?: ItemCategory;
  colors: string[];
  brands: string[];
  keywords: string[];
  locationHint?: string;
  source: 'gemini' | 'deterministic_fallback';
}
