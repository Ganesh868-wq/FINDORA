import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServer } from '../../server.mjs';
import { requireOtpHashSecret } from '../../server/handoverOtpService.mjs';

type DocMap = Map<string, Record<string, unknown>>;

function cloneDoc(data: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
}

function createFakeFirestore(initial?: Record<string, Record<string, Record<string, unknown>>>) {
  const collections = new Map<string, DocMap>();

  const getCol = (name: string): DocMap => {
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  };

  if (initial) {
    for (const [colName, docs] of Object.entries(initial)) {
      const col = getCol(colName);
      for (const [id, data] of Object.entries(docs)) {
        col.set(id, cloneDoc(data));
      }
    }
  }

  const applyDotUpdates = (
    target: Record<string, unknown>,
    updates: Record<string, unknown>,
  ): Record<string, unknown> => {
    const next = cloneDoc(target);
    for (const [key, value] of Object.entries(updates)) {
      if (value && typeof value === 'object' && '__arrayUnion' in value) {
        const existingArr: unknown[] = Array.isArray(next[key]) ? next[key] : [];
        next[key] = [...existingArr, value.__arrayUnion];
        continue;
      }
      if (key.includes('.')) {
        const [parentKey, childKey] = key.split('.');
        if (parentKey && childKey) {
          const parentObj =
            next[parentKey] && typeof next[parentKey] === 'object'
              ? { ...(next[parentKey] as Record<string, unknown>) }
              : {};
          parentObj[childKey] = value;
          next[parentKey] = parentObj;
        }
      } else {
        next[key] = value;
      }
    }
    return next;
  };

  const makeDocRef = (colName: string, id: string) => ({
    colName,
    id,
    async get() {
      const data = getCol(colName).get(id);
      return {
        id,
        exists: Boolean(data),
        data: () => (data ? cloneDoc(data) : undefined),
      };
    },
  });

  const db = {
    collection(colName: string) {
      return {
        doc(id: string) {
          return makeDocRef(colName, id);
        },
        async add(data: Record<string, unknown>) {
          const autoId = `auto_${getCol(colName).size + 1}`;
          getCol(colName).set(autoId, cloneDoc(data));
          return { id: autoId };
        },
      };
    },
    async runTransaction<T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<{
          id: string;
          exists: boolean;
          data: () => Record<string, unknown> | undefined;
        }>;
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => void;
        update: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => void;
      }) => Promise<T>,
    ): Promise<T> {
      const stagedWrites: Array<() => void> = [];
      const tx = {
        get: (ref: ReturnType<typeof makeDocRef>) => ref.get(),
        set: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => {
          stagedWrites.push(() => {
            getCol(ref.colName).set(ref.id, cloneDoc(data));
          });
        },
        update: (ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) => {
          stagedWrites.push(() => {
            const existing = getCol(ref.colName).get(ref.id) ?? {};
            getCol(ref.colName).set(ref.id, applyDotUpdates(existing, data));
          });
        },
      };
      const res = await fn(tx);
      for (const write of stagedWrites) write();
      return res;
    },
    _dump(colName: string) {
      return Object.fromEntries(getCol(colName).entries());
    },
  };

  return db;
}

