import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { z } from 'zod';
import {
  analyzeItemWithGemini,
  compareCandidatesWithGemini,
  parseSearchWithGemini,
} from './gemini';
import { enforceRateLimit, requireAdminOrModerator, requireAuth, sanitizeServerText } from './security';

admin.initializeApp();
const db = admin.firestore();
const geminiApiKey = defineSecret('GEMINI_API_KEY');

const analyzeInputSchema = z.object({
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(1500),
  categoryHint: z.string().max(40).optional(),
  colorHint: z.string().max(40).optional(),
  brandHint: z.string().max(60).optional(),
  imageHash: z.string().max(160).optional(),
});

interface ServerReportDoc {
  ownerUid: string;
  kind: 'lost' | 'found';
  status: string;
  title: string;
  category: string;
  description: string;
  brand?: string;
  primaryColor: string;
  secondaryColor?: string;
  distinctiveFeatures?: string[];
  eventDate: string;
  location: {
    areaLabel: string;
    venueType: string;
    approxLat: number;
    approxLng: number;
  };
  imageUrl?: string;
  aiAnalysis?: {
    visualTags?: string[];
    semanticKeywords?: string[];
  };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return Math.round((inter / (a.size + b.size - inter)) * 100) / 100;
}

export const analyzeItemReport = onCall(
  {
    enforceAppCheck: true,
    secrets: [geminiApiKey],
    timeoutSeconds: 30,
    memory: '256MiB',
  },
  async (request) => {
    const uid = requireAuth(request);
    await enforceRateLimit(db, uid, 'ai_analyze', 15, 60_000);

    const parsed = analyzeInputSchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid report analysis payload.');
    }

    if (parsed.data.imageHash) {
      const cacheRef = db.collection('aiAnalysisCache').doc(parsed.data.imageHash);
      const cached = await cacheRef.get();
      if (cached.exists) {
        return { ...(cached.data() as Record<string, unknown>), cached: true };
      }
    }

    const apiKey = geminiApiKey.value() || process.env['GEMINI_API_KEY'];
    if (!apiKey) {
      throw new HttpsError('failed-precondition', 'Gemini API key is not configured on server.');
    }

    const result = await analyzeItemWithGemini(apiKey, parsed.data);
    const payload = {
      analysisId: `ai_${Date.now().toString(36)}`,
      ...(parsed.data.imageHash ? { imageHash: parsed.data.imageHash } : {}),
      ...result,
      analyzedAt: new Date().toISOString(),
      source: 'gemini',
      cached: false,
    };

    if (parsed.data.imageHash) {
      await db.collection('aiAnalysisCache').doc(parsed.data.imageHash).set(payload);
    }

    return payload;
  },
);

export const parseNaturalLanguageSearch = onCall(
  {
    enforceAppCheck: true,
    secrets: [geminiApiKey],
    timeoutSeconds: 15,
  },
  async (request) => {
    const uid = requireAuth(request);
    await enforceRateLimit(db, uid, 'ai_search', 30, 60_000);

    const querySchema = z.object({ query: z.string().trim().min(2).max(200) });
    const parsed = querySchema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Search query must be 2-200 characters.');
    }

    const apiKey = geminiApiKey.value() || process.env['GEMINI_API_KEY'];
    if (!apiKey) {
      throw new HttpsError('failed-precondition', 'Gemini API key is not configured on server.');
    }

    const result = await parseSearchWithGemini(apiKey, parsed.data.query);
    return {
      rawQuery: sanitizeServerText(parsed.data.query),
      ...result,
      source: 'gemini',
    };
  },
);

export const generateVerificationQuestions = onCall(
  { enforceAppCheck: true },
  async (request) => {
    requireAuth(request);
    const schema = z.object({
      title: z.string().trim().min(2).max(120),
      category: z.string().trim().min(2).max(40),
    });
    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid verification question request.');
    }

    if (parsed.data.category === 'electronics') {
      return {
        questions: [
          'What lock-screen wallpaper, sticker, or case detail is on this device?',
          'Provide the last 4 characters of a serial number or inside engraving.',
        ],
      };
    }
    return {
      questions: [
        'Describe a hidden sticker, inside compartment item, or subtle scuff not shown publicly.',
        'Where inside the approximate area do you believe the item was dropped?',
      ],
    };
  },
);

