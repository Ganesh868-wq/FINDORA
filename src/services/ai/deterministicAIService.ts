import { ITEM_CATEGORIES, type ItemCategory } from '@/config/constants';
import type { AIItemAnalysis, ItemReport } from '@/types/report';
import type { MatchCandidate, NaturalLanguageQueryParsed } from '@/types/match';
import type { AnalyzeReportInput, IAIService } from '@/services/interfaces';
import { aiAnalysisOutputSchema } from '@/schemas';
import { sanitizeText } from '@/utils/sanitization';

const COLOR_KEYWORDS = [
  'black',
  'white',
  'silver',
  'gray',
  'grey',
  'blue',
  'navy',
  'red',
  'green',
  'yellow',
  'gold',
  'brown',
  'tan',
  'pink',
  'purple',
  'orange',
] as const;

const KNOWN_BRANDS = [
  'apple',
  'samsung',
  'sony',
  'dell',
  'hp',
  'lenovo',
  'nike',
  'adidas',
  'herschel',
  'fjallraven',
  'hydro flask',
  'stanley',
  'ray-ban',
  'oakley',
  'coach',
  'fossil',
  'seiko',
  'casio',
  'logitech',
  'anker',
  'bose',
  'jbl',
  'nintendo',
] as const;

const CATEGORY_HINTS: Array<{ category: ItemCategory; words: readonly string[] }> = [
  {
    category: 'electronics',
    words: [
      'laptop',
      'macbook',
      'phone',
      'iphone',
      'airpods',
      'earbuds',
      'headphones',
      'tablet',
      'ipad',
      'charger',
      'kindle',
      'camera',
      'switch',
    ],
  },
  {
    category: 'wallet_bag',
    words: [
      'wallet',
      'backpack',
      'bag',
      'purse',
      'tote',
      'satchel',
      'pouch',
      'luggage',
      'suitcase',
    ],
  },
  { category: 'keys', words: ['key', 'keys', 'keychain', 'fob', 'lanyard'] },
  {
    category: 'documents_id',
    words: ['id', 'passport', 'license', 'card', 'student card', 'badge', 'permit'],
  },
  {
    category: 'jewelry_watch',
    words: ['watch', 'ring', 'bracelet', 'necklace', 'earring', 'rolex', 'casio', 'seiko'],
  },
  {
    category: 'clothing',
    words: ['jacket', 'hoodie', 'coat', 'sweater', 'hat', 'cap', 'scarf', 'shoe', 'sneaker'],
  },
  {
    category: 'accessories',
    words: ['glasses', 'sunglasses', 'umbrella', 'bottle', 'flask', 'thermos'],
  },
  {
    category: 'books_stationery',
    words: ['book', 'notebook', 'textbook', 'journal', 'planner', 'pen'],
  },
  { category: 'sports_gear', words: ['racket', 'ball', 'helmet', 'skateboard', 'yoga', 'bottle'] },
];

/**
 * Deterministic AI service adapter used in Demo Mode and as a resilient fallback.
 * Implements the exact same IAIService contract as the Cloud Function Gemini adapter.
 * Includes in-memory/hash caching so identical images or inputs are not re-analyzed.
 */
export class DeterministicAIService implements IAIService {
  private readonly analysisCache = new Map<string, AIItemAnalysis>();

  async analyzeReport(input: AnalyzeReportInput): Promise<AIItemAnalysis> {
    const cacheKey =
      input.imageHash ??
      `${input.title.toLowerCase()}::${input.description.toLowerCase().slice(0, 120)}`;
    const existing = this.analysisCache.get(cacheKey);
    if (existing) {
      return { ...existing, cached: true };
    }

    const combined = sanitizeText(
      `${input.title} ${input.description} ${input.colorHint ?? ''} ${input.brandHint ?? ''}`,
    ).toLowerCase();
    const detectedCategory = this.inferCategory(combined, input.categoryHint);
    const detectedColors = this.extractColors(combined, input.colorHint);
    const detectedBrand = this.extractBrand(combined, input.brandHint);

    const words = combined
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const uniqueKeywords = Array.from(new Set(words)).slice(0, 12);

    const visualTags = Array.from(
      new Set([
        ...detectedColors,
        detectedCategory.replace('_', ' '),
        ...(detectedBrand ? [detectedBrand.toLowerCase()] : []),
        ...uniqueKeywords.slice(0, 5),
      ]),
    ).slice(0, 10);

    const candidateRaw = {
      detectedCategory,
      detectedColors,
      detectedBrand,
      visualTags,
      shapeAndMaterial: this.inferMaterial(combined, detectedCategory),
      semanticKeywords: uniqueKeywords.length > 0 ? uniqueKeywords : ['personal', 'item'],
      publicSummary: `${detectedColors[0] ?? 'Unspecified color'} ${detectedCategory.replace('_', ' ')}${detectedBrand ? ` (${detectedBrand})` : ''} with ${uniqueKeywords.slice(0, 3).join(', ') || 'reported details'}.`,
      suggestedVerificationPrompts: this.buildVerificationPrompts(detectedCategory, detectedBrand),
      confidenceNote: input.imageUrl
        ? 'Analyzed using deterministic visual/text extractor with image hash caching.'
        : 'Analyzed from textual clues only (no image uploaded).',
    };

    const validated = aiAnalysisOutputSchema.parse(candidateRaw);
    const analysis: AIItemAnalysis = {
      analysisId: `ai_${Date.now().toString(36)}`,
      ...(input.imageHash ? { imageHash: input.imageHash } : {}),
      ...validated,
      analyzedAt: new Date().toISOString(),
      source: 'deterministic_fallback',
      cached: false,
    };

    this.analysisCache.set(cacheKey, analysis);
    return analysis;
  }

