# Cloud Browser Architecture Decision — TTD Seva Companion

**Project:** TTD Seva Companion  
**Evaluated Commit:** `b816f82` (Implemented on top of `b816f82`)  
**Date:** 2026-12-28  
**Scope:** Option B Implemented via `RemoteBrowserProvider` (`BrowserbaseRemoteBrowserProvider` + `GenericCdpRemoteBrowserProvider` fallback)

---

## 1. Executive Summary & Final Recommendation

### Final Recommendation: **`IMPLEMENT REMOTE BROWSER BEFORE DEPLOYMENT.`** (Architecture Option B — **Browserbase Selected & Implemented**)

The current architecture (`b816f82`) uses `http-dom-inspector` (`fetch()`) + `manual-handoff` because `BROWSER_WS_ENDPOINT` is unset and Cloud Run's `nodejs22` runtime has no Chromium binary. While safe and persistent in Firestore, **Option A cannot render client-side SPAs, cannot share an authenticated browser session across Cloud Run and your Android phone, and cannot resume automated steps after you enter OTP/CAPTCHA.**

**Option B (Cloud Run + Managed Remote Browser/CDP Service)** satisfies all 11 user requirements—including Android/desktop live interaction, OTP/CAPTCHA human-in-the-loop pause & resume, survival across Cloud Run restarts, and strict `PRIMARY_ACCOUNT` / `SECONDARY_ACCOUNT` cookie isolation—with zero local computer dependency and minimal operational overhead for a single-owner personal app.

---

## 2. Architecture Comparison (Options A, B, and C)

| Evaluation Criterion | Option A: Current Cloud Run HTTP/DOM + Manual Handoff | Option B: Cloud Run + Managed Remote Browser / CDP Service *(Recommended)* | Option C: Self-Hosted Separate Browser Worker (GCE VM / Container + noVNC) |
|---|---|---|---|
| **Android browser compatibility** | Partial (opens separate phone tab; no shared automation) | **High** (HTTPS WebRTC/noVNC Live View works natively in Android Chrome) | Medium (requires custom mobile-friendly noVNC/WebRTC scaling & touch tuning) |
| **Remote browser visibility & interaction** | **None** (only static HTML excerpt / broken without Chromium) | **Full** (live interactive browser stream embedded or opened via secure viewer URL) | Full (via self-hosted noVNC / WebRTC stream) |
| **OTP / CAPTCHA human handoff** | Manual only (cannot resume automation after user logs in) | **Seamless HITL** (pauses workflow, user enters OTP/CAPTCHA in live view, clicks Resume) | Seamless HITL (same mechanism, but self-managed) |
| **Persistent browser sessions** | **No** (no real browser state) | **Yes** (session & per-account context persist in provider cloud) | Yes (persists while worker VM/container stays up) |
| **Cloud Run restart recovery** | Workflow state recovers; browser state does not | **Full** (remote session outlives Cloud Run container; `connectOverCDP` reconnects) | Full (worker runs independently of Cloud Run) |
| **Two-account session isolation** | Logical only (no real browser cookies) | **Strict** (separate provider Context IDs for `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT`) | Strict (separate `--user-data-dir` / `newContext()` per account) |
| **Security & privacy** | High (no remote viewer surface) | **High** (short-lived signed viewer URLs, zero OTP/password logging, single-owner gated) | Medium-High (requires securing VNC/WebSocket ingress, TLS, firewall, OS patching) |
| **Operational complexity** | **Very Low** | **Low** (API key + `BROWSER_WS_ENDPOINT` integration; zero Chromium/Xvfb ops) | **High** (Docker, Chromium, Xvfb, x11vnc, websockify, TLS proxy, zombie cleanup) |
| **Monthly estimated cost (INR)** | ~₹0 – ₹100 | **~₹0 – ₹1,700** (pay-per-use / free tier for personal quota usage) | **~₹2,200 – ₹3,800+** (always-on GCE VM + bandwidth + Cloud Run) |
| **Scalability & reliability** | High for API; N/A for browser | **High** (managed browser fleet, auto-cleanup, SLA) | Medium (single VM SPOF, OOM risk if Chromium leaks memory) |
| **Official TTD portal compatibility** | Low (SPA & WAF cannot be driven via `fetch()`) | **High** (real Chromium DOM/SPA execution + graceful `MANUAL_HANDOFF` on 403/429) | High (real Chromium + graceful `MANUAL_HANDOFF` on 403/429) |

---

## 3. Answers to the 9 Important Technical Questions

1. **Can the current architecture actually let me see and interact with a remotely hosted browser from my Android phone?**  
   **No.** `CloudBrowserAgent` currently runs in `http-dom-inspector` mode (`fetch()`). There is no Chromium instance and no live stream; `remoteStreamUrl` is `null`.

