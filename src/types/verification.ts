export type VerificationStatus =
  | 'pending_review'
  | 'approved'
  | 'needs_more_info'
  | 'rejected';

export interface VerificationQuestionItem {
  id: string;
  question: string;
}

export interface VerificationAnswerSubmission {
  questionId: string;
  question: string;
  answer: string;
}

export interface OwnershipVerification {
  id: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  claimantUid: string;
  finderUid: string;
  answers: VerificationAnswerSubmission[];
  additionalProofNote: string;
  /** Server/engine computed heuristic alignment against private expected answers (never auto-discloses expected answers) */
  privateAlignmentScore: number;
  status: VerificationStatus;
  reviewerUid?: string;
  reviewerNote?: string;
  safetyFlags: string[];
  createdAt: string;
  updatedAt: string;
}

export type RecoveryCaseStatus =
  | 'verification_pending'
  | 'verification_approved'
  | 'handover_scheduled'
  | 'recovered'
  | 'closed_disputed';

export type HandoverOtpStatus =
  | 'handover_requested'
  | 'otp_sent'
  | 'verification_pending'
  | 'handover_completed'
  | 'verification_failed'
  | 'request_expired';

export type OtpDeliveryChannel = 'email' | 'sms' | 'demo_owner_inbox';

/** Publicly safe OTP challenge metadata (never contains OTP or OTP hash) */
export interface HandoverOtpSummary {
  status: HandoverOtpStatus;
  channel: OtpDeliveryChannel;
  maskedRecipient: string;
  requestedAt: string;
  expiresAt: string;
  resendAvailableAt: string;
  attemptsUsed: number;
  maxAttempts: number;
  completedAt?: string | undefined;
}

export interface RecoveryMessage {
  id: string;
  caseId: string;
  senderUid: string;
  senderLabel: string;
  body: string;
  createdAt: string;
  safetyWarning?: string;
}

export interface RecoveryTimelineEvent {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  detail: string;
  timestamp: string;
}

export interface HandoverPlan {
  venueName: string;
  publicAreaDescription: string;
  scheduledAt: string;
  safetyChecklistConfirmed: boolean;
}

export interface RecoveryCase {
  id: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  claimantUid: string;
  finderUid: string;
  participantUids: [string, string];
  verificationId: string;
  status: RecoveryCaseStatus;
  handoverPlan?: HandoverPlan;
  handoverOtp?: HandoverOtpSummary | undefined;
  handoverCompletedAt?: string | undefined;
  timeline: RecoveryTimelineEvent[];
  createdAt: string;
  updatedAt: string;
}
