# Zero Additional Infrastructure Cost Architecture — TTD Seva Companion

**Date:** 2026-12-28  
**Target:** **₹0 additional monthly infrastructure cost**  
**Scope:** Architecture & impact specification only. No features removed, no Firestore data modified, and no Cloud Run deployment performed.

---

## 1. Existing Infrastructure Reused (₹0 Additional Subscriptions)

| Component | Existing Resource | Role in Zero-Cost Architecture |
|---|---|---|
| **Web App & API** | Cloud Run `ttd-seva-companion` (`asia-southeast1`, `nodejs22`, `512Mi`, `max-instances=1`) | Serves React 19 PWA, Express API, 24-state workflow engine, and deterministic AI assistant. |
| **Database** | Firestore `ttd-seva-db` (`USE_FIRESTORE=true`, composite index `CICAgOjXh4EK` `READY`) | Persists `ttdAccounts`, `bookingSessions` (workflows & safety locks), `bookingRecords`, `announcements`, `notifications`, `agentMemory`, `systemHealth`. |
| **Authentication** | Firebase Authentication (`OWNER_EMAIL=praveenkumarkaruppan@gmail.com`) | Single-owner access control across Android, laptop, and desktop. |
| **Background Monitoring** | GitHub Actions `.github/workflows/ttd-monitor-cron.yml` (every 45 min) | Triggers `/api/scheduler/monitor` using `SCHEDULER_SECRET` even when all personal devices are offline. |
| **AI Assistant** | Deterministic `AgentService` + `TTDServiceClassifier` + `TTDKnowledgeBase` | Understands English, Telugu, and Tamil queries, invokes 18 structured tools, and enforces rules without requiring a paid `OPENAI_API_KEY`. |

---

## 2. Features Available Without Additional Subscriptions

All of the following work **100% on existing free-tier infrastructure**:
1. **Announcement & Release Monitoring:** Checks `news.tirumala.org`, `tirumala.org`, and `ttdevasthanams.ap.gov.in` every 45 minutes with polite intervals and zero 403/429 retries.
2. **13-Service Booking Rules & Calendar:** Differentiates Arjitha Sevas (`online_fcfs`), ₹300 SED (`online_fcfs`), e-DIP (`e_dip_lottery`), Srivari Seva (`voluntary_application`), Accommodation, and walk-in Darshans.
3. **Two-Account Management (`PRIMARY_ACCOUNT` & `SECONDARY_ACCOUNT`):** Isolated preferences, workflows, booking histories, and safety locks.
4. **24-State Persistent Booking Workflow:** `REQUESTED` → `READY` → `AWAITING_USER_APPROVAL` → `PAYMENT_PENDING` → `CONFIRMED` in Firestore (`ttd-seva-db`).
5. **Account Protection (`TTD_ACCOUNT_SAFETY_LOCK`):** Persistent per-account lock on HTTP 403/429/suspicious-activity/CAPTCHA escalation with zero retries and manual-review unlock.
6. **Guided Manual Browser Handoff:** Opens the official TTD portal directly in the user's Android Chrome or desktop browser with a prepared checklist and post-booking confirmation verification.

---

## 3. Features That Become Manual (No Managed Remote Browser / Paid LLM)

| Capability | New Operating Mode | Why |
|---|---|---|
| **Portal Navigation & SPA Rendering** | **Manual** (User's Android/Desktop Browser) | Without Browserbase/remote Chromium, Cloud Run cannot stream an interactive browser tab. `CloudBrowserAgent` provides a direct `MANUAL_HANDOFF` link to `ttdevasthanams.ap.gov.in`. |
| **Login, OTP & CAPTCHA** | **Manual** (User's Device Browser) | User signs in directly on TTD's official portal; TTD passwords and OTPs never touch Cloud Run. |
| **Slot Selection & Final Submission** | **Manual** (User's Device Browser) | User selects the slot and submits on the official portal, then records/verifies confirmation in TTD Seva Companion. |
| **Payment** | **Manual** (User's Device Browser) | Always under user control via UPI/Netbanking/Card on TTD's payment gateway. |
| **Free-Form LLM Chat** | **Deterministic Rule-Based** | Without `OPENAI_API_KEY`, `AgentService` uses deterministic intent/tool routing instead of paid OpenAI API calls. |

---

## 4. Existing Google Cloud Costs & Free-Tier Limitations

- **Cloud Run:** GCP Always Free tier includes 2M requests, 180,000 vCPU-seconds, and 360,000 GiB-seconds/month (`max-instances=1`, `512Mi`, `--no-cpu-boost` keeps personal usage well within free tier = **₹0/mo** under normal single-owner traffic).
- **Firestore (`ttd-seva-db`):** Free tier includes 50,000 reads, 20,000 writes, and 1 GiB storage/day (**₹0/mo** for personal usage).
- **GitHub Actions:** Free for public repositories / standard monthly free-tier minutes (**₹0/mo**).
- **Potential Usage Charges:** Project `subtle-ellipse-ntpdm` has billing enabled (`billingAccounts/019189-746238-56F886`), so if unexpected public traffic or unthrottled requests exceed free-tier limits, standard GCP metered rates apply. Rate limiting (`rateLimit.ts`) and `max-instances=1` mitigate this.
- **Starter Tier Limitations:** `secretmanager.googleapis.com` and `cloudscheduler.googleapis.com` are disabled (`AUTH_PERMISSION_DENIED` to enable via agent token).

---

## 5. Browserbase Dependency Disabled (Option 1 Implemented)

- **Implemented Default (`CloudBrowserAgent.ts`):** `new CloudBrowserAgent(repo)` now sets `provider = null` and `allowHttpInspector = false` by default:
  1. `MANUAL_HANDOFF` (`mode: 'manual-handoff'`, `status: 'MANUAL_HANDOFF'`) is the default production browser mode.
  2. Browserbase is **never initialized**, `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` are **not required**, and no remote CDP connections are attempted.
  3. Cloud Run makes **zero** HTTP/DOM probing requests to `ttdevasthanams.ap.gov.in` (verified by `Zero-Cost Default` test in `server/tests/account-safety-lock.test.ts`).
  4. Announcement monitoring (`AnnouncementMonitor.ts`) remains strictly separate, reading only public announcement pages every 45 minutes and aborting immediately on HTTP 403/429 without retries.

---

## 6. Security & Account-Protection Implications

- **Lower TTD Account Suspension Risk:** Because you authenticate and book directly from your own Android phone or home desktop browser (using your real residential/mobile ISP IP rather than a cloud datacenter IP), TTD's WAF is far less likely to flag your `PRIMARY_ACCOUNT` or `SECONDARY_ACCOUNT` for automated/datacenter traffic.
- **Zero Secret Exposure:** No Browserbase API keys, no remote CDP WebSockets, no OpenAI keys, and no TTD credentials exist anywhere in Cloud Run or Firestore.
- **All Safeguards Preserved:** Single-owner Firebase Auth, `TTD_ACCOUNT_SAFETY_LOCK`, two-account isolation, explicit approval tracking, and official confirmation verification (`bookingReference` + `confirmationEvidence`) remain 100% intact.