2. **Can Playwright/CDP operate without a local browser?**  
   **Yes.** `playwright` (`chromium.connectOverCDP(wsEndpoint)`) connects over WebSockets (`wss://`) from Cloud Run's lightweight `nodejs22` container to a remote managed Chromium instance. Nothing runs on your laptop or Android device.

3. **How will browser sessions survive Cloud Run instance termination?**  
   In **Option B**, the Chromium process lives inside the **remote browser provider**, not inside Cloud Run. We persist the provider's `remoteSessionId`, `wsEndpoint`, and `contextId` in Firestore (`bookingSessions`). If Cloud Run scales to zero or restarts, the new Cloud Run instance reads the session from Firestore and reconnects via `chromium.connectOverCDP()`.

4. **How will session authentication and cookies be protected?**  
   - Each TTD account (`PRIMARY_ACCOUNT`, `SECONDARY_ACCOUNT`) uses its own isolated provider Context ID (separate cookie jar & localStorage).
   - `remoteStreamUrl` is never exposed publicly; `/api/browser-sessions/:id` requires `requireFirebaseAuth` (your single-owner Firebase token) and verifies `session.ownerId === req.user.uid`.
   - OTPs, passwords, and payment card numbers are typed directly by you into the encrypted HTTPS live view and are never sent through Express request bodies or logged.

5. **Can the agent pause and resume after OTP/CAPTCHA without losing the booking workflow?**  
   **Yes.** `BookingWorkflowEngine` persists `AUTHENTICATION_REQUIRED` and `CloudBrowserAgent` persists `PAUSED_FOR_HUMAN` in Firestore (`ttd-seva-db`). Once you complete OTP/CAPTCHA in the live view and tap **Resume**, the workflow transitions to `AUTHENTICATED` and continues from the exact open page in the remote browser.

6. **What happens if TTD blocks automated navigation or returns HTTP 403/429?**  
   We never bypass CAPTCHA, queues, or WAF controls and never use stealth plugins. If TTD returns HTTP 403/429 or blocks the session, `CloudBrowserAgent` immediately transitions to `MANUAL_HANDOFF` (`USER_ACTION_REQUIRED`) and gives you the direct official TTD portal link to complete the booking manually on your device.

7. **Can the architecture support two independent TTD accounts safely?**  
   **Yes.** `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT` are bound to separate `ttdAccountId` values, separate Firestore workflows, separate remote browser contexts, and separate `bookingRecords` queries.

8. **What services and environment variables must be configured?**  
   - Managed Remote Browser Provider (e.g., **Browserbase** or **Browserless** / **Steel Cloud**)
   - `REMOTE_BROWSER_PROVIDER` (e.g., `browserbase` or `cdp`)
   - `REMOTE_BROWSER_API_KEY` (stored as Cloud Run env/secret)
   - `REMOTE_BROWSER_PROJECT_ID` (if required by provider)
   - Existing `USE_FIRESTORE=true`, `OWNER_EMAIL`, `SCHEDULER_SECRET`

9. **Which option is most suitable for a single-owner personal application?**  
   **Option B (Cloud Run + Managed Remote Browser/CDP Service)**. TTD quota releases happen a few days per month (~2–10 hours of active booking time). Paying only for active session minutes—with zero VM maintenance—is vastly superior to maintaining a 24/7 VNC/Chromium server (Option C).

---

## 4. Recommended Architecture (Option B)

```mermaid
flowchart LR
    User["User (Android Chrome / Desktop Browser)"]
    CF["Cloud Run: TTD Seva Companion (React 19 + Express + AgentService)"]
    FS[("Firestore: ttd-seva-db (bookingSessions, bookingRecords, ttdAccounts)")]
    RBP["Managed Remote Browser Provider (Isolated Chromium + Live View)"]
    TTD["Official TTD Portal (ttdevasthanams.ap.gov.in)"]

    User -->|"1. Firebase Auth + Commands / Approval"| CF
    CF <-->|"2. Persist 24-State Workflow & Session IDs"| FS
    CF -->|"3. Create Isolated Context & ConnectOverCDP (wss://)"| RBP
    RBP <-->|"4. Legitimate Navigation & DOM State"| TTD
    User <-->|"5. HTTPS Live View (OTP / CAPTCHA / Payment)"| RBP
```

---

## 5. Proposed Technology Stack

- **Web App & Orchestrator:** Existing React 19 + MUI + Express + TypeScript on Cloud Run (`nodejs22`).
- **State & Memory:** Existing Firestore (`ttd-seva-db`) with composite index `CICAgOjXh4EK` (`READY`).
- **Remote Browser & Live View:** Managed CDP browser provider (e.g., **Browserbase** — native `connectOverCDP`, persistent per-account Contexts, and built-in Live View iframe/URL for mobile & desktop).
- **Playwright Client:** Existing `playwright` (`^1.50.1`) in `server/package.json` using `chromium.connectOverCDP()`.

