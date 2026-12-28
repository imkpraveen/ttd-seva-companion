# TTD Seva Companion – AI Devotee Assistance & Release Monitoring Platform

A production-quality, privacy-first full-stack platform that monitors official Tirumala Tirupati Devasthanams (TTD) announcements (`news.tirumala.org`, `tirumala.org`, `ttdevasthanams.ap.gov.in`), tracks Darshan, Arjitha Seva, Voluntary Srivari Seva, Accommodation, Festival, and e-DIP release dates in `Asia/Kolkata` (IST), provides a multilingual (English, Telugu, Tamil) tool-based AI assistant, and guides devotees through permitted booking preparation.

- **Live Application:** https://ttd-seva-companion.cloud.run/
- **Audit Report:** [AUDIT_REPORT.md](./AUDIT_REPORT.md)

---

## Architecture

- **Frontend (`client/`):** React 19 + TypeScript + Material UI (Google Material Design 3 — Warm Ivory, Deep Maroon `#6D1D2B`, Subtle Gold `#C59B27`, Light/Dark modes, mobile bottom navigation, collapsible desktop sidebar).
  - 9 Views: **Dashboard**, **AI Assistant**, **Release Calendar**, **Booking Preparation**, **Booking History**, **Devotee Profiles**, **Notification Settings**, **TTD Knowledge Centre**, and **Pilgrimage Planner**.
- **Backend (`server/`):** Node.js 22 + Express + TypeScript.
  - **Stateless Cloud Run Web Service** (`server/src/index.ts`): Serves API + built React SPA without in-process cron in production.
  - **Decoupled Monitor Worker** (`server/src/worker.ts`) & **Protected Scheduler Endpoint** (`POST /api/internal/monitor/run`): Uses `DistributedLockManager` (`monitor_locks` in Firestore / SQLite) so multiple Cloud Run instances never run duplicate monitoring jobs or send duplicate notifications.
  - **Release Intelligence:** `TTDServiceClassifier`, `ReleaseDateExtractor` (never invents dates; flags ambiguous items as `needs_verification`), `AnnouncementMonitor`, and `SourceVerificationManager`.
  - **Multilingual AI Orchestrator (`AgentService.ts`):** Tool-based orchestration across English, Telugu, and Tamil with official citations (`TTDKnowledgeBase.ts`) and honest unavailable fallbacks.
  - **Security:** Firebase Auth (Google Sign-In) with ID token verification (`requireFirebaseAuth`), Firestore Security Rules (`firestore.rules`), AES-256-GCM local encryption for local dev, and strict rejection of Aadhaar, passwords, OTPs, and payment cards.

---

## Running Locally (Development)

```bash
cp .env.example .env
npm install && npm --prefix server install && npm --prefix client install
npm run dev
```
- Enable `ENABLE_LOCAL_CRON=true` in `.env` if you want in-process 45-minute cron checks during local single-machine runs.
- Run all unit & API integration tests:
  ```bash
  npm test
  ```
- Run Firestore security rules lint:
  ```bash
  npx eslint firestore.rules
  ```

---

## Google Cloud Deployment

1. **Build & Prune:**
   ```bash
   npm run build
   npm --prefix server prune --omit=dev
   ```
2. **Deploy Security Rules to Firestore Enterprise (`ttd-seva-db`):**
   ```bash
   gcloud alpha firebase security-rules release "cloud.firestore/ttd-seva-db" \
     --source=firestore.rules --project=<PROJECT_ID> --quiet
   ```
3. **Deploy Stateless Web App to Cloud Run:**
   ```bash
   CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy ttd-seva-companion \
     --project=<PROJECT_ID> --source . --no-build --base-image=nodejs22 --run-upload \
     --region=asia-southeast1 --allow-unauthenticated \
     --max=1 --no-cpu-boost \
     --set-env-vars NODE_ENV=production,TZ=Asia/Kolkata,MONITOR_INTERVAL_MINUTES=45 \
     --labels=managed-by=antigravity --quiet
   ```
4. **Scheduled Monitoring (Decoupled from Web Process):**
   - Configure **Cloud Scheduler** (every 45 minutes, timezone `Asia/Kolkata`) to `POST https://ttd-seva-companion.cloud.run/api/internal/monitor/run` with `X-Scheduler-Secret` (stored in Secret Manager on billed projects, or `SCHEDULER_SECRET` env var), **or** run `node server/dist/worker.js` as a **Cloud Run Job**.
