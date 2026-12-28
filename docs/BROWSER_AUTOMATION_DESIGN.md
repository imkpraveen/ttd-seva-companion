# Browser Automation Design — TTD Seva Companion

## 1. Design Principles
- **No Stealth / No Bypass**: Never uses stealth plugins, never bypasses CAPTCHA, OTP, queues, or rate limits.
- **Per-Account Context Isolation**: Each session is bound to a single `ttdAccountId` and `accountRole` (`PRIMARY_ACCOUNT` or `SECONDARY_ACCOUNT`). Cookies and storage are never shared across accounts.
- **Cloud Run & Mobile Accessibility**: Since server-side Chromium is not directly visible on an Android phone, `CloudBrowserAgent` supports:
  1. **Remote CDP (`playwright-cdp`)** via `BROWSER_WS_ENDPOINT` with `BROWSER_VIEWER_BASE_URL` for live remote streaming.
  2. **HTTP/DOM Inspector (`http-dom-inspector`)** in standard Cloud Run containers without Chromium.
  3. **Graceful Manual Handoff (`manual-handoff`)** whenever HTTP 403/429, WAF, or network blocks are encountered.

## 2. Human-in-the-Loop Pause States
`inspectHtmlForState()` detects portal prompts and pauses the session (`PAUSED_FOR_HUMAN`):
- `OTP_REQUIRED`
- `CAPTCHA_REQUIRED`
- `AUTHENTICATION_REQUIRED`
- `USER_ACTION_REQUIRED`

## 3. Session Lifecycle & Persistence
- Sessions are persisted under `booking_` keys in `DataRepository.saveBookingSession(...)` (Firestore `bookingSessions` in production) with a 30-minute TTL (`expiresAt`).
- Cloud Run restarts recover active sessions from Firestore without losing workflow state.
