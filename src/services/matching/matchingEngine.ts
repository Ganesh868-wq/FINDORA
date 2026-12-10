import {
  CONFIDENCE_BANDS,
  CONTRADICTION_PENALTIES,
  DEFAULT_MATCH_DATE_WINDOW_DAYS,
  DEFAULT_MATCH_RADIUS_KM,
  ITEM_CATEGORIES,
  MATCH_WEIGHTS,
  type ItemCategory,
} from '@/config/constants';
import type {
  AgentTaskTrace,
  ConfidenceBand,
  MatchCandidate,
  MatchContradiction,
  MatchEvidenceItem,
} from '@/types/match';
import type { ItemReport } from '@/types/report';
import { calculateDateProximityScore, daysBetweenIsoDates } from '@/utils/date';
import { calculateLocationProximityScore, haversineDistanceKm } from '@/utils/geo';
import { normalizeForComparison } from '@/utils/sanitization';

export const HEURISTIC_DISCLAIMER =
  'Estimated similarity score based on reported metadata and approximate visual clues — not a guaranteed probability or proof of ownership.';

export const APPROXIMATE_IMAGE_MATCH_NOTE =
  'Image matching compares general visual features (color, shape, and visible category) and is approximate — never identical-object recognition.';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'near',
  'from',
  'this',
  'that',
  'lost',
  'found',
  'item',
  'inside',
  'about',
  'around',
  'have',
  'been',
]);

export function getConfidenceBand(score: number): { band: ConfidenceBand; label: string } {
  if (score >= CONFIDENCE_BANDS.highMin) {
    return { band: 'high', label: 'High Estimated Similarity' };
  }
  if (score >= CONFIDENCE_BANDS.mediumMin) {
    return { band: 'medium', label: 'Moderate Estimated Similarity' };
  }
  return { band: 'low', label: 'Low Estimated Similarity' };
}

export function tokenizeSemanticText(text: string): Set<string> {
  const normalized = normalizeForComparison(text);
  const tokens = normalized
    .split(' ')
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
  return new Set(tokens);
}

export function computeJaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : Math.round((intersection / union) * 100) / 100;
}

export function areCategoriesCompatible(catA: ItemCategory, catB: ItemCategory): number {
  if (catA === catB) return 1;
  const metaA = ITEM_CATEGORIES.find((c) => c.value === catA);
  if (metaA?.compatibleWith.includes(catB)) return 0.65;
  return 0;
}

export function compareColors(
  colorA: string,
  secondaryA: string | undefined,
  colorB: string,
  secondaryB: string | undefined,
): { score: number; matched: boolean; conflict: boolean; missing: boolean } {
  const primaryA = normalizeForComparison(colorA);
  const primaryB = normalizeForComparison(colorB);
  const isMissingA = !primaryA || primaryA === 'unspecified' || primaryA === 'unknown';
  const isMissingB = !primaryB || primaryB === 'unspecified' || primaryB === 'unknown';

  // Missing attributes must NOT count as matches
  if (isMissingA || isMissingB) {
    return { score: 0, matched: false, conflict: false, missing: true };
  }

  const allA = [primaryA, secondaryA ? normalizeForComparison(secondaryA) : ''].filter(Boolean);
  const allB = [primaryB, secondaryB ? normalizeForComparison(secondaryB) : ''].filter(Boolean);

  if (primaryA === primaryB) {
    return { score: 1, matched: true, conflict: false, missing: false };
  }
  const overlap = allA.some((c) => allB.includes(c));
  if (overlap) {
    return { score: 0.7, matched: true, conflict: false, missing: false };
  }
  return { score: 0, matched: false, conflict: true, missing: false };
}

