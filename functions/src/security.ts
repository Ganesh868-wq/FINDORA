import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import * as admin from 'firebase-admin';

export function requireAuth(request: CallableRequest): string {
  if (!request.auth?.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  return request.auth.uid;
}

export function requireAdminOrModerator(request: CallableRequest): string {
  const uid = requireAuth(request);
  const token = request.auth?.token;
  const isPrivileged =
    token?.['admin'] === true ||
    token?.['role'] === 'admin' ||
    token?.['role'] === 'moderator';

  if (!isPrivileged) {
    throw new HttpsError('permission-denied', 'Admin or moderator privileges are required.');
  }
  return uid;
}

export async function enforceRateLimit(
  db: admin.firestore.Firestore,
  uid: string,
  bucket: string,
  maxRequests: number,
  windowMs: number,
): Promise<void> {
  const ref = db.collection('rateLimits').doc(`${bucket}_${uid}`);
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as { count?: number; windowStart?: number } | undefined;
    const windowStart = data?.windowStart ?? now;
    const withinWindow = now - windowStart < windowMs;
    const currentCount = withinWindow ? (data?.count ?? 0) : 0;

    if (currentCount >= maxRequests) {
      throw new HttpsError(
        'resource-exhausted',
        'Rate limit exceeded for AI/verification requests. Please try again shortly.',
      );
    }

    tx.set(ref, {
      count: currentCount + 1,
      windowStart: withinWindow ? windowStart : now,
      updatedAt: new Date(now).toISOString(),
    });
  });
}

export function sanitizeServerText(value: string): string {
  return value
    .replace(/<[^>]*>?/gm, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
