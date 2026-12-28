# Remote Browser Implementation Report — TTD Seva Companion

**Date:** 2026-12-28  
**Architecture:** Option B (Cloud Run + Managed Remote Browser / CDP Service)  
**Deployment Status:** **NOT DEPLOYED** (Committed & pushed to `main`; awaiting Cloud Run deploy approval and Browserbase credentials)

---

## 1. Selected Provider & Reasons
- **Selected Provider:** **Browserbase** (via replaceable `RemoteBrowserProvider` interface in `server/src/modules/RemoteBrowserProvider.ts`, with `GenericCdpRemoteBrowserProvider` fallback).
- **Reasons:**
  1. Native Playwright `chromium.connectOverCDP(connectUrl)` support without local Chromium binaries.
  2. **Contexts API (`POST /v1/contexts`)** provides strict per-account persistent cookie/storage isolation for `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT`.
  3. **Live View API (`GET /v1/sessions/{id}/debug`)** returns `debuggerFullscreenUrl`, which renders interactively in Android Chrome and desktop browsers.
  4. Zero VM/Xvfb/noVNC operational overhead for a single-owner personal app.

## 2. Actual Pricing & Configuration
*(From Browserbase public pricing documentation)*
- **Free Plan:** `$0/mo` (for exploration/prototyping)
- **Developer Plan:** `$20/mo` (~₹1,700/mo at ₹85/USD), includes 100 browser hours/mo (then `$0.12/hr`), 25 concurrent browsers, 7-day retention.
- **Startup Plan:** `$99/mo` (500 browser hours included, then `$0.10/hr`).

## 3. Required Environment Variables
- **Required for Browserbase Live View:**
  - `BROWSERBASE_API_KEY` (server-side only; passed via `X-BB-API-Key` header)
  - `BROWSERBASE_PROJECT_ID`
- **Optional Generic CDP Fallback:**
  - `BROWSER_WS_ENDPOINT`
  - `BROWSER_VIEWER_BASE_URL`
- **Already Configured on Cloud Run:** `NODE_ENV=production`, `TZ=Asia/Kolkata`, `USE_FIRESTORE=true`, `OWNER_EMAIL=praveenkumarkaruppan@gmail.com`, `MONITOR_INTERVAL_MINUTES=45`, `SCHEDULER_SECRET`.

## 4. Security Design
- **Firebase Auth & Ownership:** `GET /api/browser-sessions/:id`, `GET /api/browser-sessions/:id/live-view`, and `POST /api/browser-sessions/:id/reconnect` enforce `requireFirebaseAuth` and verify `session.ownerId === req.user.uid`.
- **Zero Secret Persistence:** Raw `wsEndpoint` URLs and `BROWSERBASE_API_KEY` are never stored in Firestore or returned to frontend JavaScript.
- **Short-Lived Live View:** `liveViewUrl` is fetched on demand (5-minute TTL) and never persisted in `CloudBrowserSession`.
- **Two-Account Isolation:** `CloudBrowserAgent` creates distinct `contextId`s keyed by `(ownerId, ttdAccountId)` so `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT` cookies never mix.
- **Log Redaction:** `redactSensitiveUrl()` strips `apiKey`, `token`, `key`, and `secret` query parameters from error logs.

## 5. Test Results
- **Automated Mocked-Provider & E2E Tests (`npm test`):** **24/24 tests passed**, including `server/tests/remote-browser-provider.test.ts`:
  - Remote session creation & `playwright-remote-cdp` mode
  - Per-account `contextId` isolation & zero `wsEndpoint` persistence
  - OTP/CAPTCHA pause & resume via CDP
  - Owner-only Live View authorization (non-owner rejected with `Unauthorized`)
  - Cloud Run restart recovery & `reconnectSession()` CDP reconnection
  - Expired remote session detection (`TIMED_OUT` -> `EXPIRED`)
  - Provider outage graceful fallback (`MANUAL_HANDOFF`)
  - Booking approval safeguard (`BOOKING_SUBMITTED` blocked without `userApprovedSubmission`)
- **Android Live-View Test Results:** **NOT TESTED ON LIVE DEVICE YET** (responsive `<iframe>` layout built and TypeScript/Vite-compiled; requires `BROWSERBASE_API_KEY` + `BROWSERBASE_PROJECT_ID` on Cloud Run to test live Android Chrome interaction).
- **Desktop Live-View Test Results:** **NOT TESTED AGAINST LIVE BROWSERBASE YET** (requires `BROWSERBASE_API_KEY` + `BROWSERBASE_PROJECT_ID` on Cloud Run).
- **Session Recovery Test Results:** **PASS** (verified against mocked `RemoteBrowserProvider` + `DataRepository` restart simulation).

## 6. Remaining Limitations & Deployment Prerequisites
1. **Browserbase Credentials Needed:** Add `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` to Cloud Run env vars before deploying Live View.
2. **Live TTD Portal Validation:** Safe read-only validation on `ttdevasthanams.ap.gov.in` is still required after deployment to confirm how TTD's SPA/WAF behaves with Browserbase IPs (with `MANUAL_HANDOFF` ready as fallback).
3. **No Real Bookings Performed:** Zero real TTD bookings or payments were attempted during implementation or testing.