export function evaluateVerificationAlignment(
  expectedNormalizedAnswers: readonly string[],
  submittedAnswers: readonly string[],
): number {
  if (expectedNormalizedAnswers.length === 0 || submittedAnswers.length === 0) {
    return 0;
  }
  let totalScore = 0;
  const count = Math.min(expectedNormalizedAnswers.length, submittedAnswers.length);

  for (let i = 0; i < count; i += 1) {
    const expected = normalizeForComparison(expectedNormalizedAnswers[i] ?? '');
    const actual = normalizeForComparison(submittedAnswers[i] ?? '');
    if (!expected || !actual) continue;

    if (expected === actual || actual.includes(expected) || expected.includes(actual)) {
      totalScore += 1;
    } else {
      const sim = computeJaccardSimilarity(
        tokenizeSemanticText(expected),
        tokenizeSemanticText(actual),
      );
      totalScore += sim;
    }
  }

  return Math.round((totalScore / count) * 100) / 100;
}

export function detectSafetyAnomalies(reportA: ItemReport, reportB: ItemReport): string[] {
  const flags: string[] = [];
  if (reportA.ownerUid === reportB.ownerUid) {
    flags.push('Same account submitted both lost and found reports.');
  }
  const combined = `${reportA.description} ${reportB.description}`.toLowerCase();
  if (
    combined.includes('wire transfer') ||
    combined.includes('crypto') ||
    combined.includes('send money first') ||
    combined.includes('gift card')
  ) {
    flags.push('Potential financial solicitation language detected.');
  }
  return flags;
}

/**
 * Deduplicates near-identical reports by normalized owner, kind, category, title, and date
 * so duplicate submissions do not produce redundant match entries.
 */
export function deduplicateCandidateReports(reports: readonly ItemReport[]): ItemReport[] {
  const seenSignatures = new Set<string>();
  const unique: ItemReport[] = [];

  for (const report of reports) {
    const sig = [
      report.ownerUid,
      report.kind,
      report.category,
      normalizeForComparison(report.title),
      report.eventDate,
    ].join('|');

    if (seenSignatures.has(sig)) {
      continue;
    }
    seenSignatures.add(sig);
    unique.push(report);
  }
  return unique;
}

export interface AISemanticOverride {
  semanticBoost: number; // 0..1 optional AI semantic similarity from trusted server Gemini call
  reasoning?: string;
}

export interface MatchingPipelineOptions {
  maxRadiusKm?: number;
  maxDateWindowDays?: number;
  minScoreThreshold?: number;
  executionMode?: 'live_ai' | 'deterministic' | 'demo_simulation';
  aiSemanticByReportId?: Record<string, AISemanticOverride>;
}

/**
 * FINDORA 5-Stage Weighted Matching Pipeline
 *
 * Scoring design:
 * 1. Weighted base (0..100) using configurable `MATCH_WEIGHTS`:
 *    category (0.20) + semantic (0.32) + attributes [color+brand] (0.20) +
 *    visual AI tags (0.13) + location proximity (0.08) + date proximity (0.07).
 * 2. Missing attributes (missing brand, missing color, missing photo) receive 0 points
 *    so absent metadata never inflates similarity.
 * 3. Contradictions incur explicit point deductions (`CONTRADICTION_PENALTIES`):
 *    conflicting brand (-12 pts), conflicting primary color (-8 pts).
 * 4. Location-only safeguard: if descriptive/attribute/visual signals are weak
 *    (semantic < 0.12 && attributes <= 0.35 && visual < 0.30), the score is capped at 45
 *    so nearby location alone can never yield a moderate or high similarity match.
 */