export const findAndExplainMatches = onCall(
  {
    enforceAppCheck: true,
    secrets: [geminiApiKey],
    timeoutSeconds: 30,
  },
  async (request) => {
    const uid = requireAuth(request);
    await enforceRateLimit(db, uid, 'match_pipeline', 20, 60_000);

    const input = z.object({ reportId: z.string().min(1).max(120) }).safeParse(request.data);
    if (!input.success) {
      throw new HttpsError('invalid-argument', 'Invalid reportId.');
    }

    const sourceSnap = await db.collection('reports').doc(input.data.reportId).get();
    if (!sourceSnap.exists) {
      throw new HttpsError('not-found', 'Source report not found.');
    }
    const source = sourceSnap.data() as ServerReportDoc;
    const isAdmin =
      request.auth?.token?.['admin'] === true ||
      request.auth?.token?.['role'] === 'admin' ||
      request.auth?.token?.['role'] === 'moderator';

    if (source.ownerUid !== uid && !isAdmin) {
      throw new HttpsError('permission-denied', 'Only the report owner can view match rankings.');
    }

    const oppositeKind = source.kind === 'lost' ? 'found' : 'lost';
    // Bounded query by opposite kind + category + status (avoids loading entire collection)
    const candidateSnap = await db
      .collection('reports')
      .where('kind', '==', oppositeKind)
      .where('category', '==', source.category)
      .where('status', 'in', ['active', 'matched', 'verification_pending'])
      .limit(40)
      .get();

    const filteredCandidates = candidateSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as ServerReportDoc) }))
      .filter((c) => c.ownerUid !== source.ownerUid);

    const apiKey = geminiApiKey.value() || process.env['GEMINI_API_KEY'];
    let aiComparisons: Record<string, { semanticBoost: number; reasoning: string }> = {};
    if (apiKey && filteredCandidates.length > 0) {
      try {
        const aiRes = await compareCandidatesWithGemini(apiKey, source, filteredCandidates);
        aiComparisons = Object.fromEntries(
          aiRes.comparisons.map((c) => [c.candidateId, { semanticBoost: c.semanticBoost, reasoning: c.reasoning }]),
        );
      } catch {
        // Graceful fallback to deterministic scoring if Gemini fails or returns invalid JSON
      }
    }

    const now = new Date().toISOString();
    const savedMatches: Array<Record<string, unknown>> = [];

    for (const candidate of filteredCandidates) {
      const lost = source.kind === 'lost' ? { id: sourceSnap.id, ...source } : candidate;
      const found = source.kind === 'found' ? { id: sourceSnap.id, ...source } : candidate;

      const distanceKm = haversineKm(
        lost.location.approxLat,
        lost.location.approxLng,
        found.location.approxLat,
        found.location.approxLng,
      );
      if (distanceKm > 35) continue;

      const dateDeltaDays = Math.round(
        Math.abs(Date.parse(lost.eventDate) - Date.parse(found.eventDate)) / (24 * 60 * 60 * 1000),
      );
      if (dateDeltaDays > 45) continue;

      const lostTokens = tokenize(`${lost.title} ${lost.description}`);
      const foundTokens = tokenize(`${found.title} ${found.description}`);
      let semantic = jaccard(lostTokens, foundTokens);
      const aiSignal = aiComparisons[candidate.id];
      if (aiSignal) {
        semantic = Math.round((semantic * 0.55 + aiSignal.semanticBoost * 0.45) * 100) / 100;
      }

      const sameColor =
        lost.primaryColor.toLowerCase() === found.primaryColor.toLowerCase();
      const brandConflict =
        Boolean(lost.brand && found.brand) &&
        lost.brand?.toLowerCase() !== found.brand?.toLowerCase();
      const sameBrand =
        Boolean(lost.brand && found.brand) &&
        lost.brand?.toLowerCase() === found.brand?.toLowerCase();

      const attributeScore = (sameColor ? 0.6 : 0) + (sameBrand ? 0.4 : 0);
      const locationScore = Math.max(0, 1 - distanceKm / 35);
      const dateScore = Math.max(0, 1 - dateDeltaDays / 45);

      let score = Math.round(
        (1 * 0.2 + semantic * 0.32 + attributeScore * 0.2 + 0 + locationScore * 0.08 + dateScore * 0.07) * 100,
      );
      if (brandConflict) score -= 12;
      if (!sameColor && lost.primaryColor && found.primaryColor) score -= 8;
      if (semantic < 0.12 && attributeScore < 0.35) score = Math.min(score, 45);
      score = Math.min(99, Math.max(1, score));

      if (score < 32) continue;

      const matchId = `match_${lost.id}_${found.id}`;
      const matchRef = db.collection('matches').doc(matchId);
      const existingSnap = await matchRef.get();
      const existingStatus = existingSnap.exists
        ? (existingSnap.data() as { status?: string }).status ?? 'suggested'
        : 'suggested';

      const confidenceBand = score >= 75 ? 'high' : score >= 55 ? 'medium' : 'low';
      const confidenceLabel =
        confidenceBand === 'high'
          ? 'High Estimated Similarity'
          : confidenceBand === 'medium'
            ? 'Moderate Estimated Similarity'
            : 'Low Estimated Similarity';

      const matchPayload = {
        lostReportId: lost.id,
        foundReportId: found.id,
        lostOwnerUid: lost.ownerUid,
        foundOwnerUid: found.ownerUid,
        heuristicScore: score,
        confidenceBand,
        confidenceLabel,
        isHeuristic: true,
        heuristicDisclaimer:
          'Estimated similarity score based on reported metadata — not a guaranteed probability or proof of ownership.',
        stageBreakdown: {
          categoryScore: 100,
          semanticScore: Math.round(semantic * 100),
          attributeScore: Math.round(attributeScore * 100),
          visualScore: 0,
          locationScore: Math.round(locationScore * 100),
          dateScore: Math.round(dateScore * 100),
        },
        supportingEvidence: [
          { kind: 'category', label: 'Exact category match', detail: `Category: ${lost.category}` },
          ...(sameColor
            ? [{ kind: 'color', label: 'Matching color profile', detail: `Color: ${lost.primaryColor}` }]
            : []),
          ...(sameBrand
            ? [{ kind: 'brand', label: 'Matching brand', detail: `Brand: ${lost.brand ?? ''}` }]
            : []),
        ],
        contradictions: brandConflict
          ? [{ field: 'Brand', detail: `Different brands: ${lost.brand ?? ''} vs ${found.brand ?? ''}` }]
          : [],
        missingAttributes:
          !lost.brand || !found.brand ? ['Brand missing on one or both reports.'] : [],
        explanation:
          aiSignal?.reasoning ??
          `${confidenceLabel} (${score}/100) within ~${distanceKm} km and ${dateDeltaDays} day(s).`,
        distanceKm,
        dateDeltaDays,
        status: existingStatus,
        agentTraces: [],
        createdAt: existingSnap.exists
          ? ((existingSnap.data() as { createdAt?: string }).createdAt ?? now)
          : now,
        updatedAt: now,
      };

      await matchRef.set(matchPayload, { merge: true });
      savedMatches.push({ id: matchId, ...matchPayload });

      if (!existingSnap.exists && score >= 55) {
        const recipientUid = source.kind === 'found' ? lost.ownerUid : found.ownerUid;
        await db.collection('notifications').add({
          recipientUid,
          type: 'match_found',
          title: `Potential match (${score}/100 estimated similarity)`,
          message: `A report in ${source.category} may match your item near ${source.location.areaLabel}.`,
          linkTo: `/reports/${source.kind === 'found' ? lost.id : found.id}`,
          read: false,
          createdAt: now,
        });
      }
    }

    return {
      matches: savedMatches.sort(
        (a, b) => Number(b['heuristicScore'] ?? 0) - Number(a['heuristicScore'] ?? 0),
      ),
    };
  },
);

