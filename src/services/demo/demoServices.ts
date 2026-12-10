import type {
  AppServices,
  IAuthService,
  IAuditRepository,
  IMatchRepository,
  INotificationService,
  IReportRepository,
  IRecoveryRepository,
  IStorageService,
  IVerificationRepository,
} from '@/services/interfaces';
import type { AuthSession, UserProfile } from '@/types/user';
import type {
  CreateReportInput,
  ItemReport,
  PaginatedReports,
  PrivateReportSecrets,
  ReportFilter,
  ReportStatus,
} from '@/types/report';
import type {
  HandoverPlan,
  OtpDeliveryChannel,
  OwnershipVerification,
  RecoveryCase,
  RecoveryMessage,
  VerificationAnswerSubmission,
  VerificationQuestionItem,
} from '@/types/verification';
import type { AppNotification } from '@/types/notification';
import {
  createReportSchema,
  handoverOtpVerifySchema,
  handoverPlanSchema,
  loginSchema,
  recoveryMessageSchema,
  registerSchema,
  verificationSubmissionSchema,
} from '@/schemas';
import { DeterministicAIService } from '@/services/ai/deterministicAIService';
import { evaluateVerificationAlignment, runStagedMatchingPipeline } from '@/services/matching/matchingEngine';
import {
  HANDOVER_OTP_EXPIRY_MS,
  HANDOVER_OTP_MAX_ATTEMPTS,
  HANDOVER_OTP_RESEND_COOLDOWN_MS,
  MAX_REPORTS_PER_PAGE,
  VERIFICATION_PASS_THRESHOLD,
} from '@/config/constants';
import { AppError } from '@/utils/errors';
import { fuzzLocationForPublic, maskDisplayName, redactSensitivePII } from '@/utils/privacy';
import { assertReportStatusTransition } from '@/utils/reportStatus';
import { normalizeForComparison, sanitizeStringArray, sanitizeText } from '@/utils/sanitization';
import { encodeValidatedReportImage } from '@/services/storage/localImageStorage';
import {
  DEMO_PASSWORD,
  SEED_PRIVATE_SECRETS,
  SEED_REPORTS,
  SEED_USERS,
  type DemoStoreState,
} from './seedData';

const STORAGE_KEY = 'findora_demo_state_v1';

function buildInitialState(): DemoStoreState {
  const reports = SEED_REPORTS.map((r) => ({ ...r }));
  const initialMatches = reports[0]
    ? runStagedMatchingPipeline(reports[0], reports, { executionMode: 'demo_simulation' })
    : [];

  return {
    users: SEED_USERS.map((u) => ({ ...u, profile: { ...u.profile } })),
    reports,
    secrets: SEED_PRIVATE_SECRETS.map((s) => ({
      ...s,
      verificationPrompts: s.verificationPrompts.map((p) => ({ ...p })),
    })),
    matches: initialMatches,
    verifications: [],
    recoveryCases: [],
    handoverOtps: [],
    messages: [],
    notifications: [
      {
        id: 'notif_seed_1',
        recipientUid: 'user_maya',
        type: 'match_found',
        title: 'Potential match found for your headphones',
        message:
          'A found report near Campus Science Library Wing scored high on category, brand, and color.',
        linkTo: '/reports/rep_lost_headphones',
        read: false,
        createdAt: '2026-12-08T16:15:00.000Z',
      },
    ],
    auditLogs: [],
    currentUid: null,
  };
}

class DemoStore {
  private state: DemoStoreState;
  private readonly authListeners = new Set<(session: AuthSession | null) => void>();

  constructor(persist = true) {
    this.persistEnabled = persist;
    this.state = this.loadState();
  }

  private readonly persistEnabled: boolean;

  private loadState(): DemoStoreState {
    if (!this.persistEnabled || typeof window === 'undefined') {
      return buildInitialState();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildInitialState();
      const parsed = JSON.parse(raw) as Partial<DemoStoreState>;
      if (!Array.isArray(parsed.reports) || !Array.isArray(parsed.users)) {
        return buildInitialState();
      }
      return {
        ...buildInitialState(),
        ...parsed,
        handoverOtps: Array.isArray(parsed.handoverOtps) ? parsed.handoverOtps : [],
      };
    } catch {
      return buildInitialState();
    }
  }

  private saveState(): void {
    if (!this.persistEnabled || typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota issues in demo mode
    }
  }

  getState(): DemoStoreState {
    return this.state;
  }

  commit(): void {
    this.saveState();
  }

  reset(): void {
    this.state = buildInitialState();
    this.saveState();
    this.emitAuth();
  }

  subscribeAuth(cb: (session: AuthSession | null) => void): () => void {
    this.authListeners.add(cb);
    return () => {
      this.authListeners.delete(cb);
    };
  }

  emitAuth(): void {
    const session = this.getCurrentSession();
    for (const listener of this.authListeners) {
      listener(session);
    }
  }

  getCurrentSession(): AuthSession | null {
    if (!this.state.currentUid) return null;
    const user = this.state.users.find((u) => u.profile.uid === this.state.currentUid);
    if (!user) return null;
    return {
      uid: user.profile.uid,
      email: user.email,
      displayName: user.profile.displayName,
      emailVerified: user.profile.emailVerified,
      role: user.profile.role,
      ...(user.profile.avatarUrl ? { avatarUrl: user.profile.avatarUrl } : {}),
    };
  }

