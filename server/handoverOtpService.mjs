import crypto from 'node:crypto';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import nodemailer from 'nodemailer';
import { z } from 'zod';

export const OTP_EXPIRY_MS = 5 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;

export class ServerHttpError extends Error {
  constructor(httpStatus, code, message) {
    super(message);
    this.name = 'ServerHttpError';
    this.httpStatus = httpStatus;
    this.code = code;
  }
}

const initiateSchema = z.object({
  caseId: z.string().trim().min(1).max(120),
  channel: z.enum(['email', 'sms']).default('email'),
});

const verifySchema = z.object({
  caseId: z.string().trim().min(1).max(120),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter a valid 6-digit numeric OTP.'),
});

/**
 * Requires a non-empty OTP_HASH_SECRET pepper. Never falls back to an empty string.
 */
export function requireOtpHashSecret(env = process.env) {
  const secret = typeof env['OTP_HASH_SECRET'] === 'string' ? env['OTP_HASH_SECRET'].trim() : '';
  if (!secret) {
    throw new ServerHttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Handover OTP security secret (OTP_HASH_SECRET) is not configured on the server.',
    );
  }
  return secret;
}

export function getFirebaseAdminServices(env = process.env) {
  try {
    let app = getApps()[0];
    if (!app) {
      const rawServiceAccount = env['FIREBASE_SERVICE_ACCOUNT_JSON'];
      const projectId = env['FIREBASE_PROJECT_ID'] || env['VITE_FIREBASE_PROJECT_ID'] || undefined;

      if (typeof rawServiceAccount === 'string' && rawServiceAccount.trim().length > 0) {
        const parsed = JSON.parse(rawServiceAccount);
        app = initializeApp({
          credential: cert(parsed),
          ...(projectId ? { projectId } : {}),
        });
      } else if (env['GOOGLE_APPLICATION_CREDENTIALS']) {
        app = initializeApp({
          credential: applicationDefault(),
          ...(projectId ? { projectId } : {}),
        });
      } else {
        throw new Error('Missing Firebase Admin credentials');
      }
    }

    return {
      auth: getAuth(app),
      db: getFirestore(app),
    };
  } catch (err) {
    if (err instanceof ServerHttpError) throw err;
    throw new ServerHttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Firebase Admin service credentials are not configured on the server.',
    );
  }
}

export function generateSecureSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpWithSecret(otp, secret, salt) {
  if (!secret || typeof secret !== 'string' || secret.trim().length === 0) {
    throw new ServerHttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Handover OTP security secret (OTP_HASH_SECRET) is required.',
    );
  }
  const effectiveSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(`${otp}:${secret}`, effectiveSalt, 32);
  return { salt: effectiveSalt, hashHex: derived.toString('hex') };
}

export function verifyOtpConstantTime(otp, salt, expectedHashHex, secret) {
  const { hashHex } = hashOtpWithSecret(otp, secret, salt);
  const actualBuf = Buffer.from(hashHex, 'hex');
  const expectedBuf = Buffer.from(expectedHashHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function maskEmailAddress(email) {
  const parts = String(email).split('@');
  const local = parts[0] ?? '';
  const domain = parts[1] ?? '';
  if (!local || !domain) return '***';
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskPhoneNumber(phone) {
  const digits = String(phone).replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `***${digits.slice(-4)}`;
}

export async function verifyFirebaseBearerToken(authClient, authorizationHeader) {
  if (typeof authorizationHeader !== 'string' || !authorizationHeader.startsWith('Bearer ')) {
    throw new ServerHttpError(401, 'UNAUTHORIZED', 'Missing Bearer authentication token.');
  }

  const token = authorizationHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw new ServerHttpError(401, 'UNAUTHORIZED', 'Empty Bearer authentication token.');
  }

  try {
    // checkRevoked=true rejects revoked Firebase ID tokens
    const decoded = await authClient.verifyIdToken(token, true);
    if (!decoded?.uid) {
      throw new ServerHttpError(401, 'UNAUTHORIZED', 'Invalid authentication token.');
    }
    return decoded.uid;
  } catch (err) {
    if (err instanceof ServerHttpError) throw err;
    throw new ServerHttpError(
      401,
      'UNAUTHORIZED',
      'Authentication token is invalid, expired, or revoked.',
    );
  }
}

export async function enforceRateLimit(db, uid, bucket, maxRequests, windowMs, nowMs = Date.now()) {
  const ref = db.collection('rateLimits').doc(`${bucket}_${uid}`);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : undefined;
    const windowStart = typeof data?.windowStart === 'number' ? data.windowStart : nowMs;
    const withinWindow = nowMs - windowStart < windowMs;
    const currentCount = withinWindow && typeof data?.count === 'number' ? data.count : 0;

    if (currentCount >= maxRequests) {
      return { allowed: false };
    }

    tx.set(ref, {
      count: currentCount + 1,
      windowStart: withinWindow ? windowStart : nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    });
    return { allowed: true };
  });

  if (!result.allowed) {
    throw new ServerHttpError(
      429,
      'RATE_LIMITED',
      'Too many OTP requests right now. Please wait a moment and try again.',
    );
  }
}