export const getVerificationQuestions = onCall(
  { enforceAppCheck: true },
  async (request) => {
    requireAuth(request);
    const input = z.object({ reportId: z.string().min(1).max(100) }).safeParse(request.data);
    if (!input.success) {
      throw new HttpsError('invalid-argument', 'Invalid reportId.');
    }

    const secretSnap = await db
      .collection('reports')
      .doc(input.data.reportId)
      .collection('private_secrets')
      .doc('vault')
      .get();

    if (!secretSnap.exists) {
      return {
        questions: [
          {
            id: `q_default_${input.data.reportId}`,
            question: 'Describe a unique identifying detail or content not visible publicly.',
          },
        ],
      };
    }

    const data = secretSnap.data() as {
      verificationPrompts?: Array<{ id: string; question: string }>;
    };

    return {
      questions: (data.verificationPrompts ?? []).map((p) => ({
        id: p.id,
        question: p.question,
      })),
    };
  },
);

export const submitVerificationAnswer = onCall(
  { enforceAppCheck: true },
  async (request) => {
    const uid = requireAuth(request);
    await enforceRateLimit(db, uid, 'verify_submit', 10, 60_000);

    const schema = z.object({
      matchId: z.string().min(1),
      answers: z
        .array(
          z.object({
            questionId: z.string().min(1),
            question: z.string().min(1).max(200),
            answer: z.string().trim().min(1).max(300),
          }),
        )
        .min(1),
      additionalProofNote: z.string().trim().max(600),
    });

    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid verification submission.');
    }

    const matchSnap = await db.collection('matches').doc(parsed.data.matchId).get();
    if (!matchSnap.exists) {
      throw new HttpsError('not-found', 'Match record not found.');
    }
    const match = matchSnap.data() as {
      lostReportId: string;
      foundReportId: string;
      lostOwnerUid: string;
      foundOwnerUid: string;
    };

    if (match.lostOwnerUid !== uid) {
      throw new HttpsError('permission-denied', 'Only the lost-item owner can claim this match.');
    }

    const now = new Date().toISOString();
    const verRef = db.collection('verifications').doc();
    const verificationPayload = {
      matchId: parsed.data.matchId,
      lostReportId: match.lostReportId,
      foundReportId: match.foundReportId,
      claimantUid: uid,
      finderUid: match.foundOwnerUid,
      answers: parsed.data.answers.map((a) => ({
        questionId: a.questionId,
        question: sanitizeServerText(a.question),
        answer: sanitizeServerText(a.answer),
      })),
      additionalProofNote: sanitizeServerText(parsed.data.additionalProofNote),
      privateAlignmentScore: 0.5,
      status: 'pending_review',
      safetyFlags: [],
      createdAt: now,
      updatedAt: now,
    };

    await verRef.set(verificationPayload);
    await db.collection('auditLogs').add({
      actorUid: uid,
      action: 'submit_verification',
      targetType: 'verification',
      targetId: verRef.id,
      metadata: { matchId: parsed.data.matchId },
      createdAt: now,
    });

    return { id: verRef.id, ...verificationPayload };
  },
);

