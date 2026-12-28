# Final Production Readiness Report — TTD Seva Companion

**Audit Date:** 2026-12-28  
**Current Live Cloud Run Revision:** `ttd-seva-companion-00004-clv` (`https://ttd-seva-companion.cloud.run/`)  
**GCP Project / Region / Firestore DB:** `subtle-ellipse-ntpdm` / `asia-southeast1` / `ttd-seva-db`  
**Deployment Status:** **NOT DEPLOYED** (Pre-deployment gate only; zero real TTD bookings or logins performed)

---

## FINAL DECISION: **`DO NOT DEPLOY`** *(Pending Browserbase Credentials & Live Validation)*

> **Why:** Core application security, Firestore persistence (`ttd-seva-db` composite index `CICAgOjXh4EK` `READY`), `TTD_ACCOUNT_SAFETY_LOCK`, and all 25 automated mocked-portal/provider tests **PASS**. However, `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` are **not configured** on Cloud Run or in this environment, so live Browserbase testing against a harmless external site and live Android Chrome / Desktop Live View verification **have not been executed**. *(If you prefer to deploy immediately in `manual-handoff` fallback mode and add Browserbase credentials afterward, you may explicitly override and approve deployment.)*

---

## 1. Security Assessment

| Control | Status | Verification & Evidence |
|---|---|---|
| Single-owner Firebase Auth | **PASS** | `requireFirebaseAuth` (`server/src/middleware/auth.ts`) enforces `OWNER_EMAIL=praveenkumarkaruppan@gmail.com` (`email_verified`) or `OWNER_UID`; `allowLocalDevAuthBypass` is `false` when `NODE_ENV=production`. |
| `TTD_ACCOUNT_SAFETY_LOCK` bypass prevention | **PASS (Hardened)** | Verified and closed all session paths in `CloudBrowserAgent.ts`: `createSession()`, `navigateAndInspect()`, `getAuthorizedLiveView()`, `reconnectSession()`, and `resumeAfterHuman()` all enforce `safetyLocks.isLocked(ownerId, ttdAccountId)`. |
| Manual unlock gate | **PASS** | `POST /api/ttd-accounts/:id/safety-lock/clear` requires `requireFirebaseAuth`, `manualReviewConfirmed: true`, and `reviewNotes` (`>= 5` chars). |
| Browserbase credential isolation | **PASS (Design)** / **NOT CONFIGURED (Runtime)** | `BROWSERBASE_API_KEY` is read server-side only (`X-BB-API-Key` header), never persisted in Firestore, and never returned to frontend JS. `redactSensitiveUrl()` strips tokens/keys from logs. |
| Live View authorization & scoping | **PASS** | `GET /api/browser-sessions/:id/live-view` requires `requireFirebaseAuth`, verifies `session.ownerId === req.user.uid`, checks lock/expiry state, and returns a 5-minute `liveViewUrl` without persisting it. |
| Prohibited secret & circumvention scan | **PASS** | Zero TTD passwords, Aadhaar numbers, OTPs, or payment-card fields stored. Zero stealth plugins, fingerprint spoofing, proxy rotation, CAPTCHA bypass, or 403/429 retries (`AnnouncementMonitor.fetchWithRetry` aborts immediately on 403/429). |

---

## 2. Account Suspension Risk Assessment

- **Protections Active:** `TTD_ACCOUNT_SAFETY_LOCK` persists across restarts per `(ownerId, ttdAccountId)`, triggers with zero retries on HTTP `403`, HTTP `429`, suspicious-activity warnings, account-restriction notices, access-denied pages, and repeated CAPTCHA (`>= 2`), closes the Browserbase session immediately, and notifies the owner.
- **Account Isolation:** `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT` maintain separate `ttdAccountId`s, separate Browserbase `contextId`s, separate workflows, separate booking histories, and independent safety locks.
- **Honest Residual Risk:** **Account suspension cannot be 100% prevented.** Browserbase runs on cloud/datacenter IP ranges outside your home ISP; TTD's WAF or anti-bot rules could still flag cloud-browser traffic or concurrent two-account activity during high-demand quota drops.

---

## 3. Browserbase Live Validation Results

| Check | Status | Details |
|---|---|---|
| Harmless external website test (e.g. `https://example.com`) | **NOT CONFIGURED** | `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` are unset (`NO_BROWSERBASE_ENV_SET`) in both this environment and live Cloud Run revision `ttd-seva-companion-00004-clv`. |
| Mocked `RemoteBrowserProvider` + CDP reconnection | **PASS** | Verified in `server/tests/remote-browser-provider.test.ts`: session creation, per-account `contextId` isolation, zero `wsEndpoint` persistence, CDP reconnect after restart, `TIMED_OUT` -> `EXPIRED`, and `503` outage -> `MANUAL_HANDOFF`. |

---

## 4. Android & Desktop Test Results

