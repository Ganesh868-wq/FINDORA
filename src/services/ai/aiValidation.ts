import type { AIItemAnalysis } from '@/types/report';
import { aiAnalysisOutputSchema } from '@/schemas';
import { redactSensitivePII } from '@/utils/privacy';
import { sanitizeStringArray, sanitizeText } from '@/utils/sanitization';

/**
 * Validates untrusted AI JSON output against the strict schema and scrubs accidental PII.
 * Returns null when JSON is malformed or schema validation fails so callers can safely fall back.
 */
export function parseAndValidateAIAnalysis(
  rawPayload: unknown,
  meta: {
    imageHash?: string | undefined;
    source: 'gemini' | 'deterministic_fallback';
    cached: boolean;
  },
): AIItemAnalysis | null {
  try {
    const rawObject =
      typeof rawPayload === 'string' ? (JSON.parse(rawPayload) as unknown) : rawPayload;
    const parsed = aiAnalysisOutputSchema.safeParse(rawObject);
    if (!parsed.success) {
      return null;
    }

    return {
      analysisId: `ai_${Date.now().toString(36)}`,
      ...(meta.imageHash ? { imageHash: meta.imageHash } : {}),
      detectedCategory: parsed.data.detectedCategory,
      detectedColors: sanitizeStringArray(parsed.data.detectedColors),
      ...(parsed.data.detectedBrand
        ? { detectedBrand: sanitizeText(parsed.data.detectedBrand) }
        : {}),
      visualTags: sanitizeStringArray(parsed.data.visualTags),
      shapeAndMaterial: redactSensitivePII(sanitizeText(parsed.data.shapeAndMaterial)),
      semanticKeywords: sanitizeStringArray(parsed.data.semanticKeywords),
      publicSummary: redactSensitivePII(sanitizeText(parsed.data.publicSummary)),
      suggestedVerificationPrompts: sanitizeStringArray(parsed.data.suggestedVerificationPrompts),
      confidenceNote: sanitizeText(parsed.data.confidenceNote),
      analyzedAt: new Date().toISOString(),
      source: meta.source,
      cached: meta.cached,
    };
  } catch {
    return null;
  }
}