export const reviewVerification = onCall(
  { enforceAppCheck: true },
  async (request) => {
    const uid = requireAuth(request);
    const schema = z.object({
      verificationId: z.string().min(1),
      decision: z.enum(['approved', 'needs_more_info', 'rejected']),
      reviewerNote: z.string().trim().max(400),
    });
    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid review payload.');
    }

    const verRef = db.collection('verifications').doc(parsed.data.verificationId);
    const snap = await verRef.get();
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Verification not found.');
    }
    const ver = snap.data() as { finderUid: string };
    const isAdmin =
      request.auth?.token?.['admin'] === true ||
      request.auth?.token?.['role'] === 'admin' ||
      request.auth?.token?.['role'] === 'moderator';

    if (ver.finderUid !== uid && !isAdmin) {
      throw new HttpsError('permission-denied', 'Not authorized to review this verification.');
    }

    const now = new Date().toISOString();
    await verRef.update({
      status: parsed.data.decision,
      reviewerUid: uid,
      reviewerNote: sanitizeServerText(parsed.data.reviewerNote),
      updatedAt: now,
    });

    const updated = await verRef.get();
    return { id: updated.id, ...(updated.data() as Record<string, unknown>) };
  },
);

export const scheduleHandover = onCall(
  { enforceAppCheck: true },
  async (request) => {
    const uid = requireAuth(request);
    const schema = z.object({
      caseId: z.string().min(1),
      plan: z.object({
        venueName: z.string().trim().min(3).max(120),
        publicAreaDescription: z.string().trim().min(5).max(240),
        scheduledAt: z.string().min(8),
        safetyChecklistConfirmed: z.literal(true),
      }),
    });
    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid handover plan.');
    }

    const caseRef = db.collection('recoveryCases').doc(parsed.data.caseId);
    const snap = await caseRef.get();
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Recovery case not found.');
    }
    const recCase = snap.data() as { participantUids: string[]; status: string };
    if (!recCase.participantUids.includes(uid)) {
      throw new HttpsError('permission-denied', 'Only case participants can schedule handover.');
    }

    const now = new Date().toISOString();
    await caseRef.update({
      handoverPlan: {
        venueName: sanitizeServerText(parsed.data.plan.venueName),
        publicAreaDescription: sanitizeServerText(parsed.data.plan.publicAreaDescription),
        scheduledAt: parsed.data.plan.scheduledAt,
        safetyChecklistConfirmed: true,
      },
      status: 'handover_scheduled',
      updatedAt: now,
    });

    const updated = await caseRef.get();
    return { id: updated.id, ...(updated.data() as Record<string, unknown>) };
  },
);

