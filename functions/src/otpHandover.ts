import * as crypto from 'node:crypto';
import * as nodemailer from 'nodemailer';
import { HttpsError } from 'firebase-functions/v2/https';

export const OTP_EXPIRY_MS = 5 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

export type OtpDeliveryChannel = 'email' | 'sms';

export interface StoredHandoverOtp {
  caseId: string;
  finderUid: string;
  claimantUid: string;
  channel: OtpDeliveryChannel;
  maskedRecipient: string;
  salt: string;
  otpHashHex: string;
  requestedAt: string;
  expiresAtMs: number;
  resendAvailableAtMs: number;
  attemptsUsed: number;
  maxAttempts: number;
  usedAt: string | null;
  status:
    | 'handover_requested'
    | 'otp_sent'
    | 'verification_pending'
    | 'handover_completed'
    | 'verification_failed'
    | 'request_expired';
}

export function generateSecureSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpWithSalt(otp: string, salt?: string): { salt: string; hashHex: string } {
  const effectiveSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const pepper = process.env['OTP_HASH_SECRET'] ?? '';
  const derived = crypto.scryptSync(`${otp}:${pepper}`, effectiveSalt, 32);
  return { salt: effectiveSalt, hashHex: derived.toString('hex') };
}

export function verifyOtpConstantTime(otp: string, salt: string, expectedHashHex: string): boolean {
  const { hashHex } = hashOtpWithSalt(otp, salt);
  const actualBuf = Buffer.from(hashHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  const local = parts[0] ?? '';
  const domain = parts[1] ?? '';
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `***${digits.slice(-4)}`;
}

async function sendEmailOtp(
  recipientEmail: string,
  otp: string,
  venueName?: string,
): Promise<void> {
  const host = process.env['OTP_SMTP_HOST'];
  const port = Number(process.env['OTP_SMTP_PORT'] ?? '587');
  const user = process.env['OTP_SMTP_USER'];
  const pass = process.env['OTP_SMTP_PASS'];
  const from = process.env['OTP_FROM_EMAIL'] ?? user;

  if (!host || !user || !pass || !from) {
    throw new HttpsError(
      'failed-precondition',
      'Email OTP delivery is not configured on the server (missing OTP_SMTP_* environment variables).',
    );
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  const locationLine = venueName
    ? `Handover venue: ${venueName}.`
    : 'Complete the handover in a staffed public location.';

  await transporter.sendMail({
    from,
    to: recipientEmail,
    subject: 'FINDORA Safe Handover Verification Code',
    text: [
      'Your FINDORA Safe Handover 6-digit verification code is:',
      '',
      otp,
      '',
      'This code expires in 5 minutes and can only be used once.',
      'Share this code ONLY in person with the finder when inspecting and receiving your item.',
      locationLine,
    ].join('\n'),
  });
}

async function sendSmsOtp(recipientPhone: string, otp: string): Promise<void> {
  const accountSid = process.env['TWILIO_ACCOUNT_SID'];
  const authToken = process.env['TWILIO_AUTH_TOKEN'];
  const fromNumber = process.env['TWILIO_FROM_NUMBER'];

  if (!accountSid || !authToken || !fromNumber) {
    throw new HttpsError(
      'failed-precondition',
      'SMS OTP delivery is not configured on the server.',
    );
  }

  const body = new URLSearchParams({
    To: recipientPhone,
    From: fromNumber,
    Body: `FINDORA Handover OTP: ${otp}. Expires in 5 minutes. Share ONLY in person when receiving your item.`,
  });

  const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const resp = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    },
  );

  if (!resp.ok) {
    throw new HttpsError('unavailable', 'Failed to deliver SMS verification code.');
  }
}

export async function deliverHandoverOtp(params: {
  preferredChannel: OtpDeliveryChannel;
  ownerEmail?: string | undefined;
  ownerPhone?: string | undefined;
  otp: string;
  venueName?: string | undefined;
}): Promise<{ channel: OtpDeliveryChannel; maskedRecipient: string }> {
  if (params.preferredChannel === 'sms' && params.ownerPhone) {
    await sendSmsOtp(params.ownerPhone, params.otp);
    return {
      channel: 'sms',
      maskedRecipient: maskPhoneNumber(params.ownerPhone),
    };
  }

  if (params.ownerEmail) {
    await sendEmailOtp(params.ownerEmail, params.otp, params.venueName);
    return {
      channel: 'email',
      maskedRecipient: maskEmailAddress(params.ownerEmail),
    };
  }

  throw new HttpsError(
    'failed-precondition',
    'Item owner does not have a verified email or phone number on file for OTP delivery.',
  );
}
