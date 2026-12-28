# TTD Seva Companion — Deep Functional & Booking Capability Audit

**Date:** 2026-12-28  
**Live URL:** `https://ttd-seva-companion.cloud.run/`  
**GCP Project:** `subtle-ellipse-ntpdm` (`asia-southeast1`, Starter Tier)  
**Assessment Objective:** Honest evaluation of whether the current application can genuinely help you prepare and complete TTD bookings using **two separate personal TTD accounts** in Google Cloud.

---

## Executive Verdict

**Honest Assessment:** Today, **TTD Seva Companion is a strong release-monitoring & booking-preparation organizer, NOT an end-to-end automated booking or real-time slot-checking agent**, and it has **three critical production persistence/scheduling gaps** on Google Cloud Starter Tier that prevent it from operating reliably 24/7 across restarts:

1. **Ephemeral SQLite Reads on Cloud Run:** While `DataRepository` (`server/src/db/repository.ts`) persists `bookingSessions`, `agentMemory`, `agentConversations`, `systemHealth`, and `monitor_locks` to Firestore (`ttd-seva-db`), the core managers (`AnnouncementMonitor`, `BookingHistoryManager`, `NotificationManager`, `TTDAccountManager`, `UserPreferenceManager`) still **read from local SQLite**, which resets on Cloud Run container restarts.
2. **Cloud Scheduler & Cloud Run Jobs Not Active:** `gcloud run jobs list` returned **0 jobs**, and `cloudscheduler.googleapis.com` is **disabled** (`SERVICE_DISABLED` on Starter Tier). Therefore, **no automated background polling** is currently running in Google Cloud when your browser is closed.
3. **No Live TTD Portal Slot Checking or Gmail OAuth Token Sync:** The app cannot check live slot availability on `ttdevasthanams.ap.gov.in`, cannot pre-fill pilgrim forms on TTD, and `gmailOAuthConnected` is a metadata flag without a live Gmail OAuth token-exchange/polling worker.

---

## Feature Status Matrix

| Capability | Status | Exact Source Files & Reality Check |
|---|---|---|
| Single-owner Google Sign-In & API protection | **IMPLEMENTED** | `server/src/middleware/auth.ts`, `client/src/firebase.ts` (`praveenkumarkaruppan@gmail.com` allowlist, verified `401` on unauthenticated calls). |
| Multi-account data model & AI context | **PARTIALLY IMPLEMENTED** | `server/src/modules/TTDAccountManager.ts`, `client/src/components/TTDAccountsView.tsx`, `server/src/modules/AgentService.ts`. Writes mirror to Firestore, **but `listAccounts()`/`getAccountById()` read only SQLite**. |
| Booking workflow & state machine | **PARTIALLY IMPLEMENTED** | `server/src/modules/BookingAssistant.ts` persists `bookingSessions` to Firestore (`AWAITING_USER` → `CONFIRMED`), **but `booking_records` in `BookingHistoryManager.ts` uses SQLite only**. |
| Service-specific deep links & rules | **PARTIALLY IMPLEMENTED** | `server/src/modules/serviceCatalogue.ts` points all booking services to `https://ttdevasthanams.ap.gov.in/` root; **Visesha Pooja** and **Divya Darshan** are missing. |
| AI tool orchestration | **PARTIALLY IMPLEMENTED** | `server/src/modules/AgentService.ts` uses deterministic regex/keyword routing + EN/TE/TA support; **true OpenAI `tools` function-calling is not wired** and `OPENAI_API_KEY` is unset. |
| Cloud Run web hosting | **IMPLEMENTED** | Live at `https://ttd-seva-companion.cloud.run/` (revision `ttd-seva-companion-00003-lzt`). |
| Cloud Scheduler & Cloud Run Jobs | **NOT IMPLEMENTED** | `server/src/worker.ts` exists in repo, but **0 Cloud Run Jobs** deployed and `cloudscheduler.googleapis.com` is `SERVICE_DISABLED` on Starter Tier. |
| Gmail OAuth token & email polling | **NOT IMPLEMENTED** | `TTDAccountManager.ts` has `recordGmailBookingEvent()` API, **but no OAuth consent flow, token storage, or Gmail API inbox poller**. |
| Email (SMTP), Telegram & FCM Web Push | **NOT IMPLEMENTED** | `NotificationManager.ts` supports SMTP/Telegram in code, **but `SMTP_*`/`TELEGRAM_*` are unconfigured and FCM Web Push is absent**. Only SSE works while tab is open. |
| Automated TTD portal form-fill / slot check | **NOT IMPLEMENTED** | Playwright cannot run headless Chromium on `--no-build` Cloud Run and is invisible to user's device; falls back to manual checklist. |