| Check | Status | Details |
|---|---|---|
| Production frontend build (`AgenticBookingView.tsx`) | **PASS** | Vite production bundle compiles cleanly (`dist/assets/index-*.js`) with responsive Live View `<iframe>` (`xs: 420px`, `sm: 520px`), `Open in New Tab`, `Reconnect Session`, and expiration display. |
| Live Android Chrome & Desktop interaction | **REQUIRES MANUAL VALIDATION** | Cannot be executed until `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` are configured and deployed. |

---

## 5. Firestore Persistence Verification

- **Database:** `ttd-seva-db` (`USE_FIRESTORE=true` in production).
- **Composite Index:** `CICAgOjXh4EK` on `bookingSessions` (`ownerId ASC`, `updatedAt DESC`) verified **`READY`** via `gcloud firestore indexes composite list`.
- **Booking History & Restart Recovery:** `AgentService.getBookingHistory` and `GET /api/bookings` both use `listBookingsAsync()`; `DataRepository.listBookingSessions` and `listBookingRecordsFirestore` surface Firestore errors in production rather than silently falling back to empty SQLite. Verified in `P0 Regression` test.

---

## 6. Official TTD Policy Evidence & Permission Matrix

| Official Source | URL | Publication / Check Date | Confirmed Policy / Rule |
|---|---|---|---|
| TTD Advance Booking Guidelines | `https://www.tirumala.org/Advancebooking.aspx` | Verified 2026-12-28 | Registration mandatory; 1 Arjitha Seva per user within 180 days; 1 accommodation within 90 days; max 2 tickets for same day/seva; email confirmation issued. |
| TTD Time-Slot Strict Enforcement Notice | `https://news.tirumala.org/devotees-with-ssd-tokens-and-rs-300-sed-tickets-allowed-only-at-the-allotted-time-_-%E0%B0%B8%E0%B1%8D%E0%B0%B2%E0%B0%BE%E0%B0%9F%E0%B1%86%E0%B0%A1%E0%B1%8D-%E0%B0%B8%E0%B0%B0%E0%B1%8D%E0%B0%B5/` | Published **2026-03-10** | SSD tokens and ₹300 SED tickets permitted into darshan queue lines strictly at allotted time slots only. |
| TTD Srivari Seva Guidelines | `https://www.tirumala.org/SrivariSeva.aspx` | Verified 2026-12-28 | Voluntary free service (ages 18–60, Hindu religion); temple duties allotted via Electronic DIP. |
| TTD Booking Portal (`ttdevasthanams.ap.gov.in`) | `https://ttdevasthanams.ap.gov.in/` | Verified 2026-12-28 | No public automation/bot API or permission is published. |

### Operations Confirmed vs. Manual Only
- **Permitted Automation (Public Read-Only):** Announcement & release monitoring (`news.tirumala.org`, `tirumala.org`) every 45 min with zero 403/429 retries.
- **Unverified / Must Remain MANUAL ONLY Until TTD Policy Permits Automation:** Account login (passwords), SMS/Email OTP entry, CAPTCHA solving, final booking submission without explicit user approval, and all financial/UPI/card payments.

---

## 7. Remaining Production Blockers & Required Environment Variables

### Blockers
1. **Browserbase Credentials Not Configured:** `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` must be added to Cloud Run to enable Live View.
2. **Live Validation Pending:** Harmless external URL test (`https://example.com`) + Android Chrome / Desktop Live View check + safe read-only `ttdevasthanams.ap.gov.in` check after deploy.

### Required Environment Variables
- **Already Configured on Cloud Run:** `NODE_ENV=production`, `TZ=Asia/Kolkata`, `USE_FIRESTORE=true`, `OWNER_EMAIL=praveenkumarkaruppan@gmail.com`, `MONITOR_INTERVAL_MINUTES=45`, `SCHEDULER_SECRET`.
- **Required for Browserbase Live View:** `BROWSERBASE_API_KEY`, `BROWSERBASE_PROJECT_ID`.

---

## 8. Estimated Monthly Operating Cost (INR)
- **Cloud Run + Firestore (`ttd-seva-db`) + GitHub Actions Cron:** **₹0 – ₹200 / month** (within GCP & GitHub free tiers for personal usage).
- **Browserbase:** **₹0 / month** (Free exploration tier) or **~₹1,700 / month** (`$20/mo` Developer plan: 100 browser hours included).
- **Total Estimated Monthly Cost:** **₹0 – ₹1,900 / month**.

---

## 9. Deployment & Rollback Procedure

**Deploy (only after explicit user approval & setting Browserbase env vars):**
```bash
gcloud run deploy ttd-seva-companion \
  --source . \
  --project subtle-ellipse-ntpdm \
  --region asia-southeast1 \
  --no-build \
  --base-image nodejs22 \
  --max-instances 1 \
  --no-cpu-boost \
  --update-env-vars "BROWSERBASE_API_KEY=<YOUR_KEY>,BROWSERBASE_PROJECT_ID=<YOUR_PROJECT_ID>"
```

**Rollback (instant revert to `ttd-seva-companion-00004-clv`):**
```bash
gcloud run services update-traffic ttd-seva-companion \
  --project subtle-ellipse-ntpdm \
  --region asia-southeast1 \
  --to-revisions ttd-seva-companion-00004-clv=100
```
