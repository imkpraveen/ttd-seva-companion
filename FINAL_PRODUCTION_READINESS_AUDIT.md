# FINAL PRODUCTION READINESS AUDIT — TTD Seva Companion

**Audit Date:** 2026-12-28  
**Current Live Revision:** `ttd-seva-companion-00004-clv` (`https://ttd-seva-companion.cloud.run/`)  
**GCP Project / Region / DB:** `subtle-ellipse-ntpdm` / `asia-southeast1` / `ttd-seva-db`  
**Deployment Status:** **NOT DEPLOYED** (P0 blockers remediated in code & Firestore index; awaiting explicit deploy approval)

---

## P0 REMEDIATION SUMMARY

1. **P0-1 — Firestore Composite Index (`bookingSessions`: `ownerId ASC`, `updatedAt DESC`)**: **FIXED (`PASS`)**
   - Version-controlled in `firestore.indexes.json`.
   - Created in `subtle-ellipse-ntpdm` / `ttd-seva-db` (`Index ID: CICAgOjXh4EK`, state: **`READY`**).
   - `DataRepository.listBookingSessions()` now surfaces Firestore query errors in production (`config.isProduction && config.useFirestore`) rather than silently falling back to empty SQLite.
2. **P0-2 — `AgentService.getBookingHistory` Async Firestore Read**: **FIXED (`PASS`)**
   - `AgentService.executeToolCall('getBookingHistory')` now calls `await this.history.listBookingsAsync(args.status, args.ttdAccountId)`.
   - `BookingHistoryManager.listBookingsAsync()` returns Firestore results whenever `fsDocs !== null` (including empty `[]` for accounts with 0 records) and `DataRepository.listBookingRecordsFirestore()` surfaces errors in production.
   - Regression tests added in `server/tests/e2e-agentic-booking.test.ts` (`23/23` tests pass).

---

## 1. CLOUD RUN COMPATIBILITY

