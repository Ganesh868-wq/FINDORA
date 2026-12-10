import type {
  IAuditRepository,
  INotificationService,
  IRecoveryRepository,
} from '@/services/interfaces';
import type {
  HandoverPlan,
  OtpDeliveryChannel,
  RecoveryCase,
  RecoveryMessage,
} from '@/types/verification';
import {
  HANDOVER_OTP_EXPIRY_MS,
  HANDOVER_OTP_MAX_ATTEMPTS,
  HANDOVER_OTP_RESEND_COOLDOWN_MS,
} from '@/config/constants';
import { handoverOtpVerifySchema, handoverPlanSchema, recoveryMessageSchema } from '@/schemas';
import { AppError } from '@/utils/errors';
import { maskDisplayName, redactSensitivePII } from '@/utils/privacy';
import { sanitizeText } from '@/utils/sanitization';
import {
  constantTimeEquals,
  generateCryptoSixDigitOtp,
  generateSaltHex,
  maskEmail,
  sha256Hex,
} from './demoOtpHelpers';
import type { DemoStore } from './demoStore';

interface DemoRecoveryDeps {
  store: DemoStore;
  notifications: INotificationService;
  audit: IAuditRepository;
  nowMsFn: () => number;
}

function getAuthorizedCase(
  store: DemoStore,
  matcher: (c: RecoveryCase) => boolean,
  actorUid: string,
): RecoveryCase | null {
  const actor = store.requireUser(actorUid);
  const foundCase = store.getState().recoveryCases.find(matcher);
  if (!foundCase) return null;
  if (
    !foundCase.participantUids.includes(actorUid) &&
    actor.role !== 'admin' &&
    actor.role !== 'moderator'
  ) {
    throw new AppError('FORBIDDEN', 'Unauthorized access to recovery case.');
  }
  return foundCase;
}

function markLinkedReportsRecovered(
  store: DemoStore,
  recCase: RecoveryCase,
  updatedAtIso: string,
): void {
  const lostReport = store.getState().reports.find((r) => r.id === recCase.lostReportId);
  const foundReport = store.getState().reports.find((r) => r.id === recCase.foundReportId);
  if (lostReport) {
    lostReport.status = 'recovered';
    lostReport.updatedAt = updatedAtIso;
  }
  if (foundReport) {
    foundReport.status = 'recovered';
    foundReport.updatedAt = updatedAtIso;
  }
}

export function createDemoRecoveryRepository({
  store,
  notifications,
  audit,
  nowMsFn,
}: DemoRecoveryDeps): IRecoveryRepository {
  const otpSendRateBuckets = new Map<string, number[]>();

  const recoveryRepo: IRecoveryRepository = {
    async getCaseById(caseId, actorUid) {
      return getAuthorizedCase(store, (c) => c.id === caseId, actorUid);
    },

    async getCaseByMatchId(matchId, actorUid) {
      return getAuthorizedCase(store, (c) => c.matchId === matchId, actorUid);
    },

    async listCasesForUser(uid) {
      store.requireUser(uid);
      return store
        .getState()
        .recoveryCases.filter((c) => c.participantUids.includes(uid))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async listMessages(caseId, actorUid) {
      await recoveryRepo.getCaseById(caseId, actorUid);
      return store.getState().messages.filter((m) => m.caseId === caseId);
    },

    async sendMessage(caseId, senderUid, senderLabel, body) {
      const recCase = await recoveryRepo.getCaseById(caseId, senderUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');

      const parsed = recoveryMessageSchema.safeParse({ body });
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid message.',
        );
      }

      const cleanBody = redactSensitivePII(sanitizeText(parsed.data.body));
      const lower = cleanBody.toLowerCase();
      const safetyWarning =
        lower.includes('venmo') ||
        lower.includes('wire') ||
        lower.includes('cashapp') ||
        lower.includes('fee')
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
      const recCase = await recoveryRepo.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');
      if (recCase.status !== 'verification_approved' && recCase.status !== 'handover_scheduled') {
        throw new AppError(
          'CONFLICT',
          'Ownership verification must be approved before scheduling handover.',
        );
      }
      const parsed = handoverPlanSchema.safeParse(plan);
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid handover plan.',
        );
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
      const recCase = await recoveryRepo.getCaseById(caseId, actorUid);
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

      const ownerRecord = store.getState().users.find((u) => u.profile.uid === recCase.claimantUid);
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
      const channel: OtpDeliveryChannel = preferredChannel === 'sms' ? 'sms' : 'demo_owner_inbox';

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
      const recCase = await recoveryRepo.getCaseById(caseId, actorUid);
      if (!recCase) throw new AppError('NOT_FOUND', 'Recovery case not found.');

      if (recCase.finderUid !== actorUid) {
        throw new AppError('FORBIDDEN', 'Only the item finder can verify the handover OTP.');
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
        throw new AppError('CONFLICT', 'No active handover OTP exists. Initiate handover first.');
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

      markLinkedReportsRecovered(store, recCase, nowIso);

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
      const recCase = await recoveryRepo.getCaseById(caseId, actorUid);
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

      markLinkedReportsRecovered(store, recCase, now);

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

  return recoveryRepo;
}
