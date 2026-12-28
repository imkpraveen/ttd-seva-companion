# TTD Account Safety & Protection Audit

**Project:** TTD Seva Companion  
**Base Commit Audited:** `641380e`  
**Audit Date:** 2026-12-28  
**Scope:** Personal account protection (`PRIMARY_ACCOUNT` & `SECONDARY_ACCOUNT`) before production deployment. No Cloud Run deployment or real TTD bookings performed.

---

## 1. Source Code Inspection Findings

| Module Inspected | Findings | Action Taken |
|---|---|---|
| `CloudBrowserAgent.ts` | Previously switched to `MANUAL_HANDOFF` on 403/429, but did not persist an account-level lock across sessions/restarts or detect suspicious-activity / account-restriction / CAPTCHA escalation messages. | Integrated `AccountSafetyLockManager` (`TTD_ACCOUNT_SAFETY_LOCK`) in `createSession()` and `navigateAndInspect()`, closing live handles immediately with zero retries. |
| `RemoteBrowserProvider.ts` | Uses standard Browserbase REST API v1 (`contexts`, `sessions`, `debug`) without passing proxy-rotation, `solveCaptchas`, or stealth-spoofing flags. | Preserved clean Browserbase adapter; `closeSession()` releases remote sessions cleanly on lock trigger. |
| `BookingWorkflowEngine.ts` | Enforces `userApprovedSubmission` before `BOOKING_SUBMITTED`, `bookingReference` + `confirmationEvidence` before `CONFIRMED`, and `idempotencyKeys[]` deduplication. | Preserved intact; no automatic retries of submission actions. |
| `AgentService.ts` | 18 Zod-validated tools; system prompt explicitly prohibits bypassing login/OTP/CAPTCHA/payment. | Preserved intact. |
| `AnnouncementMonitor.ts` | **Finding:** `fetchWithRetry(url, 3)` previously caught `HTTP 403` and `HTTP 429` errors and retried up to 3 times. | **Fixed:** `fetchWithRetry()` now marks HTTP `403`/`429` as `noRetry = true` and aborts immediately without retrying. |

---

## 2. Prohibited Circumvention Scan

A full regex scan across `server/src/` (`stealth|fingerprint|proxy|proxies|solveCaptcha|bypass|setInterval|retry|retries`) confirmed:
- **CAPTCHA bypass / auto-solving:** **NONE FOUND**
- **Stealth browser plugins (`puppeteer-extra-plugin-stealth`, etc.):** **NONE FOUND**
- **Fingerprint spoofing:** **NONE FOUND**
- **Proxy / IP rotation:** **NONE FOUND** (`trust proxy` in `index.ts` is standard Express reverse-proxy header handling for Cloud Run)
- **Automated queue manipulation:** **NONE FOUND**
- **Aggressive polling:** **NONE FOUND** (monitoring runs every 45 minutes via GitHub Actions cron; `setInterval` in `api.ts` is only for SSE keep-alive)
- **Repeated retries after access denial:** **FIXED** in `AnnouncementMonitor.ts`; `CloudBrowserAgent.ts` executes at most 1 navigation request and locks immediately on threat.

---

## 3. `TTD_ACCOUNT_SAFETY_LOCK` Implementation

Implemented in `server/src/modules/AccountSafetyLockManager.ts` and wired into `CloudBrowserAgent.ts`, `server/src/index.ts`, and `server/src/routes/api.ts`.

- **Triggers:**
  1. `HTTP_403` (403 Forbidden)
  2. `HTTP_429` (429 Too Many Requests)
  3. `SUSPICIOUS_ACTIVITY` (`suspicious activity`, `unusual activity`, `automated traffic`, `bot detected`)
  4. `ACCOUNT_RESTRICTION` (`account locked`, `account suspended`, `account restricted`, `temporarily blocked`, `user blocked`)
  5. `ACCESS_DENIED` (`access denied`, `permission denied`, `request blocked`, `you have been blocked`)
  6. `CAPTCHA_ESCALATION` (repeated CAPTCHA challenges `>= 2` in a session)