---

## TASK 1: Service Coverage Audit

Verified against `server/src/modules/serviceCatalogue.ts`, `server/src/modules/TTDServiceClassifier.ts`, `server/src/modules/BookingAssistant.ts`, and `server/tests/*.test.ts`:

| Service | Recognised by AI / Classifier | Booking Process Understood | Release Monitored | Preparation Supported | Official Link | Workflow Tested |
|---|---|---|---|---|---|---|
| **Suprabhata Seva** | Yes (`suprabhatam`) | Partial (flagged `requiresEdip: true`, general e-DIP notes) | Yes | Generic checklist only | Root portal (`ttdevasthanams.ap.gov.in/`) | Yes (unit/multi-account) |
| **Thomala Seva** | Yes (`thomala-seva`) | Partial (`requiresEdip: true`) | Yes | Generic checklist only | Root portal | Classifier only |
| **Archana** | Yes (`archana`) | Partial (`requiresEdip: true`) | Yes | Generic checklist only | Root portal | Classifier only |
| **Kalyanotsavam** | Yes (`kalyanotsavam`) | Partial (FCFS note) | Yes | Generic checklist only | Root portal | Yes (unit/multi-account) |
| **Unjal Seva** | Yes (`unjal-seva`) | Partial (FCFS note) | Yes | Generic checklist only | Root portal | Classifier only |
| **Arjitha Brahmotsavam** | Yes (`arjitha-brahmotsavam`) | Partial (FCFS note) | Yes | Generic checklist only | Root portal | Classifier only |
| **Visesha Pooja** | **NO (Missing)** | **NO** | **NO** | **NO** | **NO** | **NO** |
| **Special Entry Darshan (₹300)** | Yes (`sed-300`) | Partial | Yes | Generic checklist only | Root portal | Yes |
| **Sarva Darshan** | **Partial** (only matches `Slotted Sarva Darshan` / `SSD`, not plain `Sarva Darshan`) | Partial | Partial | Generic checklist only | Root portal | No |
| **Divya Darshan** | **NO (Missing)** | **NO** | **NO** | **NO** | **NO** | **NO** |
| **Srivari Seva** | Yes (`srivari-seva`) | Partial (missing 7-day/group/age rules) | Yes | Generic checklist only | Root portal | Yes |
| **Accommodation** | Yes (`tirumala-accommodation`, `tirupati-accommodation`) | Partial | Yes | Generic checklist only | Root portal | No |
| **e-DIP** | Yes (`edip-electronic-dip`) | Partial | Yes | Generic checklist only | Root portal | Yes (Telugu/EN) |

---

## TASK 2: Two TTD Accounts Audit

- **Separate Gmail & Masked Mobile:** **IMPLEMENTED** in `TTDAccountManager.ts` (`gmailAddress`, `maskMobileNumber()`).
- **Independent Preferences & Histories:** **PARTIALLY IMPLEMENTED** — `BookingHistoryManager.listBookings(status, ttdAccountId)` filters by `ttd_account_id`, **but reads from ephemeral SQLite** rather than Firestore `accountBookingRecords`.
- **UI Account Selection in Booking Preparation:** **NOT IMPLEMENTED** in `BookingPreparationView.tsx` (only `TTDAccountsView.tsx` has a per-account `Prepare` button).
- **AI Account Selection & Cross-Account Isolation:** **IMPLEMENTED** in `AgentService.ts` and verified in `server/tests/multi-account.test.ts` (10/10 scenarios pass in local SQLite).

