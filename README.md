# FINDORA â€” AI-Powered Lost & Found Detective

**Tagline:** *Lost Something? Let AI Bring It Back.*

FINDORA is a privacy-first, accessible, full-stack Lost & Found recovery platform engineered around the complete recovery lifecycle:

**Report â†’ Analyze â†’ Match â†’ Verify â†’ Connect â†’ Recover**

---

## Key Capabilities

- **Lost & Found Reporting:** Guided reporting with image validation (JPEG/PNG/WebP, â‰¤ 5 MB), automated PII redaction (phone numbers, emails, street addresses), and ~400m coordinate fuzzing for public safety.
- **AI Extraction & Natural-Language Search:** Server-side Google Gemini integration (`functions/src/gemini.ts`) with Zod-validated structured JSON outputs, image hash caching, and deterministic local fallback.
- **5-Stage Explainable Matching Engine:**
  1. Category compatibility filter
  2. Date window & haversine radius filter
  3. Semantic description, brand, color & distinctive clue comparison
  4. Cached visual feature tag comparison
  5. Explainable ranked candidates showing **heuristic score (0â€“100)**, supporting evidence, contradictions, missing attributes, and multi-agent task traces.
- **Private Ownership Verification Vault:** Verification questions and expected hints are stored separately (`private_secrets/vault`), never exposed publicly, and AI similarity is never treated as proof of ownership.
- **Protected Recovery Coordination:** Private participant-only chat, staffed public desk handover planning, timeline tracking, safety warnings, and recovery completion.
- **WCAG 2.2 AA-Conscious Accessibility:** Skip links, semantic landmarks, accessible Radix dialogs, keyboard navigation, ARIA live notifications, tabular map alternative, and `prefers-reduced-motion` support.

---

## Architecture & Dependency Separation

Both **Demo Sandbox Mode** (`VITE_USE_FIREBASE=false`) and **Production Firebase Mode** (`VITE_USE_FIREBASE=true`) share the exact same business logic, validation schemas, privacy helpers, and service interfaces defined in `src/services/interfaces/index.ts`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for full details on directory structure, security boundaries, and Google services integration.

---

## Quick Start (Local Demo Mode)

```bash
npm install
npm run dev
```

Demo quick-login accounts on `/auth`:
- **Maya (Owner):** `maya.student@findora.demo`
- **Alex (Finder):** `alex.finder@findora.demo`
- **Jordan (Coordinator/Admin):** `admin.coordinator@findora.demo`

---

## Production Firebase & Google Gemini Setup

1. Copy `.env.example` to `.env` and populate your public Firebase Web App config (`LostAndFoundMap` uses free OpenStreetMap tiles via Leaflet with no Maps API key or billing required).
2. **Never** put `GEMINI_API_KEY` in `.env` or any `VITE_*` variable.
3. Configure Cloud Functions secrets and deploy:
   ```bash
   cd functions && npm install && npm run build
   firebase functions:secrets:set GEMINI_API_KEY
   firebase deploy --only firestore:rules,firestore:indexes,storage,functions,hosting
   ```
4. **Optional Email / Push Notifications:** In-app match notifications are active out of the box via Firestore `notifications` (with an unread counter on the header bell). To add email or FCM push notifications, extend the `findAndExplainMatches` Cloud Function in `functions/src/index.ts` using Firebase Cloud Messaging (`admin.messaging()`) or the Firebase Trigger Email extension.

---

## Deploying to Render (Web Service)

FINDORA includes [render.yaml](render.yaml) and [server.mjs](server.mjs), which binds to `0.0.0.0` using Render's `PORT` environment variable and serves `dist/` with SPA fallback and `/health` health checks (no Python `requirements.txt` needed; Node dependencies are defined in `package.json` + `package-lock.json`).

1. Push your repository to GitHub/GitLab (`.env` and `functions/.env` are gitignored).
2. In Render Dashboard, choose **New + â†’ Web Service** (or **New + â†’ Blueprint** to auto-import `render.yaml`).
3. Configure:
   - **Runtime:** `Node`
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/health`
4. Add environment variables in Render (`Environment` tab):
   - Demo mode: `VITE_USE_FIREBASE=false`
   - Live Firebase Auth + Firestore mode: `VITE_USE_FIREBASE=true`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` (and optional `VITE_FIREBASE_RECAPTCHA_SITE_KEY`).
   - Never add `GEMINI_API_KEY` to frontend `VITE_*` variables; deploy Cloud Functions secrets via Firebase CLI.
5. Add your Render domain (`<your-service>.onrender.com`) to **Firebase Console â†’ Authentication â†’ Settings â†’ Authorized domains** so Google OAuth and email links work.

---

## Quality, Security & Testing Commands

```bash
npm run typecheck       # Strict TypeScript check (no any)
npm run lint            # ESLint + jsx-a11y + React Hooks checks
npm run format:check    # Prettier formatting check
npm run test:coverage   # Vitest unit & integration suite with coverage
npm run test:e2e        # Playwright end-to-end workflows A-D
npm run build           # Production Vite bundle
```
# FINDORA
FINDORA is a smart Lost &amp; Found app that helps users locate lost belongings through live location, nearby reports, and intelligent matching. Find lost items faster and reconnect them with their rightful owners. Lost Today, Found Tomorrow!
