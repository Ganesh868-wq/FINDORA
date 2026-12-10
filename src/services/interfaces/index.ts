import type { AuthSession, UserProfile } from '@/types/user';
import type {
  CreateReportInput,
  ItemReport,
  PaginatedReports,
  PrivateReportSecrets,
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
import type { AIItemAnalysis } from '@/types/report';

export interface IAuthService {
  getSession(): Promise<AuthSession | null>;
  onAuthStateChanged(callback: (session: AuthSession | null) => void): () => void;
  loginWithEmail(email: string, password: string): Promise<AuthSession>;
  registerWithEmail(displayName: string, email: string, password: string): Promise<AuthSession>;
  loginWithGoogle(): Promise<AuthSession>;
  logout(): Promise<void>;
  sendVerificationEmail(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  getProfile(uid: string): Promise<UserProfile | null>;
}

export interface IReportRepository {
  listReports(filter: ReportFilter): Promise<PaginatedReports>;
  getReportById(id: string): Promise<ItemReport | null>;
  createReport(actorUid: string, actorName: string, input: CreateReportInput): Promise<ItemReport>;
  updateReportStatus(
    actorUid: string,
    reportId: string,
    nextStatus: ReportStatus,
  ): Promise<ItemReport>;
  deactivateReport(actorUid: string, reportId: string): Promise<ItemReport>;
  getPrivateQuestions(reportId: string): Promise<VerificationQuestionItem[]>;
  getPrivateSecretsForVerification(reportId: string): Promise<PrivateReportSecrets | null>;
  flagReportForSafety(actorUid: string, reportId: string, reason: string): Promise<ItemReport>;
}

export interface IMatchRepository {
  getMatchesForReport(reportId: string, actorUid: string): Promise<MatchCandidate[]>;
  saveMatches(matches: MatchCandidate[]): Promise<void>;
  updateMatchStatus(
    matchId: string,
    actorUid: string,
    status: MatchCandidate['status'],
  ): Promise<MatchCandidate>;
}

export interface IVerificationRepository {
  submitVerification(
    claimantUid: string,
    matchId: string,
    answers: VerificationAnswerSubmission[],
    additionalProofNote: string,
  ): Promise<OwnershipVerification>;
  getVerificationForMatch(matchId: string, actorUid: string): Promise<OwnershipVerification | null>;
  reviewVerification(
    reviewerUid: string,
    verificationId: string,
    decision: Exclude<VerificationStatus, 'pending_review'>,
    reviewerNote: string,
  ): Promise<OwnershipVerification>;
  listPendingSafetyAndVerifications(actorUid: string): Promise<OwnershipVerification[]>;
}

export interface IRecoveryRepository {
  getCaseById(caseId: string, actorUid: string): Promise<RecoveryCase | null>;
  getCaseByMatchId(matchId: string, actorUid: string): Promise<RecoveryCase | null>;
  listCasesForUser(uid: string): Promise<RecoveryCase[]>;
  listMessages(caseId: string, actorUid: string): Promise<RecoveryMessage[]>;
  sendMessage(
    caseId: string,
    senderUid: string,
    senderLabel: string,
    body: string,
  ): Promise<RecoveryMessage>;
  scheduleHandover(caseId: string, actorUid: string, plan: HandoverPlan): Promise<RecoveryCase>;
  initiateHandoverOtp(
    caseId: string,
    actorUid: string,
    channel?: OtpDeliveryChannel,
  ): Promise<RecoveryCase>;
  verifyHandoverOtp(caseId: string, actorUid: string, otp: string): Promise<RecoveryCase>;
  markRecovered(caseId: string, actorUid: string): Promise<RecoveryCase>;
}

export interface INotificationService {
  listForUser(uid: string): Promise<AppNotification[]>;
  markAsRead(uid: string, notificationId: string): Promise<void>;
  markAllAsRead(uid: string): Promise<void>;
  createNotification(
    input: Omit<AppNotification, 'id' | 'read' | 'createdAt'>,
  ): Promise<AppNotification>;
}

export interface IStorageService {
  uploadReportImage(actorUid: string, file: File): Promise<{ url: string; hash: string }>;
}

export interface AnalyzeReportInput {
  title: string;
  description: string;
  categoryHint?: string;
  colorHint?: string;
  brandHint?: string;
  imageUrl?: string;
  imageHash?: string;
}

export interface IAIService {
  analyzeReport(input: AnalyzeReportInput): Promise<AIItemAnalysis>;
  parseNaturalLanguageSearch(query: string): Promise<NaturalLanguageQueryParsed>;
  suggestVerificationQuestions(report: {
    title: string;
    category: string;
    description: string;
    distinctiveFeatures: string[];
  }): Promise<string[]>;
  explainMatchCandidate(
    lostReport: ItemReport,
    foundReport: ItemReport,
    candidate: Omit<MatchCandidate, 'explanation'>,
  ): Promise<string>;
}

export interface IAuditRepository {
  record(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): Promise<void>;
  listRecent(actorUid: string): Promise<AuditLogEntry[]>;
}

export interface AppServices {
  mode: 'firebase' | 'demo';
  auth: IAuthService;
  reports: IReportRepository;
  matches: IMatchRepository;
  verifications: IVerificationRepository;
  recovery: IRecoveryRepository;
  notifications: INotificationService;
  storage: IStorageService;
  ai: IAIService;
  audit: IAuditRepository;
}
