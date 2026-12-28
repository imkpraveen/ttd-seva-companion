# Final Production Deployment Readiness Report

**Date:** 2026-12-28  
**Target Live URL:** `https://ttd-seva-companion.cloud.run/` (`subtle-ellipse-ntpdm`, `asia-southeast1`, Starter Tier)  
**Test Suite:** `21/21` passing (`npm test`)  
**Security Rules Lint:** `0` errors (`npx eslint firestore.rules`)  
**Production Build:** `PASS` (`npm run build`)

---

## Readiness Matrix

| Requirement | Status | Evidence & Notes |
|---|---|---|
| **P0.1 Complete Firestore Parity** | **PASS** | `AnnouncementMonitor`, `NotificationManager`, `UserPreferenceManager`, `SourceVerificationManager`, `TTDAccountManager`, `BookingHistoryManager`, `BookingAssistant`, `MemoryManager`, `AgentService`, `monitorRuns`, `notificationHistory`, and `DistributedLockManager` all read/write Firestore (`ttd-seva-db`) when `USE_FIRESTORE=true`. See [FIRESTORE_PARITY_REPORT.md](./FIRESTORE_PARITY_REPORT.md). |
| **P0.2 `SCHEDULER_SECRET` in GitHub Actions** | **PASS** | Cryptographically random 256-bit secret generated and stored in GitHub Actions (`imkpraveen/ttd-seva-companion`) without logging. |
| **P0.2 Secret Manager Storage** | **NOT CONFIGURED** | `secretmanager.googleapis.com` is `SERVICE_DISABLED` on Google Cloud Starter Tier (requires billing upgrade via `add-billing`). Secret is staged locally (`0600`, gitignored) to inject into Cloud Run env vars at deploy time. |
| **P0.2 Cloud Run Env Injection & Live Scheduler Test** | **NOT VERIFIED** | Pending your explicit approval to deploy the updated revision to Cloud Run (`--set-env-vars SCHEDULER_SECRET=...`). Local integration tests (`scheduler-and-parity.test.ts`) verified missing (`403`), invalid (`403`), duplicate lock (`202`), and valid (`200` + `monitorRuns` created). |
| **P0.3 Background Monitoring Workflow** | **PASS** | `.github/workflows/ttd-monitor-cron.yml` configured for `*/45 * * * *` + `workflow_dispatch`, calling `POST /api/internal/monitor/run`. |
| **Two-Account Isolation & Booking Prep** | **PASS** | Primary & Secondary accounts isolated; `BookingPreparationView.tsx` includes account selector; 10/10 multi-account scenarios pass. |
| **Service Catalogue (Visesha Pooja, Divya/Sarva Darshan)** | **PASS** | Added and verified in `serviceCatalogue.ts`, `TTDServiceClassifier.ts`, and `p0-p1-audit-fixes.test.ts`. |
| **Notification Delivery Ack & Retries** | **PASS** | `NotificationManager` no longer marks `sentAt` without provider acknowledgment; logs attempts in `notificationHistory`. |
| **P1 Optional Integrations (Telegram / SMTP / Gmail OAuth / OpenAI / FCM)** | **NOT CONFIGURED** | Independent configuration instructions provided in [OPTIONAL_INTEGRATIONS_GUIDE.md](./OPTIONAL_INTEGRATIONS_GUIDE.md). |

---

## Deployment Plan (Awaiting Your Explicit Approval)

1. Prune `server` devDependencies (`npm --prefix server prune --omit=dev`).
2. Deploy to Cloud Run (`ttd-seva-companion`, `subtle-ellipse-ntpdm`, `asia-southeast1`, `--max=1 --no-cpu-boost --no-build --base-image=nodejs22 --run-upload`) injecting `SCHEDULER_SECRET` from `server/data/.scheduler.secret` alongside `NODE_ENV=production,TZ=Asia/Kolkata,OWNER_EMAIL=praveenkumarkaruppan@gmail.com,MONITOR_INTERVAL_MINUTES=45,USE_FIRESTORE=true`.
3. Trigger `.github/workflows/ttd-monitor-cron.yml` via `gh workflow run` (or `curl` with `X-Scheduler-Secret`) to verify live end-to-end execution and `monitorRuns` creation in Firestore.
