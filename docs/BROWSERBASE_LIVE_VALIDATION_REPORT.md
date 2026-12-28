# Browserbase Live Validation Report — TTD Seva Companion

**Date:** 2026-12-28  
**Commit:** `e94d482`  
**GCP Project / Region:** `subtle-ellipse-ntpdm` / `asia-southeast1`  
**Deployment Status:** **NOT DEPLOYED** (Stopped at Phase 1 per policy due to Secret Manager unavailability)

---

## 1. Phase 1 — Credential Configuration (`BLOCKED / NOT CONFIGURED`)

| Check | Status | Evidence |
|---|---|---|
| Google Secret Manager (`secretmanager.googleapis.com`) | **NOT ENABLED** | `gcloud secrets list --project=subtle-ellipse-ntpdm` returned: `API [secretmanager.googleapis.com] not enabled on project [subtle-ellipse-ntpdm]`. |
| `BROWSERBASE_API_KEY` | **NOT CONFIGURED** | Not present in environment or Cloud Run revision `ttd-seva-companion-00004-clv`. |
| `BROWSERBASE_PROJECT_ID` | **NOT CONFIGURED** | Not present in environment or Cloud Run revision `ttd-seva-companion-00004-clv`. |
| Secret handling compliance | **PASS** | Did not ask user to paste credentials into chat or source files, and did not silently fall back to an insecure alternative. |

---

## 2. Phase 2 — Harmless Live Validation (`https://example.com`) (`NOT EXECUTED`)

Because `secretmanager.googleapis.com` is disabled on `subtle-ellipse-ntpdm` and Browserbase credentials are not configured, live validation against `https://example.com` could not be executed:

| Validation Item | Status |
|---|---|
| 1. Browserbase session creation | **NOT EXECUTED** (Missing `BROWSERBASE_API_KEY` / `BROWSERBASE_PROJECT_ID`) |
| 2. Playwright CDP connection | **NOT EXECUTED** (Verified with mocked CDP in `remote-browser-provider.test.ts`) |
| 3. Browser navigation (`https://example.com`) | **NOT EXECUTED** |
| 4. Live View URL generation | **NOT EXECUTED** (Verified with mocked provider in `remote-browser-provider.test.ts`) |
| 5. Live View interaction | **NOT EXECUTED** |
| 6. Android Chrome compatibility | **NOT EXECUTED** |
| 7. Desktop browser compatibility | **NOT EXECUTED** |
| 8. Session persistence & reconnection | **PASS (Mocked)** / **NOT EXECUTED (Live Browserbase)** |
| 9. Session expiration & cleanup | **PASS (Mocked)** / **NOT EXECUTED (Live Browserbase)** |
| 10. Provider outage handling (`MANUAL_HANDOFF`) | **PASS (Mocked)** |

---

## 3. Phase 3 — Security Validation (`PASS` in Automated Suite)

All security controls were verified in `npm test` (`25/25` tests passing):
- **Firebase authentication:** `requireFirebaseAuth` enforces single-owner `OWNER_EMAIL` / `OWNER_UID` with `allowLocalDevAuthBypass === false` in production.
- **Session ownership:** `GET /api/browser-sessions/:id`, `/live-view`, `/reconnect`, and `/resume` verify `session.ownerId === req.user.uid`.
- **Account isolation:** Separate `contextId`s, workflows, booking histories, and safety locks for `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT`.
- **Short-lived Live View access:** 5-minute TTL URLs fetched on demand and never persisted in Firestore.
- **Zero exposed keys/CDP credentials:** `wsEndpoint` and `BROWSERBASE_API_KEY` are never stored in Firestore or returned to frontend JS; `redactSensitiveUrl()` strips tokens from logs.
- **Safety lock enforcement & zero 403/429 retries:** `TTD_ACCOUNT_SAFETY_LOCK` verified across `createSession`, `navigateAndInspect`, `getAuthorizedLiveView`, `reconnectSession`, and `resumeAfterHuman` with zero retries.

---

## 4. Estimated Monthly Costs (INR)
- **Cloud Run + Firestore (`ttd-seva-db`) + GitHub Actions:** ₹0 – ₹200 / month (within free tiers for personal use).
- **Browserbase:** ₹0 / month (Free tier) or ~₹1,700 / month (`$20/mo` Developer plan, 100 browser hours included).

---

## 5. Unresolved Issues & How to Proceed
1. **Secret Manager Unavailable:** `secretmanager.googleapis.com` is not enabled on `subtle-ellipse-ntpdm` (Starter Tier).
2. **Options to Unblock:**
   - Enable `secretmanager.googleapis.com` (if billing/tier permits) so `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` can be stored in Secret Manager and mounted into Cloud Run via service identity, **or**
   - Configure `BROWSERBASE_API_KEY` and `BROWSERBASE_PROJECT_ID` directly in Cloud Run environment variables via Google Cloud Console (without pasting secrets into chat), **or**
   - Deploy `e94d482` in `manual-handoff` mode (which already works without Browserbase credentials) and add Browserbase later.
