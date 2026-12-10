import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  getFirebaseAdminServices,
  initiateHandoverOtp,
  requireOtpHashSecret,
  ServerHttpError,
  verifyFirebaseBearerToken,
  verifyHandoverOtp,
} from './server/handoverOtpService.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, 'dist');
const HOST = '0.0.0.0';
const PORT = Number(process.env['PORT']) || 10000;
const MAX_JSON_BODY_BYTES = 16 * 1024;
const DEFAULT_ALLOWED_ORIGINS = ['https://findora-73um.onrender.com'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  setSecurityHeaders(res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sendFile(res, filePath, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  setSecurityHeaders(res);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  fs.createReadStream(filePath).pipe(res);
}

export function resolveAllowedOrigins(env = process.env) {
  const configured = typeof env['ALLOWED_ORIGIN'] === 'string' ? env['ALLOWED_ORIGIN'] : '';
  const list = configured
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  const origins = new Set(list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS);
  if (env['NODE_ENV'] !== 'production') {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:4173');
  }
  return origins;
}

async function readJsonBody(req) {
  const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new ServerHttpError(415, 'VALIDATION_ERROR', 'Content-Type must be application/json.');
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        settled = true;
        reject(new ServerHttpError(413, 'VALIDATION_ERROR', 'Request payload too large.'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new ServerHttpError(400, 'VALIDATION_ERROR', 'Malformed JSON request body.'));
      }
    });

    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(new ServerHttpError(400, 'VALIDATION_ERROR', 'Failed to read request body.'));
    });
  });
}

export function createAppServer(deps = {}) {
  const env = deps.env ?? process.env;
  const getAdmin = deps.getAdmin ?? (() => getFirebaseAdminServices(env));
  const initiateHandler = deps.initiateOtp ?? initiateHandoverOtp;
  const verifyHandler = deps.verifyOtp ?? verifyHandoverOtp;

  return http.createServer(async (req, res) => {
    const rawUrl = req.url ?? '/';
    let pathname = '/';
    try {
      pathname = decodeURIComponent(rawUrl.split('?')[0] ?? '/');
    } catch {
      sendJson(res, 400, { error: { code: 'VALIDATION_ERROR', message: 'Invalid URL path.' } });
      return;
    }

    if (pathname === '/health' || pathname === '/healthz') {
      sendJson(res, 200, { status: 'ok', service: 'findora' });
      return;
    }

    if (pathname === '/api/handover/initiate' || pathname === '/api/handover/verify') {
      const allowedOrigins = resolveAllowedOrigins(env);
      const origin = req.headers['origin'];
      const corsHeaders = {};

      if (typeof origin === 'string' && origin.length > 0) {
        if (!allowedOrigins.has(origin)) {
          sendJson(res, 403, {
            error: {
              code: 'FORBIDDEN',
              message: 'Cross-origin request rejected by FINDORA CORS policy.',
            },
          });
          return;
        }
        corsHeaders['Access-Control-Allow-Origin'] = origin;
        corsHeaders['Vary'] = 'Origin';
        corsHeaders['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
        corsHeaders['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
      }

      if (req.method === 'OPTIONS') {
        setSecurityHeaders(res);
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      if (req.method !== 'POST') {
        sendJson(
          res,
          405,
          { error: { code: 'VALIDATION_ERROR', message: 'Method not allowed. Use POST.' } },
          corsHeaders,
        );
        return;
      }

      try {
        requireOtpHashSecret(env);
        const { auth, db } = getAdmin();
        const uid = await verifyFirebaseBearerToken(auth, req.headers['authorization']);
        const body = await readJsonBody(req);

        const result =
          pathname === '/api/handover/initiate'
            ? await initiateHandler({
                db,
                auth,
                uid,
                body,
                env,
                ...(deps.nowMs ? { nowMs: deps.nowMs() } : {}),
                ...(deps.sendEmail ? { sendEmail: deps.sendEmail } : {}),
                ...(deps.sendSms ? { sendSms: deps.sendSms } : {}),
                ...(deps.arrayUnion ? { arrayUnion: deps.arrayUnion } : {}),
              })
            : await verifyHandler({
                db,
                uid,
                body,
                env,
                ...(deps.nowMs ? { nowMs: deps.nowMs() } : {}),
                ...(deps.arrayUnion ? { arrayUnion: deps.arrayUnion } : {}),
              });

        sendJson(res, 200, { recoveryCase: result }, corsHeaders);
      } catch (err) {
        if (err instanceof ServerHttpError) {
          sendJson(
            res,
            err.httpStatus,
            { error: { code: err.code, message: err.message } },
            corsHeaders,
          );
          return;
        }
        sendJson(
          res,
          500,
          {
            error: {
              code: 'UNKNOWN',
              message: 'Unexpected error while processing handover OTP request.',
            },
          },
          corsHeaders,
        );
      }
      return;
    }

    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const candidatePath = path.resolve(DIST_DIR, relativePath);

    // Prevent directory traversal outside dist/
    if (!candidatePath.startsWith(DIST_DIR)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
      const isHashedAsset = pathname.startsWith('/assets/');
      sendFile(
        res,
        candidatePath,
        isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      );
      return;
    }

    // SPA fallback for client-side React Router routes
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      sendFile(res, indexHtml, 'no-cache');
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Build output not found. Run npm run build first.');
  });
}

const isMainModule =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  if (!process.env['OTP_HASH_SECRET']?.trim()) {
    console.warn(
      'Notice: OTP_HASH_SECRET is not set. /api/handover/* routes will return 503 until configured.',
    );
  }
  const server = createAppServer();
  server.listen(PORT, HOST, () => {
    console.info(`FINDORA server listening on http://${HOST}:${PORT}`);
  });
}