- **Persistence & Isolation:**
  - Stored under `safety_lock_${ownerId}_${ttdAccountId}` via `DataRepository.saveBookingSession()` (Firestore `bookingSessions` collection in production).
  - Locking `PRIMARY_ACCOUNT` never locks `SECONDARY_ACCOUNT`, and vice versa.
- **Behavior When Triggered:**
  - Closes live Playwright/CDP handle and releases Browserbase session immediately.
  - Zero retries, zero IP rotation, zero browser identity switching.
  - Preserves evidence (`trigger`, `httpStatus`, `evidenceUrl`, `evidenceExcerpt`, `workflowId`, `triggeredAt`).
  - Sends a `CRITICAL` notification via `NotificationManager`.
  - Blocks all new `createSession()` and `navigateAndInspect()` calls for that account until unlocked via `POST /api/ttd-accounts/:id/safety-lock/clear` with `manualReviewConfirmed: true` and `reviewNotes` (>= 5 chars).

---

## 4. Service-by-Service Automation Permission Matrix

| Operation | Classification | Rationale & Official TTD Alignment |
|---|---|---|
| **Announcement monitoring** | **PERMITTED AUTOMATION** | Reading public press releases (`news.tirumala.org`, `tirumala.org`) every 45 minutes with polite User-Agent and zero 403/429 retries. |
| **Booking release monitoring** | **PERMITTED AUTOMATION** | Parsing public quota release dates/times into calendar & reminders. |
| **Portal navigation** | **HUMAN-SUPERVISED** | Navigating to the official `ttdevasthanams.ap.gov.in` entry URL inside an isolated per-account session; stops immediately on any WAF/403/429 warning. |
| **Login** | **MANUAL ONLY** | User authenticates directly via Live View or their own device browser. TTD passwords are never stored. |
| **OTP / CAPTCHA** | **MANUAL ONLY** | User enters SMS/Email OTP and solves CAPTCHA personally in Live View. Never automated or bypassed. |
| **Availability checking** | **HUMAN-SUPERVISED** | Inspecting displayed calendar availability inside the user's authenticated Live View session. |
| **Form preparation** | **HUMAN-SUPERVISED** | Pre-validating pilgrim counts, dates, and service rules locally before review; user verifies details. |
| **Booking submission** | **HUMAN-SUPERVISED** | Strictly gated behind explicit `userApprovedSubmission === true` and `idempotencyKey` deduplication. |
| **Payment** | **MANUAL ONLY** | Automation stops (`PAYMENT_HANDOFF` / `PAYMENT_PENDING`); user enters UPI/card/netbanking details personally. |
| **Confirmation verification** | **HUMAN-SUPERVISED** | Requires verifiable `bookingReference` + `confirmationEvidence` (official receipt or Gmail confirmation); never inferred from payment redirect. |
| **Credential/Profile/Bot circumvention** | **PROHIBITED** | Storing Aadhaar/passwords/OTPs/cards, stealth plugins, proxy rotation, CAPTCHA solving, queue jumping, and 403/429 retries are strictly prohibited. |

---

## 5. Honest Unresolved Risks

1. **Account Suspension Cannot Be 100% Prevented:** Even with strict human-supervised workflows, zero stealth, and zero retries, any third-party cloud browser (including Browserbase's default datacenter/cloud IP ranges) operates outside your home ISP network and could still be flagged by TTD's WAF or anti-bot rules.
2. **Simultaneous Two-Account Usage:** Operating `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT` concurrently from the same cloud provider region during high-traffic quota drops could appear correlated to portal security controls; avoid concurrent automated sessions unless explicitly needed and permitted.
3. **Real-World Portal Verification Pending:** All safety-lock tests were executed against a local mocked HTTP portal (`127.0.0.1`). Live `ttdevasthanams.ap.gov.in` WAF headers, session timeouts, and restriction wording have not been tested directly.
