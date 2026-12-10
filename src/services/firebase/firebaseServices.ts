import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged as fbOnAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type {
  AnalyzeReportInput,
  AppServices,
  IAIService,
  IAuthService,
  IAuditRepository,
  IMatchRepository,
  INotificationService,
  IReportRepository,
  IRecoveryRepository,
  IStorageService,
  IVerificationRepository,
} from '@/services/interfaces';
import type { AuthSession, UserProfile, UserRole } from '@/types/user';
import type {
  AIItemAnalysis,
  CreateReportInput,
  ItemReport,
  PaginatedReports,
  ReportFilter,
  ReportStatus,
} from '@/types/report';
import type { MatchCandidate, NaturalLanguageQueryParsed } from '@/types/match';
import type {
  HandoverPlan,
  OtpDeliveryChannel,
  OwnershipVerification,
  RecoveryCase,
  RecoveryMessage,
  VerificationAnswerSubmission,
  VerificationQuestionItem,
  VerificationStatus,
} from '@/types/verification';
import type { AppNotification, AuditLogEntry } from '@/types/notification';
import { MAX_REPORTS_PER_PAGE } from '@/config/constants';
import { AppError, toSafeUserError, type ErrorCode } from '@/utils/errors';
import { fuzzLocationForPublic, maskDisplayName, redactSensitivePII } from '@/utils/privacy';
import { sanitizeStringArray, sanitizeText } from '@/utils/sanitization';
import { encodeValidatedReportImage } from '@/services/storage/localImageStorage';
import { DeterministicAIService } from '@/services/ai/deterministicAIService';
import { parseAndValidateAIAnalysis } from '@/services/ai/aiValidation';
import { getFirebaseBundle } from './firebaseApp';

async function mapFirebaseUser(user: User): Promise<AuthSession> {
  const tokenResult = await user.getIdTokenResult();
  const claimRole = tokenResult.claims['role'];
  const role: UserRole = claimRole === 'admin' || claimRole === 'moderator' ? claimRole : 'user';
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? 'FINDORA Member',
    emailVerified: user.emailVerified,
    role,
    ...(user.photoURL ? { avatarUrl: user.photoURL } : {}),
  };
}