async function startTestServer(deps: Parameters<typeof createAppServer>[0]) {
  const server = createAppServer(deps);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Render Node.js Server Handover OTP API', () => {
  const closers: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (closers.length > 0) {
      const close = closers.pop();
      if (close) await close();
    }
    vi.restoreAllMocks();
  });

  function makeSeededDb() {
    return createFakeFirestore({
      recoveryCases: {
        case_1: {
          id: 'case_1',
          finderUid: 'finder_alex',
          claimantUid: 'owner_maya',
          lostReportId: 'lost_1',
          foundReportId: 'found_1',
          status: 'verification_approved',
          handoverPlan: { venueName: 'Campus Library Desk' },
          timeline: [],
        },
      },
      reports: {
        lost_1: { status: 'verification_pending' },
        found_1: { status: 'verification_pending' },
      },
    });
  }

  it('requires OTP_HASH_SECRET and never falls back to an empty pepper', async () => {
    expect(() => requireOtpHashSecret({})).toThrow(/OTP_HASH_SECRET/i);
    expect(() => requireOtpHashSecret({ OTP_HASH_SECRET: '   ' })).toThrow(/OTP_HASH_SECRET/i);

    const db = makeSeededDb();
    const srv = await startTestServer({
      env: { ALLOWED_ORIGIN: 'https://findora-73um.onrender.com' },
      getAdmin: () => ({ auth: {}, db }),
    });
    closers.push(srv.close);

    const res = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-finder-token',
      },
      body: JSON.stringify({ caseId: 'case_1', channel: 'email' }),
    });
    expect(res.status).toBe(503);
    const json = (await res.json()) as { error?: { message?: string } };
    expect(json.error?.message).toMatch(/OTP_HASH_SECRET/i);
  });

  it('preserves /health, enforces CORS origin restrictions, and rejects missing/revoked Firebase tokens', async () => {
    const db = makeSeededDb();
    const verifyIdToken = vi.fn(async (token: string, checkRevoked: boolean) => {
      if (!checkRevoked) throw new Error('Must check revoked tokens');
      if (token === 'revoked-token') throw new Error('auth/id-token-revoked');
      return { uid: 'finder_alex' };
    });

    const srv = await startTestServer({
      env: {
        NODE_ENV: 'production',
        OTP_HASH_SECRET: 'test-super-secret-pepper-value-32chars',
        ALLOWED_ORIGIN: 'https://findora-73um.onrender.com',
      },
      getAdmin: () => ({ auth: { verifyIdToken, getUser: vi.fn() }, db }),
    });
    closers.push(srv.close);

    const health = await fetch(`${srv.baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: 'ok', service: 'findora' });

    // Untrusted Origin rejected
    const badCors = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-token',
      },
      body: JSON.stringify({ caseId: 'case_1' }),
    });
    expect(badCors.status).toBe(403);

    // Revoked token rejected with 401
    const revoked = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        Origin: 'https://findora-73um.onrender.com',
        'Content-Type': 'application/json',
        Authorization: 'Bearer revoked-token',
      },
      body: JSON.stringify({ caseId: 'case_1', uid: 'spoofed_uid' }),
    });
    expect(revoked.status).toBe(401);
    expect(revoked.headers.get('access-control-allow-origin')).toBe(
      'https://findora-73um.onrender.com',
    );
    expect(verifyIdToken).toHaveBeenCalledWith('revoked-token', true);
  });

  it('completes full OTP flow, ignores spoofed UID, commits failed attempt counts, enforces 60s cooldown, expiry, lockout & replay', async () => {
    let clockMs = Date.parse('2026-12-10T12:00:00.000Z');
    const db = makeSeededDb();
    let lastDeliveredOtp = '';

    const verifyIdToken = vi.fn(async (token: string) => {
      if (token === 'token-finder') return { uid: 'finder_alex' };
      if (token === 'token-owner') return { uid: 'owner_maya' };
      throw new Error('invalid');
    });

    const getUser = vi.fn(async () => ({
      email: 'maya.student@findora.demo',
      phoneNumber: '+14155550199',
    }));

    const srv = await startTestServer({
      env: {
        OTP_HASH_SECRET: 'test-super-secret-pepper-value-32chars',
        ALLOWED_ORIGIN: 'https://findora-73um.onrender.com',
      },
      nowMs: () => clockMs,
      getAdmin: () => ({ auth: { verifyIdToken, getUser }, db }),
      sendEmail: async ({ otp }) => {
        lastDeliveredOtp = otp;
      },
      arrayUnion: (val) => ({ __arrayUnion: val }),
    });
    closers.push(srv.close);

    // 1. Owner cannot initiate OTP even if spoofing finder uid in body
    const unauthorizedInit = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-owner',
      },
      body: JSON.stringify({ caseId: 'case_1', uid: 'finder_alex' }),
    });
    expect(unauthorizedInit.status).toBe(403);

    // 2. Finder initiates OTP
    const initRes = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-finder',
      },
      body: JSON.stringify({ caseId: 'case_1', channel: 'email' }),
    });
    expect(initRes.status).toBe(200);
    expect(lastDeliveredOtp).toMatch(/^\d{6}$/);

    // Verify stored OTP record never contains plaintext OTP
    const storedOtps = db._dump('handoverOtps');
    expect(JSON.stringify(storedOtps)).not.toContain(lastDeliveredOtp);

    // 3. Duplicate initiate within 60s blocked by cooldown
    clockMs += 10_000;
    const cooldownRes = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-finder',
      },
      body: JSON.stringify({ caseId: 'case_1', channel: 'email' }),
    });
    expect(cooldownRes.status).toBe(429);

    // 4. Wrong OTP commits incremented attemptsUsed in Firestore before returning 400
    const wrongOtp = lastDeliveredOtp === '000000' ? '999999' : '000000';
    const badVerify = await fetch(`${srv.baseUrl}/api/handover/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-finder',
      },
      body: JSON.stringify({ caseId: 'case_1', otp: wrongOtp }),
    });
    expect(badVerify.status).toBe(400);
    const otpAfter1Fail = db._dump('handoverOtps')['case_1'] as { attemptsUsed?: number };
    expect(otpAfter1Fail.attemptsUsed).toBe(1);

    // 5. Valid OTP completes handover & updates case + reports
    const okVerify = await fetch(`${srv.baseUrl}/api/handover/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-finder',
      },
      body: JSON.stringify({ caseId: 'case_1', otp: lastDeliveredOtp }),
    });
    expect(okVerify.status).toBe(200);
    const okJson = (await okVerify.json()) as {
      recoveryCase: { status: string; handoverCompletedAt?: string };
    };
    expect(okJson.recoveryCase.status).toBe('recovered');
    expect(okJson.recoveryCase.handoverCompletedAt).toBe(new Date(clockMs).toISOString());
    expect((db._dump('reports')['lost_1'] as { status: string }).status).toBe('recovered');

    // 6. Replay attempt is rejected with 409
    const replay = await fetch(`${srv.baseUrl}/api/handover/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-finder',
      },
      body: JSON.stringify({ caseId: 'case_1', otp: lastDeliveredOtp }),
    });
    expect(replay.status).toBe(409);
  });

  it('locks after 5 incorrect attempts and expires OTP after 5 minutes', async () => {
    let clockMs = Date.parse('2026-12-10T12:00:00.000Z');
    const db = makeSeededDb();
    let lastDeliveredOtp = '';

    const srv = await startTestServer({
      env: { OTP_HASH_SECRET: 'test-super-secret-pepper-value-32chars' },
      nowMs: () => clockMs,
      getAdmin: () => ({
        auth: {
          verifyIdToken: async () => ({ uid: 'finder_alex' }),
          getUser: async () => ({ email: 'maya.student@findora.demo' }),
        },
        db,
      }),
      sendEmail: async ({ otp }) => {
        lastDeliveredOtp = otp;
      },
      arrayUnion: (val) => ({ __arrayUnion: val }),
    });
    closers.push(srv.close);

    await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-finder' },
      body: JSON.stringify({ caseId: 'case_1' }),
    });

    const wrongOtp = lastDeliveredOtp === '111111' ? '222222' : '111111';
    for (let i = 0; i < 4; i += 1) {
      const res = await fetch(`${srv.baseUrl}/api/handover/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-finder' },
        body: JSON.stringify({ caseId: 'case_1', otp: wrongOtp }),
      });
      expect(res.status).toBe(400);
    }

    const fifth = await fetch(`${srv.baseUrl}/api/handover/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-finder' },
      body: JSON.stringify({ caseId: 'case_1', otp: wrongOtp }),
    });
    expect(fifth.status).toBe(429);
    expect((db._dump('handoverOtps')['case_1'] as { attemptsUsed: number }).attemptsUsed).toBe(5);

    // Resend after 61s then advance past 5 minutes to test expiration
    clockMs += 61_000;
    const resend = await fetch(`${srv.baseUrl}/api/handover/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-finder' },
      body: JSON.stringify({ caseId: 'case_1' }),
    });
    expect(resend.status).toBe(200);

    clockMs += 5 * 60 * 1000 + 1000;
    const expired = await fetch(`${srv.baseUrl}/api/handover/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token-finder' },
      body: JSON.stringify({ caseId: 'case_1', otp: lastDeliveredOtp }),
    });
    expect(expired.status).toBe(408);
    expect((db._dump('handoverOtps')['case_1'] as { status: string }).status).toBe(
      'request_expired',
    );
  });
});
