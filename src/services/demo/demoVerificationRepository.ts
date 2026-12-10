import type {
  IAuditRepository,
  INotificationService,
  IVerificationRepository,
} from '@/services/interfaces';
import type {
  OwnershipVerification,
  RecoveryCase,
  VerificationAnswerSubmission,
} from '@/types/verification';
import { VERIFICATION_PASS_THRESHOLD } from '@/config/constants';
import { verificationSubmissionSchema } from '@/schemas';
import { evaluateVerificationAlignment } from '@/services/matching/matchingEngine';
import { AppError } from '@/utils/errors';
import { redactSensitivePII } from '@/utils/privacy';
import { sanitizeText } from '@/utils/sanitization';
import type { DemoStore } from './demoStore';

interface DemoVerificationDeps {
  store: DemoStore;
  notifications: INotificationService;
  audit: IAuditRepository;
}

export function createDemoVerificationRepository({
  store,
  notifications,
  audit,
}: DemoVerificationDeps): IVerificationRepository {
  return {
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
        throw new AppError(
          'FORBIDDEN',
          'Only the lost-item owner can submit ownership verification.',
        );
      }

      const secret = store.getState().secrets.find((s) => s.reportId === match.foundReportId);
      const expectedAnswers =
        secret?.verificationPrompts.map((p) => p.expectedHintNormalized) ?? [];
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
        throw new AppError(
          'FORBIDDEN',
          'Only the finder or an authorized coordinator can review verification.',
        );
      }

      const now = new Date().toISOString();
      verification.status = decision;
      verification.reviewerUid = reviewerUid;
      verification.reviewerNote = sanitizeText(reviewerNote);
      verification.updatedAt = now;

      const match = store.getState().matches.find((m) => m.id === verification.matchId);
      if (match) {
        match.status =
          decision === 'approved'
            ? 'verified'
            : decision === 'rejected'
              ? 'rejected'
              : 'verification_requested';
        match.updatedAt = now;
      }

      const recCase = store
        .getState()
        .recoveryCases.find((c) => c.verificationId === verificationId);
      if (recCase) {
        recCase.status =
          decision === 'approved'
            ? 'verification_approved'
            : decision === 'rejected'
              ? 'closed_disputed'
              : 'verification_pending';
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
}