export function createFirebaseServices(): AppServices {
  const { auth: fbAuth, db, functions } = getFirebaseBundle();
  const fallbackAi = new DeterministicAIService();

  async function callHandoverApi(
    endpoint: '/api/handover/initiate' | '/api/handover/verify',
    payload: Record<string, string>,
  ): Promise<RecoveryCase> {
    const currentUser = fbAuth.currentUser;
    if (!currentUser) {
      throw new AppError('UNAUTHORIZED', 'Please sign in to continue.');
    }
    const idToken = await currentUser.getIdToken();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });

    const json = (await response.json().catch(() => ({}))) as {
      recoveryCase?: RecoveryCase;
      error?: { code?: string; message?: string };
    };

    if (!response.ok || !json.recoveryCase) {
      const code = (json.error?.code as ErrorCode | undefined) ?? 'UNKNOWN';
      const message =
        json.error?.message ?? 'Unable to process handover OTP request. Please try again.';
      throw new AppError(code, message, message, code === 'RATE_LIMITED' || code === 'TIMEOUT');
    }

    return json.recoveryCase;
  }

  const auth: IAuthService = {
    async getSession() {
      const user = fbAuth.currentUser;
      return user ? mapFirebaseUser(user) : null;
    },
    onAuthStateChanged(callback) {
      return fbOnAuthStateChanged(fbAuth, (user) => {
        if (!user) {
          callback(null);
          return;
        }
        void mapFirebaseUser(user)
          .then(callback)
          .catch(() => callback(null));
      });
    },
    async loginWithEmail(email, password) {
      try {
        const cred = await signInWithEmailAndPassword(fbAuth, email, password);
        return await mapFirebaseUser(cred.user);
      } catch (err) {
        throw toSafeUserError(err);
      }
    },
    async registerWithEmail(displayName, email, password) {
      try {
        const cred = await createUserWithEmailAndPassword(fbAuth, email, password);
        await updateProfile(cred.user, { displayName: sanitizeText(displayName) });
        const now = new Date().toISOString();
        await setDoc(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          displayName: sanitizeText(displayName),
          emailVerified: false,
          role: 'user',
          createdAt: now,
          updatedAt: now,
        });
        await sendEmailVerification(cred.user);
        return await mapFirebaseUser(cred.user);
      } catch (err) {
        throw toSafeUserError(err);
      }
    },
    async loginWithGoogle() {
      try {
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(fbAuth, provider);
        const userRef = doc(db, 'users', cred.user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
          const now = new Date().toISOString();
          await setDoc(userRef, {
            uid: cred.user.uid,
            displayName: cred.user.displayName ?? 'FINDORA Member',
            emailVerified: cred.user.emailVerified,
            role: 'user',
            createdAt: now,
            updatedAt: now,
          });
        }
        return await mapFirebaseUser(cred.user);
      } catch (err) {
        throw toSafeUserError(err);
      }
    },
    async logout() {
      await signOut(fbAuth);
    },
    async sendVerificationEmail() {
      if (!fbAuth.currentUser) throw new AppError('UNAUTHORIZED', 'Please sign in first.');
      await sendEmailVerification(fbAuth.currentUser);
    },
    async sendPasswordReset(email) {
      await sendPasswordResetEmail(fbAuth, email);
    },
    async getProfile(uid) {
      const snap = await getDoc(doc(db, 'users', uid));
      return snap.exists() ? (snap.data() as UserProfile) : null;
    },
  };

  const ai: IAIService = {
    async analyzeReport(input: AnalyzeReportInput): Promise<AIItemAnalysis> {
      try {
        const callable = httpsCallable<AnalyzeReportInput>(functions, 'analyzeItemReport');
        const response = await callable(input);
        const validated = parseAndValidateAIAnalysis(response.data, {
          imageHash: input.imageHash,
          source: 'gemini',
          cached: false,
        });
        return validated ?? (await fallbackAi.analyzeReport(input));
      } catch {
        return fallbackAi.analyzeReport(input);
      }
    },
    async parseNaturalLanguageSearch(queryText: string): Promise<NaturalLanguageQueryParsed> {
      try {
        const callable = httpsCallable<{ query: string }, NaturalLanguageQueryParsed>(
          functions,
          'parseNaturalLanguageSearch',
        );
        const response = await callable({ query: queryText });
        return response.data;
      } catch {
        return fallbackAi.parseNaturalLanguageSearch(queryText);
      }
    },
    async suggestVerificationQuestions(report) {
      try {
        const callable = httpsCallable<typeof report, { questions: string[] }>(
          functions,
          'generateVerificationQuestions',
        );
        const response = await callable(report);
        return response.data.questions;
      } catch {
        return fallbackAi.suggestVerificationQuestions(report);
      }
    },
    async explainMatchCandidate(lostReport, foundReport, candidate) {
      return fallbackAi.explainMatchCandidate(lostReport, foundReport, candidate);
    },
  };

  const storage: IStorageService = {
    async uploadReportImage(actorUid, file) {
      return encodeValidatedReportImage(actorUid, file);
    },
  };

  const reports: IReportRepository = {
    async listReports(filter: ReportFilter): Promise<PaginatedReports> {
      const page = Math.max(1, filter.page ?? 1);
      const pageSize = Math.min(24, Math.max(1, filter.pageSize ?? MAX_REPORTS_PER_PAGE));

      const constraints = [];
      if (filter.ownerUid) {
        constraints.push(where('ownerUid', '==', filter.ownerUid));
      } else {
        constraints.push(where('status', 'in', ['active', 'matched', 'verification_pending']));
      }
      if (filter.kind && filter.kind !== 'all') {
        constraints.push(where('kind', '==', filter.kind));
      }
      if (filter.category && filter.category !== 'all') {
        constraints.push(where('category', '==', filter.category));
      }
      constraints.push(orderBy('createdAt', 'desc'));
      constraints.push(limit(pageSize * page));

      const snap = await getDocs(query(collection(db, 'reports'), ...constraints));
      const all = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ItemReport, 'id'>) }));
      const start = (page - 1) * pageSize;
      const items = all.slice(start, start + pageSize);

      return {
        items,
        total: all.length,
        page,
        pageSize,
        hasMore: snap.docs.length === pageSize * page,
      };
    },
    async getReportById(id) {
      const snap = await getDoc(doc(db, 'reports', id));
      return snap.exists() ? { id: snap.id, ...(snap.data() as Omit<ItemReport, 'id'>) } : null;
    },
    async createReport(actorUid, actorName, input: CreateReportInput) {
      const now = new Date().toISOString();
      const payload = {
        ownerUid: actorUid,
        ownerDisplayName: maskDisplayName(actorName),
        kind: input.kind,
        status: 'active' as ReportStatus,
        title: redactSensitivePII(sanitizeText(input.title)),
        category: input.category,
        description: redactSensitivePII(sanitizeText(input.description)),
        ...(input.brand ? { brand: sanitizeText(input.brand) } : {}),
        primaryColor: sanitizeText(input.primaryColor),
        ...(input.secondaryColor ? { secondaryColor: sanitizeText(input.secondaryColor) } : {}),
        distinctiveFeatures: sanitizeStringArray(input.distinctiveFeatures),
        eventDate: input.eventDate,
        location: fuzzLocationForPublic(
          input.location.approxLat,
          input.location.approxLng,
          input.location.areaLabel,
          input.location.venueType,
          {
            accuracyMeters: input.location.accuracyMeters,
            confirmedByUser: input.location.confirmedByUser,
            locationSource: input.location.locationSource,
          },
        ),
        ...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
        ...(input.imageAlt ? { imageAlt: sanitizeText(input.imageAlt) } : {}),
        contactPreference: input.contactPreference,
        ...(input.handoverPreference
          ? { handoverPreference: redactSensitivePII(sanitizeText(input.handoverPreference)) }
          : {}),
        ...(input.aiAnalysis ? { aiAnalysis: input.aiAnalysis } : {}),
        createdAt: now,
        updatedAt: now,
      };

      const createdRef = await addDoc(collection(db, 'reports'), payload);
      if (input.privateVerification?.questions.length) {
        await setDoc(doc(db, 'reports', createdRef.id, 'private_secrets', 'vault'), {
          reportId: createdRef.id,
          ownerUid: actorUid,
          verificationPrompts: input.privateVerification.questions.map((q, idx) => ({
            id: `q_${idx + 1}`,
            question: sanitizeText(q.question),
            expectedHintNormalized: q.expectedAnswer.trim().toLowerCase(),
          })),
          updatedAt: now,
        });
      }

      const callable = httpsCallable<{ reportId: string }>(functions, 'findAndExplainMatches');
      await callable({ reportId: createdRef.id }).catch(() => undefined);

      return { id: createdRef.id, ...payload };
    },
    async updateReportStatus(_actorUid, reportId, nextStatus) {
      await updateDoc(doc(db, 'reports', reportId), {
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      });
      const updated = await reports.getReportById(reportId);
      if (!updated) throw new AppError('NOT_FOUND', 'Report not found.');
      return updated;
    },
    async deactivateReport(actorUid, reportId) {
      return reports.updateReportStatus(actorUid, reportId, 'deactivated');
    },
    async getPrivateQuestions(reportId): Promise<VerificationQuestionItem[]> {
      const callable = httpsCallable<
        { reportId: string },
        { questions: VerificationQuestionItem[] }
      >(functions, 'getVerificationQuestions');
      const res = await callable({ reportId });
      return res.data.questions;
    },
    async getPrivateSecretsForVerification() {
      throw new AppError('FORBIDDEN', 'Private secrets cannot be accessed from client.');
    },
    async flagReportForSafety(_actorUid, reportId, reason) {
      await updateDoc(doc(db, 'reports', reportId), {
        safetyFlagged: true,
        safetyReason: sanitizeText(reason),
        status: 'flagged',
        updatedAt: new Date().toISOString(),
      });
      const updated = await reports.getReportById(reportId);
      if (!updated) throw new AppError('NOT_FOUND', 'Report not found.');
      return updated;
    },
  };

  const matches: IMatchRepository = {
    async getMatchesForReport(reportId) {
      const callable = httpsCallable<{ reportId: string }, { matches: MatchCandidate[] }>(
        functions,
        'findAndExplainMatches',
      );
      const res = await callable({ reportId });
      return res.data.matches;
    },
    async saveMatches() {
      // Server-managed in Cloud Functions
    },
    async updateMatchStatus(matchId, _actorUid, status) {
      await updateDoc(doc(db, 'matches', matchId), {
        status,
        updatedAt: new Date().toISOString(),
      });
      const snap = await getDoc(doc(db, 'matches', matchId));
      return { id: snap.id, ...(snap.data() as Omit<MatchCandidate, 'id'>) };
    },
  };

  const verifications: IVerificationRepository = {
    async submitVerification(
      _claimantUid,
      matchId: string,
      answers: VerificationAnswerSubmission[],
      additionalProofNote: string,
    ) {
      const callable = httpsCallable<
        { matchId: string; answers: VerificationAnswerSubmission[]; additionalProofNote: string },
        OwnershipVerification
      >(functions, 'submitVerificationAnswer');
      const res = await callable({ matchId, answers, additionalProofNote });
      return res.data;
    },
    async getVerificationForMatch(matchId) {
      const snap = await getDocs(
        query(collection(db, 'verifications'), where('matchId', '==', matchId), limit(1)),
      );
      const docSnap = snap.docs[0];
      return docSnap
        ? { id: docSnap.id, ...(docSnap.data() as Omit<OwnershipVerification, 'id'>) }
        : null;
    },
    async reviewVerification(
      _reviewerUid,
      verificationId,
      decision: Exclude<VerificationStatus, 'pending_review'>,
      reviewerNote,
    ) {
      const callable = httpsCallable<
        {
          verificationId: string;
          decision: Exclude<VerificationStatus, 'pending_review'>;
          reviewerNote: string;
        },
        OwnershipVerification
      >(functions, 'reviewVerification');
      const res = await callable({ verificationId, decision, reviewerNote });
      return res.data;
    },
    async listPendingSafetyAndVerifications() {
      const snap = await getDocs(
        query(collection(db, 'verifications'), where('status', '==', 'pending_review'), limit(25)),
      );
      return snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<OwnershipVerification, 'id'>),
      }));
    },
  };

  const recovery: IRecoveryRepository = {
    async getCaseById(caseId) {
      const snap = await getDoc(doc(db, 'recoveryCases', caseId));
      return snap.exists() ? { id: snap.id, ...(snap.data() as Omit<RecoveryCase, 'id'>) } : null;
    },
    async getCaseByMatchId(matchId) {
      const snap = await getDocs(
        query(collection(db, 'recoveryCases'), where('matchId', '==', matchId), limit(1)),
      );
      const first = snap.docs[0];
      return first ? { id: first.id, ...(first.data() as Omit<RecoveryCase, 'id'>) } : null;
    },
    async listCasesForUser(uid) {
      const snap = await getDocs(
        query(
          collection(db, 'recoveryCases'),
          where('participantUids', 'array-contains', uid),
          limit(25),
        ),
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecoveryCase, 'id'>) }));
    },
    async listMessages(caseId) {
      const snap = await getDocs(
        query(
          collection(db, 'recoveryCases', caseId, 'messages'),
          orderBy('createdAt', 'asc'),
          limit(100),
        ),
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecoveryMessage, 'id'>) }));
    },
    async sendMessage(caseId, senderUid, senderLabel, body) {
      const msgPayload = {
        caseId,
        senderUid,
        senderLabel: maskDisplayName(senderLabel),
        body: redactSensitivePII(sanitizeText(body)),
        createdAt: new Date().toISOString(),
      };
      const refDoc = await addDoc(collection(db, 'recoveryCases', caseId, 'messages'), msgPayload);
      return { id: refDoc.id, ...msgPayload };
    },
    async scheduleHandover(caseId, _actorUid, plan: HandoverPlan) {
      const callable = httpsCallable<{ caseId: string; plan: HandoverPlan }, RecoveryCase>(
        functions,
        'scheduleHandover',
      );
      const res = await callable({ caseId, plan });
      return res.data;
    },
    async initiateHandoverOtp(caseId, _actorUid, channel: OtpDeliveryChannel = 'email') {
      return callHandoverApi('/api/handover/initiate', {
        caseId,
        channel: channel === 'sms' ? 'sms' : 'email',
      });
    },
    async verifyHandoverOtp(caseId, _actorUid, otp) {
      return callHandoverApi('/api/handover/verify', { caseId, otp });
    },
    async markRecovered(caseId) {
      const callable = httpsCallable<{ caseId: string }, RecoveryCase>(
        functions,
        'markCaseRecovered',
      );
      const res = await callable({ caseId });
      return res.data;
    },
  };

  const notifications: INotificationService = {
    async listForUser(uid) {
      const snap = await getDocs(
        query(
          collection(db, 'notifications'),
          where('recipientUid', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(30),
        ),
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }));
    },
    async markAsRead(_uid, notificationId) {
      await updateDoc(doc(db, 'notifications', notificationId), { read: true });
    },
    async markAllAsRead(uid) {
      const list = await notifications.listForUser(uid);
      await Promise.all(
        list.filter((n) => !n.read).map((n) => notifications.markAsRead(uid, n.id)),
      );
    },
    async createNotification(input) {
      const payload = { ...input, read: false, createdAt: new Date().toISOString() };
      const refDoc = await addDoc(collection(db, 'notifications'), payload);
      return { id: refDoc.id, ...payload };
    },
  };

  const audit: IAuditRepository = {
    async record(entry) {
      await addDoc(collection(db, 'auditLogs'), {
        ...entry,
        createdAt: new Date().toISOString(),
      });
    },
    async listRecent() {
      const snap = await getDocs(
        query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50)),
      );
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }));
    },
  };

  return {
    mode: 'firebase',
    auth,
    reports,
    matches,
    verifications,
    recovery,
    notifications,
    storage,
    ai,
    audit,
  };
}