  async parseNaturalLanguageSearch(query: string): Promise<NaturalLanguageQueryParsed> {
    const cleaned = sanitizeText(query);
    const lower = cleaned.toLowerCase();

    let inferredKind: 'lost' | 'found' | undefined;
    if (/\blost\b|\bmissing\b|\bmisplaced\b/.test(lower)) {
      inferredKind = 'lost';
    } else if (/\bfound\b|\bpicked up\b|\bturned in\b/.test(lower)) {
      inferredKind = 'found';
    }

    const inferredCategory = this.inferCategoryFromText(lower);
    const colors = COLOR_KEYWORDS.filter((c) => lower.includes(c));
    const brands = KNOWN_BRANDS.filter((b) => lower.includes(b));

    const locationMatch = lower.match(/\b(?:near|at|in|by)\s+([a-z0-9\s]{3,28})/);
    const locationHint = locationMatch?.[1]?.trim();

    const keywords = lower
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['lost', 'found', 'near', 'the', 'with', 'and'].includes(w));

    return {
      rawQuery: cleaned,
      ...(inferredKind ? { inferredKind } : {}),
      ...(inferredCategory ? { inferredCategory } : {}),
      colors: Array.from(new Set(colors)),
      brands: Array.from(new Set(brands)),
      keywords: Array.from(new Set(keywords)).slice(0, 8),
      ...(locationHint ? { locationHint } : {}),
      source: 'deterministic_fallback',
    };
  }

  async suggestVerificationQuestions(report: {
    title: string;
    category: string;
    description: string;
    distinctiveFeatures: string[];
  }): Promise<string[]> {
    const category = this.inferCategory(
      `${report.title} ${report.description}`.toLowerCase(),
      report.category,
    );
    return this.buildVerificationPrompts(category, undefined);
  }

  async explainMatchCandidate(
    lostReport: ItemReport,
    foundReport: ItemReport,
    candidate: Omit<MatchCandidate, 'explanation'>,
  ): Promise<string> {
    const evidenceText = candidate.supportingEvidence
      .slice(0, 3)
      .map((e) => e.label.toLowerCase())
      .join(', ');
    const conflictText =
      candidate.contradictions.length > 0
        ? ` Contradiction noted: ${candidate.contradictions[0]?.detail ?? ''}`
        : '';
    return `Heuristic match (${candidate.heuristicScore}/100) comparing "${lostReport.title}" and "${foundReport.title}" based on ${evidenceText || 'category overlap'} within ~${candidate.distanceKm} km and ${candidate.dateDeltaDays} day(s).${conflictText}`;
  }

  private inferCategory(text: string, hint?: string): ItemCategory {
    if (hint) {
      const valid = ITEM_CATEGORIES.find((c) => c.value === hint);
      if (valid && !this.inferCategoryFromText(text)) {
        return valid.value;
      }
      if (valid) return valid.value;
    }
    return this.inferCategoryFromText(text) ?? 'other';
  }

  private inferCategoryFromText(text: string): ItemCategory | undefined {
    for (const entry of CATEGORY_HINTS) {
      if (entry.words.some((w) => text.includes(w))) {
        return entry.category;
      }
    }
    return undefined;
  }

  private extractColors(text: string, hint?: string): string[] {
    const found = new Set<string>();
    if (hint && hint.trim()) found.add(hint.trim().toLowerCase());
    for (const color of COLOR_KEYWORDS) {
      if (text.includes(color)) found.add(color === 'grey' ? 'gray' : color);
    }
    return found.size > 0 ? Array.from(found).slice(0, 3) : ['unspecified'];
  }

  private extractBrand(text: string, hint?: string): string | undefined {
    if (hint && hint.trim().length > 0) return hint.trim();
    const matched = KNOWN_BRANDS.find((b) => text.includes(b));
    return matched ? matched.charAt(0).toUpperCase() + matched.slice(1) : undefined;
  }

  private inferMaterial(text: string, category: ItemCategory): string {
    if (text.includes('leather')) return 'Leather / stitched casing';
    if (text.includes('metal') || text.includes('aluminum') || text.includes('steel')) {
      return 'Brushed metal / rigid frame';
    }
    if (text.includes('canvas') || text.includes('nylon') || text.includes('fabric')) {
      return 'Woven fabric / nylon shell';
    }
    switch (category) {
      case 'electronics':
        return 'Smooth anodized metal or polycarbonate enclosure';
      case 'wallet_bag':
        return 'Structured textile or leather carry item';
      case 'keys':
        return 'Metallic key ring with attached fob or tag';
      default:
        return 'Personal everyday carry item';
    }
  }

  private buildVerificationPrompts(category: ItemCategory, brand?: string): string[] {
    const brandMention = brand ? ` (${brand})` : '';
    switch (category) {
      case 'electronics':
        return [
          `What lock-screen wallpaper, sticker, or case detail is on this device${brandMention}?`,
          'Name the last 4 characters of a serial number, engraving, or hidden inside mark.',
          'What accessory or cable was stored with it, if any?',
        ];
      case 'wallet_bag':
        return [
          'Name two non-sensitive items or cards inside a pocket or compartment.',
          'Describe any hidden zipper tag, keychain, or wear mark not visible in photos.',
          'Approximately how much cash or what transit card color is inside?',
        ];
      case 'keys':
        return [
          'How many keys are on the ring and what type of fob or tag is attached?',
          'Describe any inscription, color cap, or loyalty tag on the keychain.',
        ];
      default:
        return [
          'Describe a distinctive scratch, initials, sticker, or inside detail not shown publicly.',
          'Where inside the venue area do you think it was misplaced?',
        ];
    }
  }
}