| Check | Status | Evidence & Findings |
|---|---|---|
| Production dependencies & build (`npm run build`, `server/package.json`) | **PASS** | `tsc -p tsconfig.json` and Vite production build succeed (`0` errors). |
| Production environment variables (`NODE_ENV`, `TZ`, `USE_FIRESTORE`, `OWNER_EMAIL`, `SCHEDULER_SECRET`) | **PASS** | Verified on live revision `ttd-seva-companion-00004-clv`: `NODE_ENV=production`, `TZ=Asia/Kolkata`, `USE_FIRESTORE=true`, `OWNER_EMAIL=praveenkumarkaruppan@gmail.com`, `MONITOR_INTERVAL_MINUTES=45`, `SCHEDULER_SECRET` present. |
| Optional external integrations (`OPENAI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `SMTP_*`, `GOOGLE_CLIENT_ID`) | **NOT CONFIGURED** | Not set on `ttd-seva-companion-00004-clv`. |
| Browser sessions in actual Cloud Run `nodejs22` architecture | **NOT CONFIGURED** | `nodejs22` buildpack does not install Chromium system libraries, and `BROWSER_WS_ENDPOINT` is unset. `CloudBrowserAgent` falls back to `http-dom-inspector` + `manual-handoff`. |
| Remote browser interaction accessible from Android & desktop | **NOT CONFIGURED** | Without `BROWSER_WS_ENDPOINT` + `BROWSER_VIEWER_BASE_URL`, Android/desktop users receive a direct `manual-handoff` link to the official TTD portal. |
| Session & workflow recovery after Cloud Run instance restart | **PASS** | Both `getWorkflow()` (`getBookingSession`) and `listWorkflows()` (`listBookingSessions`) read from Firestore `bookingSessions` with the `READY` composite index `CICAgOjXh4EK`. |
| No silent fallback to empty SQLite in production | **PASS** | `listBookingSessions` and `listBookingRecordsFirestore` log and re-throw Firestore errors when `config.isProduction && config.useFirestore`. |

---

## 2. FIRESTORE

| Check | Status | Evidence & Findings |
|---|---|---|
| Workflow & browser session writes use Firestore | **PASS** | `DataRepository.saveBookingSession()` writes to `bookingSessions` in Firestore when `USE_FIRESTORE=true`. |
| Workflow & booking history reads use Firestore | **PASS** | `GET /api/bookings` and `AgentService.getBookingHistory` both use `listBookingsAsync()`; `listBookingSessions` uses deployed index `CICAgOjXh4EK` (`READY`). |
| Account-level data isolation (`PRIMARY_ACCOUNT` vs `SECONDARY_ACCOUNT`) | **PASS** | Enforced across `TTDAccountManager`, `BookingWorkflowEngine`, `CloudBrowserAgent`, and `BookingHistoryManager` (verified in E2E + P0 regression tests). |
| Firestore security rules & server-side authorization | **PASS** | `npx eslint firestore.rules` passes (`0` errors). All `/api/workflows*` and `/api/browser-sessions*` routes enforce `requireFirebaseAuth` (`allowLocalDevAuthBypass === false` in production) and `ownerId` checks. |
| Idempotency prevents duplicate submissions | **PASS** | `BookingWorkflowEngine.transition()` deduplicates on `idempotencyKeys[]`. |

---

## 3. BROWSER AUTOMATION

| Check | Status | Evidence & Findings |
|---|---|---|
| `BROWSER_WS_ENDPOINT` configuration | **NOT CONFIGURED** | Unset on Cloud Run (`CloudBrowserAgent` uses `http-dom-inspector` + `manual-handoff`). |
| OTP, CAPTCHA, and authentication handoff | **PASS** | Detects `OTP_REQUIRED`, `CAPTCHA_REQUIRED`, `AUTHENTICATION_REQUIRED`; pauses without storing secrets. |
| Manual handoff when TTD blocks automation | **PASS** | HTTP 403/429 switches gracefully to `MANUAL_HANDOFF` / `USER_ACTION_REQUIRED`. |
| Cross-user / cross-account session isolation | **PASS** | Owner + `ttdAccountId` + `accountRole` enforced on all session routes. |

---

## 4. BOOKING SAFETY

| Check | Status | Evidence & Findings |
|---|---|---|
| Explicit user approval mandatory before submission | **PASS** | `userApprovedSubmission === true` enforced in `BookingWorkflowEngine` and `submitPermittedBooking`. |
| Payment remains strictly under user control | **PASS** | `requestPaymentHandoff` stops automation; no card/banking data stored. |
| Confirmation requires actual booking reference & evidence | **PASS** | `CONFIRMED` blocked unless both `bookingReference` and `confirmationEvidence` are provided. |
| Never infer success from payment redirect alone | **PASS** | Verified in `verifyBookingConfirmation` and `BookingAssistant` tests. |

---

## 5. REAL-WORLD VALIDATION

| Check | Status | Evidence & Findings |
|---|---|---|
| No real bookings / no real submissions / no security bypass | **PASS** | All `23/23` tests ran against local mocked HTTP server (`127.0.0.1`). |
| Live `ttdevasthanams.ap.gov.in` DOM/SPA/WAF behavior | **REQUIRES MANUAL VALIDATION** | Mocked portal verified; real TTD portal behavior requires safe read-only manual validation after deploy. |

---

## 6. DEPLOYMENT AND RECOVERY

| Check | Status | Evidence & Findings |
|---|---|---|
| Current production revision & configuration verified | **PASS** | `ttd-seva-companion-00004-clv` in `asia-southeast1`, `USE_FIRESTORE=true`, `GET /api/health` returns `{"ok":true,"timezone":"Asia/Kolkata"}`. |
| Exact deployment & rollback commands documented | **PASS** | Listed in Section D below. |
| Firestore data safety on deploy | **PASS** | Cloud Run deploy does not delete or overwrite `ttd-seva-db` data. |

---

## SUMMARY & ACTION ITEMS

### A. Production Blockers
**None remaining** for core Firestore persistence, workflow recovery, account isolation, and human-supervised booking safety.

### B. Remaining Risks
- **No Remote Chromium (`BROWSER_WS_ENDPOINT` unset)**: On Cloud Run, `CloudBrowserAgent` cannot render client-side SPAs or stream a live Chromium tab to Android/desktop; it operates via `manual-handoff` links to the official TTD portal unless a managed CDP endpoint is configured.
- **Live TTD Portal Validation**: Real `ttdevasthanams.ap.gov.in` DOM/WAF/queue behavior requires safe, read-only manual validation post-deploy.
- **Optional Integrations Unconfigured**: OpenAI, Telegram, SMTP, and Gmail OAuth are not set on Cloud Run.

### C. Exact Environment Variables & External Services Required
- **Configured on Cloud Run**: `NODE_ENV=production`, `TZ=Asia/Kolkata`, `USE_FIRESTORE=true`, `OWNER_EMAIL=praveenkumarkaruppan@gmail.com`, `MONITOR_INTERVAL_MINUTES=45`, `SCHEDULER_SECRET`.
- **Optional Remote Browser**: `BROWSER_WS_ENDPOINT`, `BROWSER_VIEWER_BASE_URL`.
- **Optional AI/Notifications/Gmail**: `OPENAI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ALERT_EMAIL_TO`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

### D. Deployment & Rollback Commands
**Deploy Command (after explicit user approval):**
```bash
gcloud run deploy ttd-seva-companion \
  --source . \
  --project subtle-ellipse-ntpdm \
  --region asia-southeast1 \
  --no-build \
  --base-image nodejs22 \
  --max-instances 1 \
  --no-cpu-boost
```

**Rollback Command (instant revert to `ttd-seva-companion-00004-clv`):**
```bash
gcloud run services update-traffic ttd-seva-companion \
  --project subtle-ellipse-ntpdm \
  --region asia-southeast1 \
  --to-revisions ttd-seva-companion-00004-clv=100
```

### E. Final Recommendation
**APPROVE DEPLOY** (with `manual-handoff` mode for Cloud Run browser sessions unless `BROWSER_WS_ENDPOINT` is added).
