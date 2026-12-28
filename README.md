# TTD Seva Companion – AI Booking & Release Monitoring Agent

A personal, privacy-first full-stack application that monitors official Tirumala Tirupati Devasthanams (TTD) announcements (`news.tirumala.org`, `tirumala.org`, `ttdevasthanams.ap.gov.in`), tracks Darshan, Arjitha Seva, Voluntary Seva, Accommodation, Festival, and e-DIP release dates in `Asia/Kolkata` (IST), sends proactive notifications, and assists with permitted guided booking steps.

## Architecture

- **Frontend (`client/`)**: React 19 + TypeScript + Material UI (Google Material Design 3 inspired theme).
  - **Dashboard**: Upcoming TTD releases (`Confirmed` vs `Tentative`), Next Booking Reminder with `Confirm` / `Remind Later` / `Skip` actions, Today's Notifications, Booking Activity, and an interactive Natural-Language **Ask TTD Seva Companion** bar.
  - **Release Calendar**: Monthly view of Darshan releases, Seva releases, registration deadlines, and payment deadlines.
  - **My Preferences**: Multiple booking profiles stored locally with AES-256-GCM encryption and explicit user consent.
  - **Booking History**: Confirmed bookings, pending payments, failed attempts, and manual payment verification.
  - **Notification Settings**: 1-day reminders, 30-minute reminders, release-live alerts, Desktop (SSE + Web Notification), Email (SMTP), and Telegram toggles.
  - **Source Verification**: Official source URLs, last checked timestamps, HTTP status, and configurable TTD Service Catalogue.
- **Backend (`server/`)**: Node.js 22 + Express + TypeScript + SQLite (`node:sqlite`) + `node-cron` + `cheerio` + `playwright`.
  - `AnnouncementMonitor`: Polite 30–60 minute interval polling with retry/backoff, SHA-256 deduplication, and `release_history` change detection.
  - `TTDServiceClassifier` & `ReleaseDateExtractor`: English & Telugu announcement classification and IST date/time extraction (with optional OpenAI-compatible LLM enhancement).
  - `NotificationManager`: Deduplicated 1-day, 30-min, and release-live alerts over Desktop SSE, SMTP Email, and Telegram.
  - `UserPreferenceManager`: AES-256-GCM encrypted local storage with strict guardrails rejecting Aadhaar numbers, OTPs, passwords, and card numbers.
  - `BookingAssistant`: Guided workflow & permitted Playwright navigation that always pauses for direct TTD login, explicit final approval, and user-controlled payment.

## Running Locally

1. **Copy environment configuration**:
   ```bash
   cp .env.example .env
   ```
2. **Install dependencies**:
   ```bash
   npm install && npm --prefix server install && npm --prefix client install
   ```
3. **Run in development mode** (backend on `:3001`, frontend on `:5173`):
   ```bash
   npm run dev
   ```
4. **Run tests**:
   ```bash
   npm test
   ```
5. **Production build & single-port start**:
   ```bash
   npm run build
   npm start
   ```

## Continuous Background Deployment

To run continuously in the background on Linux (so 30–60 minute release monitoring and reminders run 24/7):

1. Build both server and client: `npm run build`
2. Run with **PM2** or **systemd**:
   ```bash
   # Using PM2
   pm2 start server/dist/index.js --name ttd-seva-companion
   pm2 save && pm2 startup
   ```
   Or create a `systemd` unit (`/etc/systemd/system/ttd-seva-companion.service`) pointing `ExecStart=/usr/bin/node /path/to/ttd-seva-companion/server/dist/index.js` with `Environment=TZ=Asia/Kolkata`.
