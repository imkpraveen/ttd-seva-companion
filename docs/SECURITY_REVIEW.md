# TTD Seva Companion — Security Review

## 1. Threat Model & Single-Owner Access Control
This is a **private personal agent**, not a public multi-tenant app.
- **Server-Side Authentication:** Every private endpoint verifies the Firebase ID token (`Authorization: Bearer <idToken>`) via `firebase-admin/auth`.
- **Single-Owner Allowlist:** `requireSingleOwner` checks `decoded.uid === OWNER_UID` (when `OWNER_UID` is configured) and `decoded.email === OWNER_EMAIL` (`praveenkumarkaruppan@gmail.com` by default) with `email_verified === true`. Any other authenticated Google user receives `403 Forbidden`.
- **Public vs. Private Route Matrix:**
  - `GET /api/health`: Public minimal liveness (`{ ok, timezone }`) — no internal metrics or PII.
  - `POST /api/internal/monitor/run`: Protected by `requireSchedulerAuth` (`X-Scheduler-Secret` or authenticated Cloud Scheduler identity).
  - All user & operational routes (`/api/services*`, `/api/releases*`, `/api/sources`, `/api/profiles*`, `/api/notifications*`, `/api/settings/*`, `/api/assistant*`, `/api/bookings*`, `/api/agent/*`, `/api/memory*`, `/api/system/health`): Protected by `requireFirebaseAuth` + single-owner check in production.

## 2. Network, Input & Data Protections
- **CORS:** Restricted to `ALLOWED_ORIGINS` (`https://ttd-seva-companion.cloud.run`, `https://ttd-seva-companion-27098236320.asia-southeast1.run.app`, and localhost in dev).
- **Rate Limiting:** Sliding-window rate limiter on `/api/*` (120 req/min general, 30 req/min on `/api/agent/*`).
- **Prohibited Data Guardrails:** Input validation and logger redaction block Aadhaar numbers (12 digits), TTD passwords, OTPs, CVVs, and payment card numbers.
- **Playwright / Portal Safety:** Never automates TTD login, OTP, CAPTCHA, queue bypassing, or payment submission.
- **PWA Cache Safety:** Service worker caches only static app-shell assets and explicitly bypasses `/api/*`, Firebase Auth endpoints, and Firestore requests.
