# FINDORA Architecture & Security Guide

## 1. Layered Folder Structure

```text
src/
├── config/          # Public env validation, categories, limits, match weights
├── types/           # Strict TypeScript domain models (zero any)
├── schemas/         # Zod validation schemas for forms, APIs, and AI JSON
├── utils/           # Privacy fuzzing/PII redaction, geo/date math, sanitization, errors
├── services/
│   ├── interfaces/  # Contracts: IAuthService, IReportRepository, IAIService, etc.
│   ├── matching/    # 5-stage deterministic + semantic + visual matching pipeline
│   ├── ai/          # Deterministic fallback & caching AI adapter
│   ├── demo/        # Deterministic local sandbox adapter + realistic fixtures
│   ├── firebase/    # Firebase Auth, Firestore, Storage, App Check & Functions adapter
│   └── container.ts # Dependency container switching Demo vs Firebase cleanly
├── contexts/        # ServicesProvider, AuthProvider, ToastProvider (ARIA live)
├── hooks/           # useDebounce, useReducedMotionPref
├── components/      # ui/, layout/, maps/, reports/, matching/, verification/, recovery/
└── pages/           # Lazy-loaded route views
functions/src/       # Firebase Cloud Functions v2 + @google/genai + rate limiting
tests/               # unit/, integration/, e2e/ (Playwright)
```

## 2. Security & Privacy Architecture

- **No Client-Side Secrets:** `GEMINI_API_KEY` is stored solely via `defineSecret('GEMINI_API_KEY')` in Cloud Functions.
- **Role & Ownership Enforcement:**
  - `firestore.rules` blocks client role escalation (`request.resource.data.role == 'user'` on creation, immutable afterward) and enforces owner-only updates.
  - Private verification answers live under `/reports/{reportId}/private_secrets/{secretId}` and are only readable by the report owner or server-side Cloud Functions/admins.
  - Admin/moderator actions check custom auth claims (`role == 'admin'` / `admin == true`) server-side.
- **Public Privacy Safeguards:**
  - `redactSensitivePII()` strips accidental phone numbers, emails, and street addresses.
  - `fuzzLocationForPublic()` snaps coordinates to a ~440m grid so exact private addresses are never exposed.
- **AI Abuse & Cost Controls:**
  - Cloud Functions enforce Firebase App Check (`enforceAppCheck: true`), per-user Firestore rate-limit buckets, Zod validation of AI outputs, and `imageHash` result caching to avoid duplicate Gemini requests.