  requireUser(actorUid: string): UserProfile {
    const record = this.state.users.find((u) => u.profile.uid === actorUid);
    if (!record) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required for this action.');
    }
    return record.profile;
  }
}

export function createDemoServices(options: { persist?: boolean; nowProvider?: () => number } = {}): AppServices & {
  resetDemoState: () => void;
} {
  const store = new DemoStore(options.persist ?? true);
  const nowMsFn = options.nowProvider ?? (() => Date.now());
  const ai = new DeterministicAIService();
  const otpSendRateBuckets = new Map<string, number[]>();

  async function sha256Hex(value: string): Promise<string> {
    const bytes = new TextEncoder().encode(value);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function generateCryptoSixDigitOtp(): string {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    const val = (arr[0] ?? 0) % 900_000;
    return String(100_000 + val);
  }

  function generateSaltHex(): string {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function constantTimeEquals(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  function maskEmail(email: string): string {
    const parts = email.split('@');
    const local = parts[0] ?? '';
    const domain = parts[1] ?? '';
    if (!local || !domain) return '***';
    return `${local.slice(0, 1)}***@${domain}`;
  }

  const audit: IAuditRepository = {
    async record(entry) {
      store.getState().auditLogs.unshift({
        ...entry,
        id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      });
      store.commit();
    },
    async listRecent(actorUid) {
      const user = store.requireUser(actorUid);
      if (user.role !== 'admin' && user.role !== 'moderator') {
        throw new AppError('FORBIDDEN', 'Only coordinators/admins can view global audit logs.');
      }
      return store.getState().auditLogs.slice(0, 50);
    },
  };

  const notifications: INotificationService = {
    async listForUser(uid) {
      store.requireUser(uid);
      return store
        .getState()
        .notifications.filter((n) => n.recipientUid === uid)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async markAsRead(uid, notificationId) {
      store.requireUser(uid);
      const item = store.getState().notifications.find((n) => n.id === notificationId);
      if (!item || item.recipientUid !== uid) {
        throw new AppError('FORBIDDEN', 'Cannot modify another user notification.');
      }
      item.read = true;
      store.commit();
    },
    async markAllAsRead(uid) {
      store.requireUser(uid);
      for (const item of store.getState().notifications) {
        if (item.recipientUid === uid) item.read = true;
      }
      store.commit();
    },
    async createNotification(input) {
      const created: AppNotification = {
        ...input,
        id: `notif_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        read: false,
        createdAt: new Date().toISOString(),
      };
      store.getState().notifications.unshift(created);
      store.commit();
      return created;
    },
  };

  const auth: IAuthService = {
    async getSession() {
      return store.getCurrentSession();
    },
    onAuthStateChanged(callback) {
      callback(store.getCurrentSession());
      return store.subscribeAuth(callback);
    },
    async loginWithEmail(email, password) {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid credentials.');
      }
      const user = store
        .getState()
        .users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
      if (!user || user.passwordHash !== parsed.data.password) {
        throw new AppError('UNAUTHORIZED', 'Invalid email or password.');
      }
      store.getState().currentUid = user.profile.uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async registerWithEmail(displayName, email, password) {
      const parsed = registerSchema.safeParse({ displayName, email, password });
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid registration data.');
      }
      const exists = store
        .getState()
        .users.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
      if (exists) {
        throw new AppError('CONFLICT', 'An account with this email already exists.');
      }
      const now = new Date().toISOString();
      const uid = `user_${Date.now().toString(36)}`;
      // Security: New registrations are ALWAYS assigned role 'user' (never self-assigned admin).
      const profile: UserProfile = {
        uid,
        displayName: sanitizeText(parsed.data.displayName),
        emailVerified: false,
        role: 'user',
        createdAt: now,
        updatedAt: now,
      };
      store.getState().users.push({
        email: parsed.data.email.toLowerCase(),
        passwordHash: parsed.data.password,
        profile,
      });
      store.getState().currentUid = uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async loginWithGoogle() {
      // Demo OAuth signs in as Maya Lin (verified standard user)
      const maya = store.getState().users.find((u) => u.profile.uid === 'user_maya') ?? store.getState().users[0];
      if (!maya) {
        throw new AppError('SERVICE_UNAVAILABLE', 'No demo account available.');
      }
      store.getState().currentUid = maya.profile.uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async logout() {
      store.getState().currentUid = null;
      store.commit();
      store.emitAuth();
    },
    async sendVerificationEmail() {
      const session = store.getCurrentSession();
      if (!session) throw new AppError('UNAUTHORIZED', 'Please sign in first.');
      const user = store.getState().users.find((u) => u.profile.uid === session.uid);
      if (user) {
        user.profile.emailVerified = true;
        user.profile.updatedAt = new Date().toISOString();
        store.commit();
        store.emitAuth();
      }
    },
    async sendPasswordReset(email) {
      if (!email.includes('@')) {
        throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
      }
      // Safe generic response (never leaks whether email exists)
    },
    async getProfile(uid) {
      const user = store.getState().users.find((u) => u.profile.uid === uid);
      return user ? { ...user.profile } : null;
    },
  };

  const storage: IStorageService = {
    async uploadReportImage(actorUid, file) {
      store.requireUser(actorUid);
      return encodeValidatedReportImage(actorUid, file);
    },
  };

  const matches: IMatchRepository = {
    async getMatchesForReport(reportId, actorUid) {
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) return [];
      const existing = store
        .getState()
        .matches.filter((m) => m.lostReportId === reportId || m.foundReportId === reportId);

      // Only participants or admin/moderator can view match candidates with full case linkage,
      // or authenticated owner exploring matches for their own report.
      const actor = store.getState().users.find((u) => u.profile.uid === actorUid)?.profile;
      const isAuthorized =
        actor?.role === 'admin' ||
        actor?.role === 'moderator' ||
        report.ownerUid === actorUid;

      if (!isAuthorized) {
        return [];
      }

      if (existing.length > 0) {
        return existing.sort((a, b) => b.heuristicScore - a.heuristicScore);
      }

      const generated = runStagedMatchingPipeline(report, store.getState().reports, {
        executionMode: 'demo_simulation',
      });
      if (generated.length > 0) {
        store.getState().matches.push(...generated);
        store.commit();
      }
      return generated;
    },
    async saveMatches(newMatches) {
      const state = store.getState();
      for (const candidate of newMatches) {
        const idx = state.matches.findIndex((m) => m.id === candidate.id);
        if (idx >= 0) {
          state.matches[idx] = candidate;
        } else {
          state.matches.push(candidate);
        }
      }
      store.commit();
    },
    async updateMatchStatus(matchId, actorUid, status) {
      const actor = store.requireUser(actorUid);
      const match = store.getState().matches.find((m) => m.id === matchId);
      if (!match) {
        throw new AppError('NOT_FOUND', 'Match candidate not found.');
      }
      const isParticipant = match.lostOwnerUid === actorUid || match.foundOwnerUid === actorUid;
      if (!isParticipant && actor.role !== 'admin') {
        throw new AppError('FORBIDDEN', 'Only match participants can update match status.');
      }
      match.status = status;
      match.updatedAt = new Date().toISOString();
      store.commit();
      return match;
    },
  };

  const reports: IReportRepository = {
    async listReports(filter: ReportFilter): Promise<PaginatedReports> {
      const page = Math.max(1, filter.page ?? 1);
      const pageSize = Math.min(24, Math.max(1, filter.pageSize ?? MAX_REPORTS_PER_PAGE));

      let list = store.getState().reports.filter((r) => r.status !== 'deactivated');

      if (filter.ownerUid) {
        list = store.getState().reports.filter((r) => r.ownerUid === filter.ownerUid);
      }
      if (filter.kind && filter.kind !== 'all') {
        list = list.filter((r) => r.kind === filter.kind);
      }
      if (filter.category && filter.category !== 'all') {
        list = list.filter((r) => r.category === filter.category);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((r) => r.status === filter.status);
      }
      if (filter.searchQuery && filter.searchQuery.trim().length > 0) {
        const q = normalizeForComparison(filter.searchQuery);
        const terms = q.split(' ').filter(Boolean);
        list = list.filter((r) => {
          const hay = normalizeForComparison(
            [
              r.title,
              r.description,
              r.brand ?? '',
              r.primaryColor,
              r.secondaryColor ?? '',
              r.location.areaLabel,
              ...r.distinctiveFeatures,
              ...(r.aiAnalysis?.semanticKeywords ?? []),
            ].join(' '),
          );
          return terms.every((term) => hay.includes(term));
        });
      }

      list = [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const total = list.length;
      const start = (page - 1) * pageSize;
      const items = list.slice(start, start + pageSize);

      return {
        items,
        total,
        page,
        pageSize,
        hasMore: start + pageSize < total,
      };
    },

    async getReportById(id) {
      return store.getState().reports.find((r) => r.id === id) ?? null;
    },

    async createReport(actorUid, actorName, input: CreateReportInput): Promise<ItemReport> {
      store.requireUser(actorUid);
      const parsed = createReportSchema.safeParse(input);
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid report fields.',
        );
      }

      const data = parsed.data;
      const now = new Date().toISOString();
      const id = `rep_${data.kind}_${Date.now().toString(36)}`;

      const aiAnalysis =
        input.aiAnalysis ??
        (await ai.analyzeReport({
          title: data.title,
          description: data.description,
          categoryHint: data.category,
          colorHint: data.primaryColor,
          ...(data.brand ? { brandHint: data.brand } : {}),
          ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
        }));

      const cleanDescription = redactSensitivePII(sanitizeText(data.description));
      const fuzzedLocation = fuzzLocationForPublic(
        data.location.approxLat,
        data.location.approxLng,
        data.location.areaLabel,
        data.location.venueType,
        {
          accuracyMeters: data.location.accuracyMeters,
          confirmedByUser: data.location.confirmedByUser,
          locationSource: data.location.locationSource,
        },
      );

      const newReport: ItemReport = {
        id,
        ownerUid: actorUid,
        ownerDisplayName: maskDisplayName(actorName),
        kind: data.kind,
        status: 'active',
        title: redactSensitivePII(sanitizeText(data.title)),
        category: data.category,
        description: cleanDescription,
        ...(data.brand ? { brand: sanitizeText(data.brand) } : {}),
        primaryColor: sanitizeText(data.primaryColor),
        ...(data.secondaryColor ? { secondaryColor: sanitizeText(data.secondaryColor) } : {}),
        distinctiveFeatures: sanitizeStringArray(data.distinctiveFeatures),
        eventDate: data.eventDate,
        location: fuzzedLocation,
        ...(data.imageUrl ? { imageUrl: data.imageUrl } : {}),
        ...(data.imageAlt ? { imageAlt: sanitizeText(data.imageAlt) } : {}),
        contactPreference: data.contactPreference,
        ...(data.handoverPreference
          ? { handoverPreference: redactSensitivePII(sanitizeText(data.handoverPreference)) }
          : {}),
        aiAnalysis,
        createdAt: now,
        updatedAt: now,
      };

      store.getState().reports.unshift(newReport);

      // Store private verification answers separately (never attached to public report)
      const prompts = data.privateVerification?.questions ?? [];
      if (prompts.length > 0 || data.privateVerification?.privateSerialOrMark) {
        const secretRecord: PrivateReportSecrets = {
          reportId: id,
          ownerUid: actorUid,
          ...(data.privateVerification?.privateSerialOrMark
            ? { privateSerialOrMark: sanitizeText(data.privateVerification.privateSerialOrMark) }
            : {}),
          verificationPrompts: prompts.map((p, idx) => ({
            id: `q_${id}_${idx + 1}`,
            question: sanitizeText(p.question),
            expectedHintNormalized: normalizeForComparison(p.expectedAnswer),
          })),
          updatedAt: now,
        };
        store.getState().secrets.push(secretRecord);
      }

      // Run staged matching pipeline automatically against opposite reports
      const candidateMatches = runStagedMatchingPipeline(newReport, store.getState().reports, {
        executionMode: 'demo_simulation',
      });

      if (candidateMatches.length > 0) {
        newReport.status = 'matched';
        for (const match of candidateMatches) {
          store.getState().matches.push(match);
          const counterpartUid =
            newReport.kind === 'found' ? match.lostOwnerUid : match.foundOwnerUid;
          const counterpartReportId =
            newReport.kind === 'found' ? match.lostReportId : match.foundReportId;

          const counterpart = store.getState().reports.find((r) => r.id === counterpartReportId);
          if (counterpart && counterpart.status === 'active') {
            counterpart.status = 'matched';
            counterpart.updatedAt = now;
          }

          await notifications.createNotification({
            recipientUid: counterpartUid,
            type: 'match_found',
            title: `Potential match (${match.heuristicScore}/100 heuristic) detected`,
            message: `A newly submitted ${newReport.kind} report ("${newReport.title}") may match your item.`,
            linkTo: `/reports/${counterpartReportId}`,
          });
        }
      }

      await audit.record({
        actorUid,
        action: 'create_report',
        targetType: 'report',
        targetId: id,
        metadata: { kind: newReport.kind, matchesGenerated: candidateMatches.length },
      });

      store.commit();
      return newReport;
    },

    async updateReportStatus(actorUid, reportId, nextStatus: ReportStatus) {
      const actor = store.requireUser(actorUid);
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) {
        throw new AppError('NOT_FOUND', 'Report not found.');
      }
      if (report.ownerUid !== actorUid && actor.role !== 'admin') {
        throw new AppError('FORBIDDEN', 'You can only modify your own reports.');
      }
      assertReportStatusTransition(report.status, nextStatus);
      report.status = nextStatus;
      report.updatedAt = new Date().toISOString();
      store.commit();
      return report;
    },

    async deactivateReport(actorUid, reportId) {
      return reports.updateReportStatus(actorUid, reportId, 'deactivated');
    },

    async getPrivateQuestions(reportId): Promise<VerificationQuestionItem[]> {
      const secret = store.getState().secrets.find((s) => s.reportId === reportId);
      if (!secret || secret.verificationPrompts.length === 0) {
        return [
          {
            id: `q_default_${reportId}`,
            question:
              'Describe a hidden or unique identifying detail (sticker, scratch, contents, or serial suffix) not visible publicly.',
          },
        ];
      }
      // Security: return ONLY question text & id; NEVER return expectedHintNormalized!
      return secret.verificationPrompts.map((p) => ({
        id: p.id,
        question: p.question,
      }));
    },

    async getPrivateSecretsForVerification() {
      // Never exposed directly to frontend callers
      throw new AppError('FORBIDDEN', 'Private verification secrets cannot be read directly.');
    },

    async flagReportForSafety(actorUid, reportId, reason) {
      store.requireUser(actorUid);
      const report = store.getState().reports.find((r) => r.id === reportId);
      if (!report) throw new AppError('NOT_FOUND', 'Report not found.');
      report.safetyFlagged = true;
      report.safetyReason = sanitizeText(reason);
      report.status = 'flagged';
      report.updatedAt = new Date().toISOString();
      await audit.record({
        actorUid,
        action: 'flag_report',
        targetType: 'safety',
        targetId: reportId,
        metadata: { reason: report.safetyReason },
      });
      store.commit();
      return report;
    },
  };

  const verifications: IVerificationRepository = {
    async submitVerification(
      claimantUid: string,
      matchId: string,
      answers: VerificationAnswerSubmission[],
      additionalProofNote: string,
    ): Promise<OwnershipVerification> {
      store.requireUser(claimantUid);
      const parsed = verificationSubmissionSchema.safeParse({
        matchId,
        answers,
        additionalProofNote,
      });
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid verification answers.',
        );
      }

      const match = store.getState().matches.find((m) => m.id === matchId);
      if (!match) throw new AppError('NOT_FOUND', 'Match not found.');
      if (match.lostOwnerUid !== claimantUid) {
        throw new AppError('FORBIDDEN', 'Only the lost-item owner can submit ownership verification.');
      }

      const secret = store.getState().secrets.find((s) => s.reportId === match.foundReportId);
      const expectedAnswers = secret?.verificationPrompts.map((p) => p.expectedHintNormalized) ?? [];
      const submittedTexts = parsed.data.answers.map((a) => a.answer);
      const alignmentScore =
        expectedAnswers.length > 0
          ? evaluateVerificationAlignment(expectedAnswers, submittedTexts)
          : 0.5;

      const safetyFlags: string[] = [];
      if (alignmentScore < VERIFICATION_PASS_THRESHOLD && expectedAnswers.length > 0) {
        safetyFlags.push('Low alignment with finder private clues — manual review advised.');
      }

      const now = new Date().toISOString();
      const verificationId = `ver_${Date.now().toString(36)}`;
      const verification: OwnershipVerification = {
        id: verificationId,
        matchId,
        lostReportId: match.lostReportId,
        foundReportId: match.foundReportId,
        claimantUid,
        finderUid: match.foundOwnerUid,
        answers: parsed.data.answers.map((a) => ({
          questionId: a.questionId,
          question: sanitizeText(a.question),
          answer: sanitizeText(a.answer),
        })),
        additionalProofNote: redactSensitivePII(sanitizeText(parsed.data.additionalProofNote)),
        privateAlignmentScore: alignmentScore,
        status: 'pending_review',
        safetyFlags,
        createdAt: now,
        updatedAt: now,
      };

      store.getState().verifications.push(verification);
      match.status = 'verification_requested';
      match.updatedAt = now;

      const lostReport = store.getState().reports.find((r) => r.id === match.lostReportId);
      const foundReport = store.getState().reports.find((r) => r.id === match.foundReportId);
      if (lostReport) lostReport.status = 'verification_pending';
      if (foundReport) foundReport.status = 'verification_pending';

      const caseId = `case_${Date.now().toString(36)}`;
      const recoveryCase: RecoveryCase = {
        id: caseId,
        matchId,
        lostReportId: match.lostReportId,
        foundReportId: match.foundReportId,
        claimantUid,
        finderUid: match.foundOwnerUid,
        participantUids: [claimantUid, match.foundOwnerUid],
        verificationId,
        status: 'verification_pending',
        timeline: [
          {
            id: `tl_${Date.now().toString(36)}`,
            actorUid: claimantUid,
            actorRole: 'Owner Claimant',
            action: 'Verification Submitted',
            detail: 'Private ownership verification responses submitted for review.',
            timestamp: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      store.getState().recoveryCases.push(recoveryCase);

      await notifications.createNotification({
        recipientUid: match.foundOwnerUid,
        type: 'verification_submitted',
        title: 'Ownership verification received',
        message: 'A claimant answered your private verification questions. Review them safely.',
        linkTo: `/recovery/${caseId}`,
      });

      await audit.record({
        actorUid: claimantUid,
        action: 'submit_verification',
        targetType: 'verification',
        targetId: verificationId,
        metadata: { matchId, alignmentScore },
      });

      store.commit();
      return verification;
    },

    async getVerificationForMatch(matchId, actorUid) {
      const actor = store.requireUser(actorUid);
      const v = store.getState().verifications.find((item) => item.matchId === matchId);
      if (!v) return null;
      if (
        v.claimantUid !== actorUid &&
        v.finderUid !== actorUid &&
        actor.role !== 'admin' &&
        actor.role !== 'moderator'
      ) {
        throw new AppError('FORBIDDEN', 'You cannot view another user verification record.');
      }
      return v;
    },

    async reviewVerification(reviewerUid, verificationId, decision, reviewerNote) {
      const reviewer = store.requireUser(reviewerUid);
      const verification = store.getState().verifications.find((v) => v.id === verificationId);
      if (!verification) throw new AppError('NOT_FOUND', 'Verification record not found.');

      const isAuthorizedReviewer =
        verification.finderUid === reviewerUid ||
        reviewer.role === 'admin' ||
        reviewer.role === 'moderator';

      if (!isAuthorizedReviewer) {
        throw new AppError('FORBIDDEN', 'Only the finder or an authorized coordinator can review verification.');
      }

      const now = new Date().toISOString();
      verification.status = decision;
      verification.reviewerUid = reviewerUid;
      verification.reviewerNote = sanitizeText(reviewerNote);
      verification.updatedAt = now;

      const match = store.getState().matches.find((m) => m.id === verification.matchId);
      if (match) {
        match.status = decision === 'approved' ? 'verified' : decision === 'rejected' ? 'rejected' : 'verification_requested';
        match.updatedAt = now;
      }

      const recCase = store.getState().recoveryCases.find((c) => c.verificationId === verificationId);
      if (recCase) {
        recCase.status = decision === 'approved' ? 'verification_approved' : decision === 'rejected' ? 'closed_disputed' : 'verification_pending';
        recCase.updatedAt = now;
        recCase.timeline.push({
          id: `tl_${Date.now().toString(36)}`,
          actorUid: reviewerUid,
          actorRole: reviewer.role === 'admin' ? 'Coordinator' : 'Finder',
          action: decision === 'approved' ? 'Verification Approved' : 'Verification Reviewed',
          detail: verification.reviewerNote || `Decision: ${decision}`,
          timestamp: now,
        });
      }

      await notifications.createNotification({
        recipientUid: verification.claimantUid,
        type: 'verification_reviewed',
        title: `Verification ${decision === 'approved' ? 'Approved' : 'Updated'}`,
        message:
          decision === 'approved'
            ? 'Your ownership claim was verified. You can now plan a safe public handover.'
            : `Reviewer status: ${decision}.`,
        linkTo: recCase ? `/recovery/${recCase.id}` : '/dashboard',
      });

      store.commit();
      return verification;
    },

    async listPendingSafetyAndVerifications(actorUid) {
      const actor = store.requireUser(actorUid);
      if (actor.role !== 'admin' && actor.role !== 'moderator') {
        throw new AppError('FORBIDDEN', 'Coordinator or admin privileges are required.');
      }
      return store
        .getState()
        .verifications.filter((v) => v.status === 'pending_review' || v.safetyFlags.length > 0);
    },
  };

  const recovery: IRecoveryRepository = {
    async getCaseById(caseId, actorUid) {
      const actor = store.requireUser(actorUid);
      const foundCase = store.getState().recoveryCases.find((c) => c.id === caseId);
      if (!foundCase) return null;
      if (
        !foundCase.participantUids.includes(actorUid) &&
        actor.role !== 'admin' &&
        actor.role !== 'moderator'
      ) {
        throw new AppError('FORBIDDEN', 'Unauthorized access to recovery case.');
      }
      return foundCase;
    },

    async getCaseByMatchId(matchId, actorUid) {
      const actor = store.requireUser(actorUid);
      const foundCase = store.getState().recoveryCases.find((c) => c.matchId === matchId);
      if (!foundCase) return null;
      if (
        !foundCase.participantUids.includes(actorUid) &&
        actor.role !== 'admin' &&
        actor.role !== 'moderator'
      ) {
        throw new AppError('FORBIDDEN', 'Unauthorized access to recovery case.');
      }
      return foundCase;
    },

    async listCasesForUser(uid) {
      store.requireUser(uid);
      return store
        .getState()
        .recoveryCases.filter((c) => c.participantUids.includes(uid))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async listMessages(caseId, actorUid) {
      await recovery.getCaseById(caseId, actorUid);
      return store.getState().messages.filter((m) => m.caseId === caseId);
    },

    async sendMessage(caseId, senderUid, senderLabel, body) {
      const recCase = await recovery.getCaseById(caseId, senderUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');

      const parsed = recoveryMessageSchema.safeParse({ body });
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid message.');
      }

      const cleanBody = redactSensitivePII(sanitizeText(parsed.data.body));
      const lower = cleanBody.toLowerCase();
      const safetyWarning =
        lower.includes('venmo') || lower.includes('wire') || lower.includes('cashapp') || lower.includes('fee')
          ? 'Safety reminder: Never pay money or share financial details before verifying and inspecting an item in person at a staffed public desk.'
          : undefined;

      const msg: RecoveryMessage = {
        id: `msg_${Date.now().toString(36)}`,
        caseId,
        senderUid,
        senderLabel: maskDisplayName(senderLabel),
        body: cleanBody,
        createdAt: new Date().toISOString(),
        ...(safetyWarning ? { safetyWarning } : {}),
      };
      store.getState().messages.push(msg);

      const recipientUid =
        recCase.claimantUid === senderUid ? recCase.finderUid : recCase.claimantUid;
      await notifications.createNotification({
        recipientUid,
        type: 'recovery_message',
        title: 'New message in recovery workspace',
        message: `${msg.senderLabel} sent a message regarding your recovery case.`,
        linkTo: `/recovery/${caseId}`,
      });

      store.commit();
      return msg;
    },

    async scheduleHandover(caseId, actorUid, plan: HandoverPlan) {
      const recCase = await recovery.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');
      if (recCase.status !== 'verification_approved' && recCase.status !== 'handover_scheduled') {
        throw new AppError(
          'CONFLICT',
          'Ownership verification must be approved before scheduling handover.',
        );
      }
      const parsed = handoverPlanSchema.safeParse(plan);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid handover plan.');
      }

      const now = new Date().toISOString();
      recCase.handoverPlan = {
        venueName: sanitizeText(parsed.data.venueName),
        publicAreaDescription: redactSensitivePII(sanitizeText(parsed.data.publicAreaDescription)),
        scheduledAt: parsed.data.scheduledAt,
        safetyChecklistConfirmed: true,
      };
      recCase.status = 'handover_scheduled';
      recCase.updatedAt = now;
      recCase.timeline.push({
        id: `tl_${Date.now().toString(36)}`,
        actorUid,
        actorRole: actorUid === recCase.claimantUid ? 'Owner' : 'Finder',
        action: 'Handover Scheduled',
        detail: `Public meeting planned at ${recCase.handoverPlan.venueName}`,
        timestamp: now,
      });

      const recipientUid =
        recCase.claimantUid === actorUid ? recCase.finderUid : recCase.claimantUid;
      await notifications.createNotification({
        recipientUid,
        type: 'handover_scheduled',
        title: 'Safe handover scheduled',
        message: `Proposed handover at ${recCase.handoverPlan.venueName}.`,
        linkTo: `/recovery/${caseId}`,
      });

      store.commit();
      return recCase;
    },

    async initiateHandoverOtp(caseId, actorUid, preferredChannel: OtpDeliveryChannel = 'email') {
      const recCase = await recovery.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');

      if (recCase.finderUid !== actorUid) {
        throw new AppError(
          'FORBIDDEN',
          'Only the item finder can initiate handover OTP verification.',
        );
      }

      if (recCase.status === 'recovered') {
        throw new AppError('CONFLICT', 'This recovery case is already completed.');
      }

      if (recCase.status !== 'verification_approved' && recCase.status !== 'handover_scheduled') {
        throw new AppError(
          'CONFLICT',
          'Ownership verification must be approved before initiating handover OTP.',
        );
      }

      const currentMs = nowMsFn();
      const recentSends = (otpSendRateBuckets.get(actorUid) ?? []).filter(
        (ts) => currentMs - ts < 10 * 60 * 1000,
      );
      if (recentSends.length >= 8) {
        throw new AppError(
          'RATE_LIMITED',
          'Too many OTP requests in a short period. Please try again later.',
          undefined,
          true,
        );
      }

      const vault = store.getState().handoverOtps;
      const existingIdx = vault.findIndex((item) => item.caseId === caseId);
      const existing = existingIdx >= 0 ? vault[existingIdx] : undefined;

      if (existing) {
        if (existing.usedAt) {
          throw new AppError('CONFLICT', 'Handover OTP has already been completed.');
        }
        if (currentMs < existing.resendAvailableAtMs) {
          const waitSeconds = Math.max(
            1,
            Math.ceil((existing.resendAvailableAtMs - currentMs) / 1000),
          );
          throw new AppError(
            'RATE_LIMITED',
            `Please wait ${waitSeconds}s before requesting another handover OTP.`,
            undefined,
            true,
          );
        }
      }

      const ownerRecord = store
        .getState()
        .users.find((u) => u.profile.uid === recCase.claimantUid);
      if (!ownerRecord) {
        throw new AppError('NOT_FOUND', 'Item owner account not found.');
      }

      const otp = generateCryptoSixDigitOtp();
      const salt = generateSaltHex();
      const otpHashHex = await sha256Hex(`${salt}:${otp}`);
      const nowIso = new Date(currentMs).toISOString();
      const expiresAtMs = currentMs + HANDOVER_OTP_EXPIRY_MS;
      const resendAvailableAtMs = currentMs + HANDOVER_OTP_RESEND_COOLDOWN_MS;
      const maskedRecipient = maskEmail(ownerRecord.email);
      const channel: OtpDeliveryChannel =
        preferredChannel === 'sms' ? 'sms' : 'demo_owner_inbox';

      const vaultRecord = {
        caseId,
        finderUid: recCase.finderUid,
        claimantUid: recCase.claimantUid,
        channel,
        maskedRecipient,
        salt,
        otpHashHex,
        requestedAt: nowIso,
        expiresAtMs,
        resendAvailableAtMs,
        attemptsUsed: 0,
        maxAttempts: HANDOVER_OTP_MAX_ATTEMPTS,
        usedAt: null,
        status: 'otp_sent' as const,
      };

      if (existingIdx >= 0) {
        vault[existingIdx] = vaultRecord;
      } else {
        vault.push(vaultRecord);
      }

      otpSendRateBuckets.set(actorUid, [...recentSends, currentMs]);

      recCase.handoverOtp = {
        status: 'otp_sent',
        channel,
        maskedRecipient,
        requestedAt: nowIso,
        expiresAt: new Date(expiresAtMs).toISOString(),
        resendAvailableAt: new Date(resendAvailableAtMs).toISOString(),
        attemptsUsed: 0,
        maxAttempts: HANDOVER_OTP_MAX_ATTEMPTS,
      };
      recCase.updatedAt = nowIso;
      recCase.timeline.push({
        id: `tl_otp_${currentMs.toString(36)}`,
        actorUid,
        actorRole: 'Finder',
        action: 'Handover OTP Sent',
        detail: `Single-use 6-digit handover OTP sent to owner (${maskedRecipient}).`,
        timestamp: nowIso,
      });

      // Demo sandbox delivers code strictly to the owner's private notification feed (never Finder/Admin)
      await notifications.createNotification({
        recipientUid: recCase.claimantUid,
        type: 'handover_scheduled',
        title: 'Your FINDORA Safe Handover OTP',
        message: `[Demo Sandbox Delivery] Your 6-digit handover code is ${otp}. Expires in 5 minutes — share ONLY in person with the finder when receiving your item.`,
        linkTo: `/recovery/${caseId}`,
      });

      await audit.record({
        actorUid,
        action: 'initiate_handover_otp',
        targetType: 'recovery_case',
        targetId: caseId,
        metadata: { channel },
      });

      store.commit();
      return recCase;
    },

    async verifyHandoverOtp(caseId, actorUid, otp) {
      const recCase = await recovery.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');

      if (recCase.finderUid !== actorUid) {
        throw new AppError(
          'FORBIDDEN',
          'Only the item finder can verify the handover OTP.',
        );
      }

      if (recCase.status === 'recovered') {
        throw new AppError('CONFLICT', 'Handover is already completed.');
      }

      const parsed = handoverOtpVerifySchema.safeParse({ otp });
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Enter the exact 6-digit OTP code.',
        );
      }

      const otpRecord = store.getState().handoverOtps.find((item) => item.caseId === caseId);
      if (!otpRecord) {
        throw new AppError(
          'CONFLICT',
          'No active handover OTP exists. Initiate handover first.',
        );
      }

      if (otpRecord.usedAt || otpRecord.status === 'handover_completed') {
        throw new AppError('CONFLICT', 'This OTP has already been used.');
      }

      const currentMs = nowMsFn();
      const nowIso = new Date(currentMs).toISOString();

      if (currentMs > otpRecord.expiresAtMs) {
        otpRecord.status = 'request_expired';
        if (recCase.handoverOtp) recCase.handoverOtp.status = 'request_expired';
        recCase.updatedAt = nowIso;
        store.commit();
        throw new AppError(
          'TIMEOUT',
          'OTP has expired after 5 minutes. Request a new handover OTP.',
        );
      }

      if (otpRecord.attemptsUsed >= otpRecord.maxAttempts) {
        otpRecord.status = 'verification_failed';
        if (recCase.handoverOtp) recCase.handoverOtp.status = 'verification_failed';
        recCase.updatedAt = nowIso;
        store.commit();
        throw new AppError(
          'RATE_LIMITED',
          'Maximum 5 incorrect OTP attempts exceeded. Request a new OTP.',
        );
      }

      const candidateHash = await sha256Hex(`${otpRecord.salt}:${parsed.data.otp}`);
      const isValid = constantTimeEquals(candidateHash, otpRecord.otpHashHex);

      if (!isValid) {
        otpRecord.attemptsUsed += 1;
        const exceeded = otpRecord.attemptsUsed >= otpRecord.maxAttempts;
        const nextStatus = exceeded ? 'verification_failed' : 'verification_pending';
        otpRecord.status = nextStatus;
        if (recCase.handoverOtp) {
          recCase.handoverOtp.attemptsUsed = otpRecord.attemptsUsed;
          recCase.handoverOtp.status = nextStatus;
        }
        recCase.updatedAt = nowIso;
        store.commit();

        const remaining = Math.max(0, otpRecord.maxAttempts - otpRecord.attemptsUsed);
        throw new AppError(
          exceeded ? 'RATE_LIMITED' : 'VALIDATION_ERROR',
          exceeded
            ? 'Maximum 5 incorrect OTP attempts exceeded. Request a new OTP.'
            : `Invalid OTP code. ${remaining} attempt(s) remaining.`,
        );
      }

      otpRecord.usedAt = nowIso;
      otpRecord.status = 'handover_completed';
      recCase.status = 'recovered';
      recCase.handoverCompletedAt = nowIso;
      if (recCase.handoverOtp) {
        recCase.handoverOtp.status = 'handover_completed';
        recCase.handoverOtp.completedAt = nowIso;
      }
      recCase.updatedAt = nowIso;
      recCase.timeline.push({
        id: `tl_done_${currentMs.toString(36)}`,
        actorUid,
        actorRole: 'Finder',
        action: 'Handover Completed via OTP',
        detail: 'Single-use 6-digit handover OTP verified. Item marked recovered.',
        timestamp: nowIso,
      });

      const lostReport = store.getState().reports.find((r) => r.id === recCase.lostReportId);
      const foundReport = store.getState().reports.find((r) => r.id === recCase.foundReportId);
      if (lostReport) {
        lostReport.status = 'recovered';
        lostReport.updatedAt = nowIso;
      }
      if (foundReport) {
        foundReport.status = 'recovered';
        foundReport.updatedAt = nowIso;
      }

      await notifications.createNotification({
        recipientUid: recCase.claimantUid,
        type: 'item_recovered',
        title: 'Handover Completed via OTP!',
        message: 'Your item handover was verified and your recovery case is now closed.',
        linkTo: `/recovery/${caseId}`,
      });

      await audit.record({
        actorUid,
        action: 'verify_handover_otp',
        targetType: 'recovery_case',
        targetId: caseId,
        metadata: { completedAt: nowIso },
      });

      store.commit();
      return recCase;
    },

    async markRecovered(caseId, actorUid) {
      const recCase = await recovery.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');
      if (recCase.status !== 'verification_approved' && recCase.status !== 'handover_scheduled') {
        throw new AppError('CONFLICT', 'Case must be verified before marking recovered.');
      }

      const now = new Date().toISOString();
      recCase.status = 'recovered';
      recCase.updatedAt = now;
      recCase.timeline.push({
        id: `tl_${Date.now().toString(36)}`,
        actorUid,
        actorRole: actorUid === recCase.claimantUid ? 'Owner' : 'Finder',
        action: 'Item Recovered',
        detail: 'Both parties coordinated handover and closed the case as recovered.',
        timestamp: now,
      });

      const lostReport = store.getState().reports.find((r) => r.id === recCase.lostReportId);
      const foundReport = store.getState().reports.find((r) => r.id === recCase.foundReportId);
      if (lostReport) {
        lostReport.status = 'recovered';
        lostReport.updatedAt = now;
      }
      if (foundReport) {
        foundReport.status = 'recovered';
        foundReport.updatedAt = now;
      }

      const otherUid = recCase.claimantUid === actorUid ? recCase.finderUid : recCase.claimantUid;
      await notifications.createNotification({
        recipientUid: otherUid,
        type: 'item_recovered',
        title: 'Case marked recovered!',
        message: 'Thank you for helping return a lost item safely with FINDORA.',
        linkTo: `/recovery/${caseId}`,
      });

      await audit.record({
        actorUid,
        action: 'mark_recovered',
        targetType: 'recovery_case',
        targetId: caseId,
        metadata: { lostReportId: recCase.lostReportId, foundReportId: recCase.foundReportId },
      });

      store.commit();
      return recCase;
    },
  };

  return {
    mode: 'demo',
    auth,
    reports,
    matches,
    verifications,
    recovery,
    notifications,
    storage,
    ai,
    audit,
    resetDemoState: () => store.reset(),
  };
}

export { DEMO_PASSWORD };
