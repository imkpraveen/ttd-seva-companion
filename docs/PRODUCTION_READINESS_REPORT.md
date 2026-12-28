# TTD Seva Companion — Production Deployment Readiness Report

**Date:** 2026-12-28  
**Target Service:** `https://ttd-seva-companion.cloud.run/` (`subtle-ellipse-ntpdm`, `asia-southeast1`)  
**Current Live Revision:** `ttd-seva-companion-00003-lzt` (pre-P0/P1 commit `ea4a559`)  
**Candidate Commit:** `e3c2cde` (`19/19` tests passing, `eslint firestore.rules` 0 errors, `npm run build` passing)

---

## Overall Verdict: **NOT READY FOR FULL AUTONOMOUS PRODUCTION** (3 Blockers)

While the web application, single-owner authentication, Firestore rules, and multi-account data model pass security and unit/integration checks, **three blockers** must be resolved before autonomous 24/7 cloud monitoring and Gmail/notification automation can operate in production:

1. **`SCHEDULER_SECRET` Missing (FAIL):** Neither Cloud Run nor GitHub Actions (`imkpraveen/ttd-seva-companion`) has `SCHEDULER_SECRET` configured, so `.github/workflows/ttd-monitor-cron.yml` cannot trigger `/api/internal/monitor/run`.
2. **Partial Firestore Read/Write Parity (FAIL):** `AnnouncementMonitor`, `NotificationManager` (scheduled queue), `UserPreferenceManager`, and `SourceVerificationManager` still read/write local SQLite rather than Firestore (`ttd-seva-db`).
3. **Notification Providers, Gmail Callback & OpenAI (NOT CONFIGURED):** `SMTP_*`, `TELEGRAM_*`, `OPENAI_API_KEY`, and `GOOGLE_OAUTH_CLIENT_ID` / `/api/ttd-accounts/gmail/callback` are not configured.

---

## 16-Point Readiness Assessment

| # | Check | Status | Evidence & Details |
|---|---|---|---|
| 1 | Production environment variables | **FAIL** | Cloud Run has `NODE_ENV=production`, `TZ=Asia/Kolkata`, `OWNER_EMAIL`, `MONITOR_INTERVAL_MINUTES=45`, `USE_FIRESTORE=true`, but **`SCHEDULER_SECRET` is missing**. |
| 2 | `SCHEDULER_SECRET` in Cloud Run & GitHub Actions | **FAIL** | `gh secret list` shows **0 secrets** in `imkpraveen/ttd-seva-companion`; Cloud Run has no `SCHEDULER_SECRET`. |
| 3 | Secrets not exposed in logs | **PASS** | `server/src/utils/logger.ts` redacts keys (`token`, `secret`, `password`, `otp`, `aadhaar`, `email`, `phone`, `chatid`) and 12-digit IDs; `TTDAccountManager` redacts OTPs. |
| 4 | Firestore production configuration | **PASS** | `ttd-seva-db` (`asia-southeast1`, `ENTERPRISE`, `freeTier: True`) is active and `USE_FIRESTORE=true` is set. (`firestore.indexes.json` created in repo). |
| 5 | Firestore security rules | **PASS** | `npx eslint firestore.rules` exits `0`; ruleset `d536f32a-691d-4b2d-bf1a-9774c607066a` released on `cloud.firestore/ttd-seva-db`. |
| 6 | Private API routes require single-owner auth | **PASS** | All private routes enforce `requireFirebaseAuth` + `isAuthorizedOwner`; live `GET /api/ttd-accounts` returned `HTTP 401` unauthenticated. |
| 7 | Invalid scheduler secrets rejected | **PASS** | Live `POST /api/internal/monitor/run` with `X-Scheduler-Secret: wrong-secret` returned `HTTP 403`. |
| 8 | Valid scheduler requests work | **FAIL** | Blocked by missing `SCHEDULER_SECRET` in Cloud Run & GitHub Actions. |
| 9 | Primary & secondary TTD account isolation | **PASS** | Verified by `server/tests/multi-account.test.ts` (10/10 scenarios) and `ownerId`/`ttdAccountId` scoping. |
| 10 | Cloud Run uses Firestore for *every* business-data op | **FAIL** | `TTDAccountManager`, `BookingHistoryManager`, `BookingAssistant`, `MemoryManager`, `monitorRuns`, `notificationHistory`, `systemHealth`, and `DistributedLockManager` use Firestore; **`AnnouncementMonitor`, `NotificationManager` queue, `UserPreferenceManager`, and `SourceVerificationManager` still use SQLite**. |
| 11 | Notification providers configured | **NOT CONFIGURED** | `SMTP_*`, `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`, and FCM Web Push are not configured in Cloud Run. |
| 12 | Gmail OAuth callback configuration | **NOT CONFIGURED** | `GOOGLE_OAUTH_CLIENT_ID`/`SECRET` unset and `/api/ttd-accounts/gmail/callback` route is not implemented (only `auth-url` and manual `email-event` ingestion exist). |
| 13 | OpenAI runtime configuration | **NOT CONFIGURED** | `OPENAI_API_KEY` is unset; `AgentService` runs in deterministic fallback mode. |
| 14 | Health & readiness endpoints | **PASS** | Live `GET https://ttd-seva-companion.cloud.run/api/health` returned `HTTP 200` (`{"ok":true,"timezone":"Asia/Kolkata"}`). |
| 15 | Production Docker build | **NOT CONFIGURED** | `Dockerfile` removed per Cloud Run Starter Tier `--no-build --base-image=nodejs22 --run-upload` deployment rules. |
| 16 | Rollback procedure | **PASS** | Three healthy revisions (`00003-lzt`, `00002-fbl`, `00001-rj7`) available for instant traffic rollback via `gcloud run services update-traffic`. |

---

## Remaining Blockers Before Production Sign-Off

1. **Generate and set `SCHEDULER_SECRET`** in both Cloud Run env vars and GitHub Actions repository secrets (`imkpraveen/ttd-seva-companion`).
2. **Migrate remaining SQLite-only reads/writes** (`AnnouncementMonitor`, `NotificationManager` queue, `UserPreferenceManager`, `SourceVerificationManager`) to Firestore (`ttd-seva-db`) so zero business data is lost on Cloud Run container restarts.
3. **Configure at least one external notification channel** (Telegram Bot or SMTP Email) if you want alerts when your browser is closed.
4. **Add `/api/ttd-accounts/gmail/callback` + `GOOGLE_OAUTH_CLIENT_ID`/`SECRET`** if you want automated Gmail OAuth token exchange.
