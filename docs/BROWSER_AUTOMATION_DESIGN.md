# Browser Automation Design — TTD Seva Companion

## 1. Design Principles
- **No Stealth / No Bypass**: Never uses stealth plugins, never bypasses CAPTCHA, OTP, queues, or rate limits.
- **Replaceable Remote Provider (`RemoteBrowserProvider`)**: `server/src/modules/RemoteBrowserProvider.ts` abstracts **Browserbase** (`BrowserbaseRemoteBrowserProvider`) and generic CDP (`GenericCdpRemoteBrowserProvider`).
- **Per-Account Context Isolation**: `CloudBrowserAgent` creates and persists a separate provider `contextId` per `(ownerId, ttdAccountId)` (`PRIMARY_ACCOUNT` vs `SECONDARY_ACCOUNT`). Cookies and localStorage are never shared across accounts.
- **Security**: Raw `wsEndpoint` URLs and `BROWSERBASE_API_KEY` are never persisted in Firestore or returned to frontend JavaScript. Short-lived Live View URLs are served exclusively via `GET /api/browser-sessions/:id/live-view` after `requireFirebaseAuth` and owner validation.

## 2. Human-in-the-Loop Pause States & Reconnection
- `inspectHtmlForState()` detects `OTP_REQUIRED`, `CAPTCHA_REQUIRED`, and `AUTHENTICATION_REQUIRED` and pauses (`PAUSED_FOR_HUMAN`).
- Users interact via the responsive Live View `<iframe>` in `AgenticBookingView.tsx` on Android Chrome or desktop browsers, then resume the workflow.
- `POST /api/browser-sessions/:id/reconnect` reconnects `chromium.connectOverCDP()` to the active remote session after a Cloud Run restart.
- If the provider is unconfigured or unavailable, or if TTD returns HTTP 403/429, `CloudBrowserAgent` switches gracefully to `MANUAL_HANDOFF`.