async function defaultSendEmailOtp({ recipientEmail, otp, venueName, env }) {
  const host = env['OTP_SMTP_HOST'];
  const port = Number(env['OTP_SMTP_PORT'] ?? '587');
  const user = env['OTP_SMTP_USER'];
  const pass = env['OTP_SMTP_PASS'];
  const from = env['OTP_FROM_EMAIL'] ?? user;

  if (!host || !user || !pass || !from) {
    throw new ServerHttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Email OTP delivery is not configured on the server.',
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

async function defaultSendSmsOtp({ recipientPhone, otp, env }) {
  const accountSid = env['TWILIO_ACCOUNT_SID'];
  const authToken = env['TWILIO_AUTH_TOKEN'];
  const fromNumber = env['TWILIO_FROM_NUMBER'];

  if (!accountSid || !authToken || !fromNumber) {
    throw new ServerHttpError(
      503,
      'SERVICE_UNAVAILABLE',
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
    throw new ServerHttpError(503, 'SERVICE_UNAVAILABLE', 'Failed to deliver SMS verification code.');
  }
}

export async function initiateHandoverOtp({
  db,
  auth,
  uid,
  body,
  env = process.env,
  nowMs = Date.now(),
  sendEmail = defaultSendEmailOtp,
  sendSms = defaultSendSmsOtp,
  arrayUnion = (val) => FieldValue.arrayUnion(val),
}) {
  const otpSecret = requireOtpHashSecret(env);

  const parsed = initiateSchema.safeParse(body);
  if (!parsed.success) {
    throw new ServerHttpError(
      400,
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid handover OTP initiation payload.',
    );
  }

  await enforceRateLimit(db, uid, 'handover_otp_send', 8, 60_000, nowMs);

  const caseRef = db.collection('recoveryCases').doc(parsed.data.caseId);
  const otpRef = db.collection('handoverOtps').doc(parsed.data.caseId);

  const caseSnap = await caseRef.get();
  if (!caseSnap.exists) {
    throw new ServerHttpError(404, 'NOT_FOUND', 'Recovery case not found.');
  }

  const recCase = caseSnap.data();
  if (recCase.finderUid !== uid) {
    throw new ServerHttpError(
      403,
      'FORBIDDEN',
      'Only the item finder can initiate handover OTP verification.',
    );
  }

  if (recCase.status === 'recovered') {
    throw new ServerHttpError(409, 'CONFLICT', 'This recovery case is already completed.');
  }

  if (recCase.status !== 'verification_approved' && recCase.status !== 'handover_scheduled') {
    throw new ServerHttpError(
      409,
      'CONFLICT',
      'Ownership verification must be approved before initiating handover OTP.',
    );
  }

  const existingOtpSnap = await otpRef.get();
  if (existingOtpSnap.exists) {
    const existing = existingOtpSnap.data();
    if (existing.usedAt) {
      throw new ServerHttpError(409, 'CONFLICT', 'Handover OTP has already been completed.');
    }
    if (nowMs < existing.resendAvailableAtMs) {
      const waitSeconds = Math.max(1, Math.ceil((existing.resendAvailableAtMs - nowMs) / 1000));
      throw new ServerHttpError(
        429,
        'RATE_LIMITED',
        `Please wait ${waitSeconds}s before requesting another handover OTP.`,
      );
    }
  }

  const ownerUser = await auth.getUser(recCase.claimantUid);
  const otp = generateSecureSixDigitOtp();
  const { salt, hashHex } = hashOtpWithSecret(otp, otpSecret);

  let deliveredChannel;
  let maskedRecipient;
  if (parsed.data.channel === 'sms' && ownerUser.phoneNumber) {
    await sendSms({ recipientPhone: ownerUser.phoneNumber, otp, env });
    deliveredChannel = 'sms';
    maskedRecipient = maskPhoneNumber(ownerUser.phoneNumber);
  } else if (ownerUser.email) {
    await sendEmail({
      recipientEmail: ownerUser.email,
      otp,
      venueName: recCase.handoverPlan?.venueName,
      env,
    });
    deliveredChannel = 'email';
    maskedRecipient = maskEmailAddress(ownerUser.email);
  } else {
    throw new ServerHttpError(
      409,
      'CONFLICT',
      'Item owner does not have a verified email or phone number on file for OTP delivery.',
    );
  }

  const nowIso = new Date(nowMs).toISOString();
  const expiresAtMs = nowMs + OTP_EXPIRY_MS;
  const resendAvailableAtMs = nowMs + OTP_RESEND_COOLDOWN_MS;

  const storedRecord = {
    caseId: parsed.data.caseId,
    finderUid: recCase.finderUid,
    claimantUid: recCase.claimantUid,
    channel: deliveredChannel,
    maskedRecipient,
    salt,
    otpHashHex: hashHex,
    requestedAt: nowIso,
    expiresAtMs,
    resendAvailableAtMs,
    attemptsUsed: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    usedAt: null,
    status: 'otp_sent',
  };

  const publicOtpSummary = {
    status: 'otp_sent',
    channel: deliveredChannel,
    maskedRecipient,
    requestedAt: nowIso,
    expiresAt: new Date(expiresAtMs).toISOString(),
    resendAvailableAt: new Date(resendAvailableAtMs).toISOString(),
    attemptsUsed: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
  };

  const txOutcome = await db.runTransaction(async (tx) => {
    const freshOtp = await tx.get(otpRef);
    if (freshOtp.exists) {
      const data = freshOtp.data();
      if (data.usedAt || nowMs < data.resendAvailableAtMs) {
        return { ok: false };
      }
    }

    tx.set(otpRef, storedRecord);
    tx.update(caseRef, {
      handoverOtp: publicOtpSummary,
      updatedAt: nowIso,
      timeline: arrayUnion({
        id: `tl_otp_${nowMs.toString(36)}`,
        actorUid: uid,
        actorRole: 'Finder',
        action: 'Handover OTP Sent',
        detail: `Single-use 6-digit handover OTP sent to owner (${maskedRecipient}).`,
        timestamp: nowIso,
      }),
    });
    return { ok: true };
  });

  if (!txOutcome.ok) {
    throw new ServerHttpError(429, 'RATE_LIMITED', 'Duplicate or premature OTP request rejected.');
  }

  await db.collection('notifications').add({
    recipientUid: recCase.claimantUid,
    type: 'handover_scheduled',
    title: 'Safe Handover OTP Sent',
    message: `Check your ${deliveredChannel} (${maskedRecipient}) for your 6-digit handover code. Share it only in person.`,
    linkTo: `/recovery/${parsed.data.caseId}`,
    read: false,
    createdAt: nowIso,
  });

  await db.collection('auditLogs').add({
    actorUid: uid,
    action: 'initiate_handover_otp',
    targetType: 'recovery_case',
    targetId: parsed.data.caseId,
    metadata: { channel: deliveredChannel },
    createdAt: nowIso,
  });

  const updated = await caseRef.get();
  return { id: updated.id, ...updated.data() };
}

export async function verifyHandoverOtp({
  db,
  uid,
  body,
  env = process.env,
  nowMs = Date.now(),
  arrayUnion = (val) => FieldValue.arrayUnion(val),
}) {
  const otpSecret = requireOtpHashSecret(env);

  const parsed = verifySchema.safeParse(body);
  if (!parsed.success) {
    throw new ServerHttpError(
      400,
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Enter a valid 6-digit numeric OTP.',
    );
  }

  await enforceRateLimit(db, uid, 'handover_otp_verify', 15, 60_000, nowMs);

  const caseRef = db.collection('recoveryCases').doc(parsed.data.caseId);
  const otpRef = db.collection('handoverOtps').doc(parsed.data.caseId);
  const nowIso = new Date(nowMs).toISOString();

  // Never throw inside runTransaction after writing attempt counters/status,
  // otherwise Firestore rolls back the counter increment!
  const outcome = await db.runTransaction(async (tx) => {
    const [caseSnap, otpSnap] = await Promise.all([tx.get(caseRef), tx.get(otpRef)]);
    if (!caseSnap.exists) {
      return {
        ok: false,
        httpStatus: 404,
        code: 'NOT_FOUND',
        message: 'Recovery case not found.',
      };
    }

    const recCase = caseSnap.data();
    if (recCase.finderUid !== uid) {
      return {
        ok: false,
        httpStatus: 403,
        code: 'FORBIDDEN',
        message: 'Only the item finder can verify the handover OTP.',
      };
    }

    if (recCase.status === 'recovered') {
      return {
        ok: false,
        httpStatus: 409,
        code: 'CONFLICT',
        message: 'Handover is already completed.',
      };
    }

    if (!otpSnap.exists) {
      return {
        ok: false,
        httpStatus: 409,
        code: 'CONFLICT',
        message: 'No active handover OTP exists. Initiate handover first.',
      };
    }

    const otpDoc = otpSnap.data();
    if (otpDoc.usedAt || otpDoc.status === 'handover_completed') {
      return {
        ok: false,
        httpStatus: 409,
        code: 'CONFLICT',
        message: 'This OTP has already been used.',
      };
    }

    if (nowMs > otpDoc.expiresAtMs) {
      tx.update(otpRef, { status: 'request_expired' });
      tx.update(caseRef, {
        'handoverOtp.status': 'request_expired',
        updatedAt: nowIso,
      });
      return {
        ok: false,
        httpStatus: 408,
        code: 'TIMEOUT',
        message: 'OTP has expired after 5 minutes. Request a new handover OTP.',
      };
    }

    if (otpDoc.attemptsUsed >= otpDoc.maxAttempts) {
      tx.update(otpRef, { status: 'verification_failed' });
      tx.update(caseRef, {
        'handoverOtp.status': 'verification_failed',
        updatedAt: nowIso,
      });
      return {
        ok: false,
        httpStatus: 429,
        code: 'RATE_LIMITED',
        message: 'Maximum 5 incorrect OTP attempts exceeded. Request a new OTP.',
      };
    }

    const isValid = verifyOtpConstantTime(
      parsed.data.otp,
      otpDoc.salt,
      otpDoc.otpHashHex,
      otpSecret,
    );

    if (!isValid) {
      const nextAttempts = otpDoc.attemptsUsed + 1;
      const exceeded = nextAttempts >= otpDoc.maxAttempts;
      const nextStatus = exceeded ? 'verification_failed' : 'verification_pending';
      const remaining = Math.max(0, otpDoc.maxAttempts - nextAttempts);

      tx.update(otpRef, {
        attemptsUsed: nextAttempts,
        status: nextStatus,
      });
      tx.update(caseRef, {
        'handoverOtp.attemptsUsed': nextAttempts,
        'handoverOtp.status': nextStatus,
        updatedAt: nowIso,
      });

      return {
        ok: false,
        httpStatus: exceeded ? 429 : 400,
        code: exceeded ? 'RATE_LIMITED' : 'VALIDATION_ERROR',
        message: exceeded
          ? 'Maximum 5 incorrect OTP attempts exceeded. Request a new OTP.'
          : `Invalid OTP code. ${remaining} attempt(s) remaining.`,
      };
    }

    tx.update(otpRef, {
      usedAt: nowIso,
      status: 'handover_completed',
    });
    tx.update(caseRef, {
      status: 'recovered',
      handoverCompletedAt: nowIso,
      'handoverOtp.status': 'handover_completed',
      'handoverOtp.completedAt': nowIso,
      updatedAt: nowIso,
      timeline: arrayUnion({
        id: `tl_done_${nowMs.toString(36)}`,
        actorUid: uid,
        actorRole: 'Finder',
        action: 'Handover Completed via OTP',
        detail: 'Single-use 6-digit handover OTP verified. Item marked recovered.',
        timestamp: nowIso,
      }),
    });
    tx.update(db.collection('reports').doc(recCase.lostReportId), {
      status: 'recovered',
      updatedAt: nowIso,
    });
    tx.update(db.collection('reports').doc(recCase.foundReportId), {
      status: 'recovered',
      updatedAt: nowIso,
    });

    return { ok: true, claimantUid: recCase.claimantUid };
  });

  if (!outcome.ok) {
    throw new ServerHttpError(outcome.httpStatus, outcome.code, outcome.message);
  }

  await db.collection('notifications').add({
    recipientUid: outcome.claimantUid,
    type: 'item_recovered',
    title: 'Handover Completed via OTP!',
    message: 'Your item handover was verified and your recovery case is now closed.',
    linkTo: `/recovery/${parsed.data.caseId}`,
    read: false,
    createdAt: nowIso,
  });

  await db.collection('auditLogs').add({
    actorUid: uid,
    action: 'verify_handover_otp',
    targetType: 'recovery_case',
    targetId: parsed.data.caseId,
    metadata: { completedAt: nowIso },
    createdAt: nowIso,
  });

  const updated = await caseRef.get();
  return { id: updated.id, ...updated.data() };
}