export const markCaseRecovered = onCall(
  { enforceAppCheck: true },
  async (request) => {
    const uid = requireAuth(request);
    const parsed = z.object({ caseId: z.string().min(1) }).safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid caseId.');
    }

    const caseRef = db.collection('recoveryCases').doc(parsed.data.caseId);
    const snap = await caseRef.get();
    if (!snap.exists) {
      throw new HttpsError('not-found', 'Recovery case not found.');
    }
    const recCase = snap.data() as {
      participantUids: string[];
      lostReportId: string;
      foundReportId: string;
    };
    if (!recCase.participantUids.includes(uid)) {
      throw new HttpsError('permission-denied', 'Only case participants can complete recovery.');
    }

    const now = new Date().toISOString();
    await caseRef.update({ status: 'recovered', updatedAt: now });
    await db.collection('reports').doc(recCase.lostReportId).update({ status: 'recovered', updatedAt: now });
    await db.collection('reports').doc(recCase.foundReportId).update({ status: 'recovered', updatedAt: now });

    const updated = await caseRef.get();
    return { id: updated.id, ...(updated.data() as Record<string, unknown>) };
  },
);

export const adminModerationAction = onCall(
  { enforceAppCheck: true },
  async (request) => {
    const adminUid = requireAdminOrModerator(request);
    const schema = z.object({
      reportId: z.string().min(1),
      nextStatus: z.enum(['active', 'deactivated', 'flagged']),
      reason: z.string().trim().max(300),
    });
    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid moderation payload.');
    }

    const now = new Date().toISOString();
    await db.collection('reports').doc(parsed.data.reportId).update({
      status: parsed.data.nextStatus,
      safetyReason: sanitizeServerText(parsed.data.reason),
      updatedAt: now,
    });

    await db.collection('auditLogs').add({
      actorUid: adminUid,
      action: 'admin_moderation',
      targetType: 'report',
      targetId: parsed.data.reportId,
      metadata: { nextStatus: parsed.data.nextStatus },
      createdAt: now,
    });

    return { ok: true };
  },
);