export function runStagedMatchingPipeline(
  sourceReport: ItemReport,
  candidatePool: readonly ItemReport[],
  options: MatchingPipelineOptions = {},
): MatchCandidate[] {
  const maxRadiusKm = options.maxRadiusKm ?? DEFAULT_MATCH_RADIUS_KM;
  const maxDateWindowDays = options.maxDateWindowDays ?? DEFAULT_MATCH_DATE_WINDOW_DAYS;
  const minScoreThreshold = options.minScoreThreshold ?? CONFIDENCE_BANDS.minCandidateThreshold;
  const executionMode = options.executionMode ?? 'deterministic';

  const oppositeKind = sourceReport.kind === 'lost' ? 'found' : 'lost';
  const deduplicatedPool = deduplicateCandidateReports(candidatePool);
  const eligible = deduplicatedPool.filter(
    (item) =>
      item.id !== sourceReport.id &&
      item.kind === oppositeKind &&
      item.status !== 'deactivated' &&
      item.status !== 'recovered' &&
      item.ownerUid !== sourceReport.ownerUid,
  );

  const seenPairs = new Set<string>();
  const results: MatchCandidate[] = [];

  for (const candidate of eligible) {
    const stageStart = Date.now();
    const lost = sourceReport.kind === 'lost' ? sourceReport : candidate;
    const found = sourceReport.kind === 'found' ? sourceReport : candidate;

    const pairKey = `${lost.id}__${found.id}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);

    // Stage 1: Deterministic Category Filter
    const categoryScore = areCategoriesCompatible(lost.category, found.category);
    if (categoryScore === 0) {
      continue;
    }

    // Stage 2: Date & Location Constraint Filter
    const distanceKm = haversineDistanceKm(
      lost.location.approxLat,
      lost.location.approxLng,
      found.location.approxLat,
      found.location.approxLng,
    );
    const dateDeltaDays = daysBetweenIsoDates(lost.eventDate, found.eventDate);

    if (distanceKm > maxRadiusKm || dateDeltaDays > maxDateWindowDays) {
      continue;
    }

    const locationScore = calculateLocationProximityScore(distanceKm, maxRadiusKm);
    const dateScore = calculateDateProximityScore(dateDeltaDays, maxDateWindowDays);

    // Stage 3: Text Normalization, Semantic Descriptions & Attributes
    const lostTokens = tokenizeSemanticText(
      [
        lost.title,
        lost.description,
        ...lost.distinctiveFeatures,
        ...(lost.aiAnalysis?.semanticKeywords ?? []),
      ].join(' '),
    );
    const foundTokens = tokenizeSemanticText(
      [
        found.title,
        found.description,
        ...found.distinctiveFeatures,
        ...(found.aiAnalysis?.semanticKeywords ?? []),
      ].join(' '),
    );
    let semanticScore = computeJaccardSimilarity(lostTokens, foundTokens);

    const aiOverride = options.aiSemanticByReportId?.[candidate.id];
    if (aiOverride && Number.isFinite(aiOverride.semanticBoost)) {
      const clampedAi = Math.max(0, Math.min(1, aiOverride.semanticBoost));
      semanticScore = Math.round((semanticScore * 0.55 + clampedAi * 0.45) * 100) / 100;
    }

    const colorCheck = compareColors(
      lost.primaryColor,
      lost.secondaryColor,
      found.primaryColor,
      found.secondaryColor,
    );

    const lostBrand = lost.brand ? normalizeForComparison(lost.brand) : '';
    const foundBrand = found.brand ? normalizeForComparison(found.brand) : '';
    // Missing brand receives 0 (never counts as a match)
    let brandScore = 0;
    let brandMatched = false;
    let brandConflict = false;
    if (lostBrand && foundBrand) {
      if (
        lostBrand === foundBrand ||
        lostBrand.includes(foundBrand) ||
        foundBrand.includes(lostBrand)
      ) {
        brandScore = 1;
        brandMatched = true;
      } else {
        brandScore = 0;
        brandConflict = true;
      }
    }

    const attributeScore = Math.round((colorCheck.score * 0.6 + brandScore * 0.4) * 100) / 100;

    // Stage 4: Approximate Visual Feature / AI Tags Comparison
    const lostVisual = new Set(
      (lost.aiAnalysis?.visualTags ?? []).map((t) => normalizeForComparison(t)).filter(Boolean),
    );
    const foundVisual = new Set(
      (found.aiAnalysis?.visualTags ?? []).map((t) => normalizeForComparison(t)).filter(Boolean),
    );
    const hasBothVisualTags = lostVisual.size > 0 && foundVisual.size > 0;
    const visualScore = hasBothVisualTags ? computeJaccardSimilarity(lostVisual, foundVisual) : 0;

    // Stage 5: Weighted Scoring, Contradiction Penalties & Location-Only Safeguard
    const rawWeighted =
      (categoryScore * MATCH_WEIGHTS.category +
        semanticScore * MATCH_WEIGHTS.semantic +
        attributeScore * MATCH_WEIGHTS.attributes +
        visualScore * MATCH_WEIGHTS.visual +
        locationScore * MATCH_WEIGHTS.location +
        dateScore * MATCH_WEIGHTS.date) *
      100;

    let penalty = 0;
    if (brandConflict) penalty += CONTRADICTION_PENALTIES.brandConflictPoints;
    if (colorCheck.conflict) penalty += CONTRADICTION_PENALTIES.colorConflictPoints;

    let heuristicScore = Math.min(99, Math.max(1, Math.round(rawWeighted - penalty)));

    const weakNonLocationEvidence =
      semanticScore < 0.12 && attributeScore < 0.35 && visualScore < 0.3;
    if (weakNonLocationEvidence && heuristicScore > 45) {
      heuristicScore = 45;
    }

    if (heuristicScore < minScoreThreshold) {
      continue;
    }

    const supportingEvidence: MatchEvidenceItem[] = [];
    const contradictions: MatchContradiction[] = [];
    const missingAttributes: string[] = [];

    if (categoryScore === 1) {
      supportingEvidence.push({
        kind: 'category',
        label: 'Exact category match',
        detail: `Both reports classify the item under ${lost.category.replace('_', ' ')}.`,
      });
    } else {
      supportingEvidence.push({
        kind: 'category',
        label: 'Compatible category',
        detail: `Categories ${lost.category} and ${found.category} often overlap.`,
      });
    }

    if (colorCheck.matched) {
      supportingEvidence.push({
        kind: 'color',
        label: 'Matching color profile',
        detail: `Reported primary/secondary colors align (${lost.primaryColor} vs ${found.primaryColor}).`,
      });
    } else if (colorCheck.conflict) {
      contradictions.push({
        field: 'Primary color',
        detail: `Lost report states "${lost.primaryColor}" whereas found report states "${found.primaryColor}" (-${CONTRADICTION_PENALTIES.colorConflictPoints} pts).`,
      });
    } else if (colorCheck.missing) {
      missingAttributes.push('Primary color missing or unspecified on one or both reports.');
    }

    if (brandMatched && lost.brand) {
      supportingEvidence.push({
        kind: 'brand',
        label: 'Matching brand',
        detail: `Both reports reference ${lost.brand}.`,
      });
    } else if (brandConflict) {
      contradictions.push({
        field: 'Brand',
        detail: `Different brands reported: "${lost.brand ?? ''}" vs "${found.brand ?? ''}" (-${CONTRADICTION_PENALTIES.brandConflictPoints} pts).`,
      });
    } else if (!lostBrand || !foundBrand) {
      missingAttributes.push('Brand missing on one or both reports (not counted as a match).');
    }

    if (semanticScore >= 0.2) {
      supportingEvidence.push({
        kind: 'semantic',
        label: 'Overlapping item descriptors',
        detail: 'Descriptions and distinctive clues share key identifying vocabulary.',
      });
    }

    if (hasBothVisualTags && visualScore >= 0.35) {
      supportingEvidence.push({
        kind: 'visual',
        label: 'Approximate visual tag alignment',
        detail: 'Extracted general visual features (color, shape, category) overlap.',
      });
    } else if (!lost.imageUrl || !found.imageUrl) {
      missingAttributes.push(
        'Photo or visual analysis missing on one or both reports — image matching limited.',
      );
    }

    if (distanceKm <= 5) {
      supportingEvidence.push({
        kind: 'location',
        label: 'Nearby approximate location',
        detail: `Reported within ~${distanceKm} km (${lost.location.areaLabel} / ${found.location.areaLabel}).`,
      });
    }

    if (dateDeltaDays <= 5) {
      supportingEvidence.push({
        kind: 'date',
        label: 'Close reporting timeline',
        detail: `Events occurred within ${dateDeltaDays} day(s) of each other.`,
      });
    }

    if (weakNonLocationEvidence) {
      missingAttributes.push(
        'Insufficient descriptive or attribute overlap — proximity alone cannot yield high similarity.',
      );
    }

    const safetyFlags = detectSafetyAnomalies(lost, found);
    if (safetyFlags.length > 0) {
      contradictions.push({
        field: 'Safety Check',
        detail: safetyFlags.join(' '),
      });
    }

    const { band, label } = getConfidenceBand(heuristicScore);
    const nowIso = new Date().toISOString();
    const durationMs = Math.max(1, Date.now() - stageStart);
    const agentTraces: AgentTaskTrace[] = [
      {
        agent: 'Visual Analyst',
        task: 'Compare general visual feature tags (color, shape, category)',
        outcome: hasBothVisualTags
          ? `Approximate visual overlap ${Math.round(visualScore * 100)}% (not exact recognition)`
          : 'No shared visual analysis tags (0 visual points awarded)',
        durationMs,
        mode: executionMode,
        timestamp: nowIso,
      },
      {
        agent: 'Description Analyst',
        task: 'Normalize text & evaluate semantic token and brand clues',
        outcome: `Semantic overlap ${Math.round(semanticScore * 100)}%`,
        durationMs,
        mode: executionMode,
        timestamp: nowIso,
      },
      {
        agent: 'Location Analyst',
        task: 'Compute haversine proximity and date delta',
        outcome: `~${distanceKm} km apart, ${dateDeltaDays} day(s) difference`,
        durationMs,
        mode: executionMode,
        timestamp: nowIso,
      },
      {
        agent: 'Match Analyst',
        task: 'Apply weighted scoring, contradiction penalties & confidence band',
        outcome: `Score ${heuristicScore}/100 (${label})`,
        durationMs,
        mode: executionMode,
        timestamp: nowIso,
      },
      {
        agent: 'Safety Analyst',
        task: 'Screen candidate pair for policy or fraud indicators',
        outcome:
          safetyFlags.length > 0
            ? `Flagged: ${safetyFlags[0] ?? 'Policy review required'}`
            : 'No anomalies detected',
        durationMs,
        mode: executionMode,
        timestamp: nowIso,
      },
    ];

    const explanation =
      aiOverride?.reasoning ??
      buildDeterministicExplanation(
        heuristicScore,
        label,
        supportingEvidence,
        contradictions,
        distanceKm,
        dateDeltaDays,
      );

    results.push({
      id: `match_${lost.id}_${found.id}`,
      lostReportId: lost.id,
      foundReportId: found.id,
      lostOwnerUid: lost.ownerUid,
      foundOwnerUid: found.ownerUid,
      heuristicScore,
      confidenceBand: band,
      confidenceLabel: label,
      isHeuristic: true,
      heuristicDisclaimer: HEURISTIC_DISCLAIMER,
      ...(lost.imageUrl || found.imageUrl
        ? { approximateVisualNote: APPROXIMATE_IMAGE_MATCH_NOTE }
        : {}),
      stageBreakdown: {
        categoryScore: Math.round(categoryScore * 100),
        semanticScore: Math.round(semanticScore * 100),
        attributeScore: Math.round(attributeScore * 100),
        visualScore: Math.round(visualScore * 100),
        locationScore: Math.round(locationScore * 100),
        dateScore: Math.round(dateScore * 100),
      },
      supportingEvidence,
      contradictions,
      missingAttributes,
      explanation,
      distanceKm,
      dateDeltaDays,
      status: 'suggested',
      agentTraces,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  return results.sort((a, b) => b.heuristicScore - a.heuristicScore);
}

function buildDeterministicExplanation(
  score: number,
  confidenceLabel: string,
  evidence: readonly MatchEvidenceItem[],
  contradictions: readonly MatchContradiction[],
  distanceKm: number,
  dateDeltaDays: number,
): string {
  const topEvidence = evidence
    .slice(0, 3)
    .map((e) => e.label.toLowerCase())
    .join(', ');
  const contradictionPart =
    contradictions.length > 0
      ? ` Contradiction(s) penalized: ${contradictions[0]?.detail ?? ''}`
      : '';
  return `${confidenceLabel} (${score}/100) based on ${topEvidence || 'category compatibility'}, reported ~${distanceKm} km apart within ${dateDeltaDays} day(s).${contradictionPart} Verify private ownership details before coordinating handover.`;
}
