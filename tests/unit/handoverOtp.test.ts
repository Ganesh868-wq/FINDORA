import { describe, expect, it } from 'vitest';
import { createDemoServices, DEMO_PASSWORD } from '@/services/demo/demoServices';
import { AppError } from '@/utils/errors';

function extractDemoOtpFromMessage(message: string): string {
  const match = message.match(/\b(\d{6})\b/);
  if (!match?.[1]) {
    throw new Error(`Could not extract 6-digit OTP from message: ${message}`);
  }
  return match[1];
}

async function setupApprovedRecoveryCase(nowProvider: () => number) {
  const services = createDemoServices({ persist: false, nowProvider });
  const maya = await services.auth.loginWithEmail('maya.student@findora.demo', DEMO_PASSWORD);
  const alex = await services.auth.loginWithEmail('alex.finder@findora.demo', DEMO_PASSWORD);
  const admin = await services.auth.loginWithEmail('admin.coordinator@findora.demo', DEMO_PASSWORD);

  const questions = await services.reports.getPrivateQuestions('rep_found_headphones');
  const firstQ = questions[0];
  if (!firstQ) throw new Error('Expected verification question');

  const ver = await services.verifications.submitVerification(
    maya.uid,
    'match_rep_lost_headphones_rep_found_headphones',
    [{ questionId: firstQ.id, question: firstQ.question, answer: 'mountain sticker' }],
    'Bought last month',
  );

  await services.verifications.reviewVerification(alex.uid, ver.id, 'approved', 'Verified!');
  const recCase = await services.recovery.getCaseByMatchId(
    'match_rep_lost_headphones_rep_found_headphones',
    alex.uid,
  );
  if (!recCase) throw new Error('Expected recovery case');

  return { services, maya, alex, admin, recCase };
}

describe('OTP-Based Safe Handover Security & Lifecycle', () => {
  it('completes valid OTP handover, records timestamp, updates reports, and blocks OTP reuse (replay)', async () => {
    const clockMs = Date.parse('2026-12-10T10:00:00.000Z');
    const { services, maya, alex, admin, recCase } = await setupApprovedRecoveryCase(() => clockMs);

    const initiated = await services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email');
    expect(initiated.handoverOtp?.status).toBe('otp_sent');
    expect(initiated.handoverOtp?.maskedRecipient).toBe('m***@findora.demo');
    // OTP must never be present on RecoveryCase or audit logs
    expect(JSON.stringify(initiated)).not.toMatch(/handover code is \d{6}/i);

    const adminAudit = await services.audit.listRecent(admin.uid);
    expect(JSON.stringify(adminAudit)).not.toMatch(/\b\d{6}\b/);

    const ownerNotifs = await services.notifications.listForUser(maya.uid);
    const otpNotif = ownerNotifs.find((n) => n.title.includes('Safe Handover OTP'));
    if (!otpNotif) throw new Error('Expected owner OTP notification');
    const otp = extractDemoOtpFromMessage(otpNotif.message);

    // Finder verifies valid OTP
    const completed = await services.recovery.verifyHandoverOtp(recCase.id, alex.uid, otp);
    expect(completed.status).toBe('recovered');
    expect(completed.handoverOtp?.status).toBe('handover_completed');
    expect(completed.handoverCompletedAt).toBe(new Date(clockMs).toISOString());

    const lostAfter = await services.reports.getReportById(completed.lostReportId);
    const foundAfter = await services.reports.getReportById(completed.foundReportId);
    expect(lostAfter?.status).toBe('recovered');
    expect(foundAfter?.status).toBe('recovered');

    // Replay attack: reusing the same OTP is rejected
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, alex.uid, otp),
    ).rejects.toThrowError(AppError);
  });

  it('enforces 60s resend cooldown, rejects duplicate requests, and allows resend after 60s', async () => {
    let clockMs = Date.parse('2026-12-10T10:00:00.000Z');
    const { services, alex, recCase } = await setupApprovedRecoveryCase(() => clockMs);

    await services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email');

    // Duplicate/premature request 15 seconds later is blocked
    clockMs += 15_000;
    await expect(
      services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email'),
    ).rejects.toThrowError(/Please wait/i);

    // After 61 seconds cooldown expires and resend succeeds
    clockMs += 46_000;
    const resent = await services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email');
    expect(resent.handoverOtp?.status).toBe('otp_sent');
  });

  it('rejects expired OTP after 5 minutes and transitions status to request_expired', async () => {
    let clockMs = Date.parse('2026-12-10T10:00:00.000Z');
    const { services, maya, alex, recCase } = await setupApprovedRecoveryCase(() => clockMs);

    await services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email');
    const ownerNotifs = await services.notifications.listForUser(maya.uid);
    const otpNotif = ownerNotifs.find((n) => n.title.includes('Safe Handover OTP'));
    if (!otpNotif) throw new Error('Expected owner OTP notification');
    const otp = extractDemoOtpFromMessage(otpNotif.message);

    // Advance 5 minutes + 1 second
    clockMs += 5 * 60 * 1000 + 1000;
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, alex.uid, otp),
    ).rejects.toThrowError(/expired/i);

    const updated = await services.recovery.getCaseById(recCase.id, alex.uid);
    expect(updated?.handoverOtp?.status).toBe('request_expired');
  });

  it('locks after 5 incorrect OTP attempts and blocks unauthorized users from verifying', async () => {
    const clockMs = Date.parse('2026-12-10T10:00:00.000Z');
    const { services, maya, alex, admin, recCase } = await setupApprovedRecoveryCase(() => clockMs);

    await services.recovery.initiateHandoverOtp(recCase.id, alex.uid, 'email');
    const ownerNotifs = await services.notifications.listForUser(maya.uid);
    const otpNotif = ownerNotifs.find((n) => n.title.includes('Safe Handover OTP'));
    if (!otpNotif) throw new Error('Expected owner OTP notification');
    const realOtp = extractDemoOtpFromMessage(otpNotif.message);
    const wrongOtp = realOtp === '000000' ? '999999' : '000000';

    // Unauthorized user (owner or admin) cannot verify OTP
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, maya.uid, realOtp),
    ).rejects.toThrowError(/Only the item finder/i);
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, admin.uid, realOtp),
    ).rejects.toThrowError(/Only the item finder/i);

    // 4 wrong attempts -> verification_pending
    for (let i = 0; i < 4; i += 1) {
      await expect(
        services.recovery.verifyHandoverOtp(recCase.id, alex.uid, wrongOtp),
      ).rejects.toThrowError(/Invalid OTP code/i);
    }

    // 5th wrong attempt -> verification_failed
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, alex.uid, wrongOtp),
    ).rejects.toThrowError(/Maximum 5 incorrect OTP attempts exceeded/i);

    // Even the real OTP is now blocked until a fresh OTP is issued
    await expect(
      services.recovery.verifyHandoverOtp(recCase.id, alex.uid, realOtp),
    ).rejects.toThrowError(/Maximum 5 incorrect OTP attempts exceeded/i);

    const lockedCase = await services.recovery.getCaseById(recCase.id, alex.uid);
    expect(lockedCase?.handoverOtp?.status).toBe('verification_failed');
  });
});