---

## TASK 3: Actual Booking Capability Trace

1. **Automated:** Creates a persisted `GuidedBookingSession` (`DRAFT`/`AWAITING_USER`), creates a `BookingRecord`, and presents a 5-step checklist + link to `https://ttdevasthanams.ap.gov.in/`.
2. **Requires User Action:** Opening TTD, signing in, solving CAPTCHA, entering SMS OTP, checking live slot availability, entering pilgrim Aadhaar/ID & details, reviewing, and paying.
3. **Not Implemented:** Live TTD slot availability checking, browser form-fill on user's device, automated e-DIP result checking, and real Gmail OAuth inbox polling.
4. **Playwright in Cloud Run:** **Does NOT run** in Cloud Run (`--no-build --base-image=nodejs22` has no Chromium binary; falls back to `manual_guided`).
5. **Session Survival:** `bookingSessions` survive via Firestore `DataRepository`, **but `bookingRecords`, `ttdAccounts`, `announcements`, and `notifications` read from SQLite** and reset on container restart.
6. **Confirmation Verification:** Manual user click (`Verify Paid` / `Confirm Payment`) or manual `POST /api/ttd-accounts/:id/email-event`.

---

## TASK 4 & TASK 5: AI Intelligence & Cloud Deployment

- **AI Intelligence:** Deterministic intent/tool routing in `AgentService.ts` + `MemoryManager.ts` (Firestore-backed) + `TTDKnowledgeBase.ts` + EN/TE/TA detection + clarification on ambiguity. **True LLM function-calling (`tools` API) is not implemented.**
- **Cloud Deployment:**
  - Cloud Run (`ttd-seva-companion-00003-lzt`): **IMPLEMENTED** and protected by single-owner Firebase Auth.
  - Background Scheduling: **NOT IMPLEMENTED** on Starter Tier because `cloudscheduler.googleapis.com` is disabled (`SERVICE_DISABLED`) and 0 Cloud Run Jobs exist.

---

## Prioritised Implementation Plan

### P0 — Critical (Required for Real Cloud Operation)
1. **Complete Firestore Read/Write Migration:** Move `TTDAccountManager`, `BookingHistoryManager`, `AnnouncementMonitor`, `NotificationManager`, and `UserPreferenceManager` reads/writes to Firestore (`ttd-seva-db`) via `DataRepository` so **zero runtime state depends on ephemeral SQLite**.
2. **Enable Reliable Cloud Scheduling & Notifications:** Either upgrade project billing (`add-billing`) to enable **Cloud Scheduler + Secret Manager** (for `OPENAI_API_KEY`, `SMTP_PASS`, `TELEGRAM_BOT_TOKEN`, `SCHEDULER_SECRET`) or configure an external authenticated cron trigger calling `POST /api/internal/monitor/run` every 45 minutes.
3. **Configure Real Notification Delivery:** Set SMTP or Telegram credentials (or add Firebase Cloud Messaging web push) so alerts reach your Android phone when the browser is closed.

### P1 — Important (Required for Genuine Booking Preparation)
4. **Complete Service Catalogue & Rules:** Add **Visesha Pooja**, **Divya Darshan**, and plain **Sarva Darshan** to `serviceCatalogue.ts` & `TTDServiceClassifier.ts`, with service-specific booking rules (e-DIP vs FCFS vs offline counter) and deep links.
5. **Account Selector in Booking Preparation & History:** Add `Primary` / `Secondary` TTD account selector to `BookingPreparationView.tsx` and `Booking History` UI.
6. **Real Gmail OAuth (`gmail.readonly`) Worker:** Implement per-account OAuth2 authorization + token refresh + inbox polling for `ttdevasthanams.ap.gov.in` confirmation & e-DIP result emails.

### P2 — Enhancement
7. **True LLM Tool Calling:** Wire OpenAI `tools` function-calling schema for all 11 tools in `AgentService.ts` with deterministic fallback.
8. **Live Source Verification Tuning:** Test `AnnouncementMonitor.runCheck()` against live `news.tirumala.org` HTML and refine selectors for Telugu & English press releases.