---

## 6. Cost Analysis (INR/month)

*Exchange rate assumption for USD-billed cloud/browser services: **1 USD ≈ ₹85** (clearly marked estimates vs. verified GCP Starter/Free Tier behavior).*

| Component | Low-Usage Personal (≈ 2 hrs/mo, 4 sessions) | Moderate-Usage Personal (≈ 10 hrs/mo, 20 sessions) | Pricing Basis |
|---|---|---|---|
| **Cloud Run (`ttd-seva-companion`, `max=1`, `512Mi`)** | **₹0** | **₹0 – ₹150** | Verified GCP free tier (2M requests, 180k vCPU-sec, 360k GiB-sec/mo) |
| **Firestore (`ttd-seva-db`)** | **₹0** | **₹0 – ₹50** | Verified GCP free tier (50k reads, 20k writes, 1 GiB/mo) |
| **GitHub Actions Cron (45-min monitor)** | **₹0** | **₹0** | Verified GitHub free tier (public repo / free minutes) |
| **Option B: Managed Remote Browser (e.g., Browserbase)** | **₹0** *(Developer Free Tier: 1 browser hr/mo)* to **₹425** | **₹1,275 – ₹1,700** *($15–$20/mo estimated plan)* | Estimate based on public managed browser tiers ($0 free / ~$20 starter) |
| **Option B: Network Traffic (Live View + API)** | **₹0 – ₹50** | **₹50 – ₹150** | Estimate (WebRTC/screencast ~50–200 MB/hr; GCP 1 GiB free egress) |
| **Option B Total (Estimated)** | **₹0 – ₹475 / month** | **₹1,325 – ₹2,050 / month** | **Recommended** |
| **Option C Comparison (Self-Hosted GCE `e2-medium` + Disk + Egress)** | **₹2,300 – ₹3,200 / month** | **₹2,500 – ₹3,600 / month** | Estimate (~$25–$35/mo VM even when idle + ops overhead) |

---

## 7. Implementation Phases & Migration Impact

### Migration Impact on Existing Code
- **`server/src/modules/CloudBrowserAgent.ts`**: Add `RemoteBrowserProvider` adapter to create/reuse per-account Contexts (`primaryContextId` / `secondaryContextId`), retrieve the provider's `remoteStreamUrl` (Live View), and reconnect to existing `wsEndpoint` after Cloud Run restarts.
- **`server/src/modules/TTDAccountManager.ts`**: Store non-sensitive `browserContextId` per TTD account in `ttdAccounts`.
- **`client/src/components/AgenticBookingView.tsx`**: Render an embedded Live View panel / mobile-friendly "Open Live Remote Browser" action when `browserSession.remoteStreamUrl` is present, alongside the existing `MANUAL_HANDOFF` fallback.
- **No breaking changes** to `BookingWorkflowEngine.ts` (24-state machine), `ServiceBookingRules.ts`, `AgentService.ts` (18 tools), or existing Firestore collections.

### Implementation Phases
1. **Phase 1 — Provider Adapter & Context Isolation:** Implement `RemoteBrowserProvider` in `CloudBrowserAgent.ts` with per-account Context IDs (`PRIMARY_ACCOUNT` / `SECONDARY_ACCOUNT`) and `connectOverCDP` reconnection.
2. **Phase 2 — Live View UI & HITL Flow:** Update `AgenticBookingView.tsx` to display the Live View stream for Android/desktop OTP, CAPTCHA, and payment interaction.
3. **Phase 3 — Mocked & Staging Verification:** Verify session survival across simulated Cloud Run restarts, OTP pause/resume, 403 manual handoff, and two-account cookie isolation.
4. **Phase 4 — Production Deployment & Safe Portal Check:** Deploy with `REMOTE_BROWSER_API_KEY` and perform read-only verification on `ttdevasthanams.ap.gov.in`.

---

## 8. Deployment Prerequisites, Risks & Limitations

- **Prerequisites:** Account with a managed CDP browser provider (e.g., Browserbase), `REMOTE_BROWSER_API_KEY` + `REMOTE_BROWSER_PROJECT_ID` configured on Cloud Run.
- **Risks & Limitations:**
  - **TTD WAF / Rate Limits:** Official TTD servers may still challenge datacenter IPs with CAPTCHA, queue pages, or HTTP 403/429. `CloudBrowserAgent` handles this gracefully via `MANUAL_HANDOFF` and never attempts bypasses.
  - **Payment Security:** Payment must always be completed personally by you in the Live View or official portal tab; card/UPI credentials are never captured or stored.
  - **Provider Quota:** Ensure sufficient remote browser session minutes before major monthly TTD quota release windows (21st–25th of each month).
