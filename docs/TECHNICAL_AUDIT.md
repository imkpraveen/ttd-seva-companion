# TTD Seva Companion — Complete Technical Audit

**Repository:** `https://github.com/imkpraveen/ttd-seva-companion`  
**Live Deployment:** `https://ttd-seva-companion.cloud.run/`  
**Purpose:** Single-owner personal cloud-hosted AI booking & release monitoring agent.

---

## 1. Current State Inspection Summary

| Layer | Actual Implemented State | Gaps Identified |
|---|---|---|
| **Frontend** | React 19 + MUI 6 + Vite SPA (`client/src/App.tsx`), Firebase Auth Google Sign-In (`client/src/firebase.ts`), Firestore sync for profiles/bookings (`client/src/services/firestoreSync.ts`). | Not a PWA (missing manifest & safe service worker); mobile bottom nav does not match `Home \| Releases \| AI \| Bookings \| Profile`; no dedicated System Health dashboard or persistent AI conversation/memory UI. |
| **Backend API** | Express 5 (`server/src/routes/api.ts`) with `requireFirebaseAuth` on some mutating routes and `requireSchedulerAuth` on `/api/internal/monitor/run`. | **No single-owner UID/email allowlist** (any Google account could pass `verifyIdToken`); several private routes (`GET /api/notifications`, `POST /api/agent/query`, `POST /api/assistant/*`, `GET /api/bookings`, `GET/PUT /api/settings/notifications`) are unauthenticated; `cors()` allows `*`; no rate limiting; `BookingAssistant` stores sessions in an in-memory `Map` (lost on Cloud Run restart). |
| **Database** | SQLite (`node:sqlite`) in `server/src/db/database.ts` for announcements, notifications, bookings, source checks, and local encrypted profiles; `DistributedLockManager` supports Firestore transactions. | Backend modules read/write local SQLite rather than a shared Firestore repository, causing ephemeral data loss across Cloud Run revisions/restarts. |
| **Monitoring** | `AnnouncementMonitor.ts` + `ReleaseDateExtractor.ts` + `TTDServiceClassifier.ts` + decoupled `worker.ts` & `/api/internal/monitor/run`. | `seedBaselineTentativeSchedule()` runs on empty DB; needs `awaiting_announcement` status, richer notification categories (`CRITICAL`, `IMPORTANT`, `INFORMATIONAL`, `SYSTEM`), and delivery retry tracking. |
| **AI Agent** | `AgentService.ts` supports EN/TE/TA regex/keyword matching + citations + `TTDKnowledgeBase.ts`. | Lacks OpenAI structured tool calling for all 11 tools, lacks explicit clarification prompts when ambiguous, and lacks persistent `agentMemory` / `agentConversations`. |
| **Observability** | Basic console logger with PII redaction (`server/src/utils/logger.ts`) and `/api/health`. | Not Cloud Logging structured JSON (`severity`, `correlationId`); no real-time metrics for AI latency/failures, extraction failures, or notification delivery failures. |

---

## 2. Prioritized Findings

### P0 — Critical
1. **Missing Single-Owner UID Allowlist:** `requireFirebaseAuth` accepts any valid Firebase Google token rather than restricting to the owner's authorized UID/email.
2. **Unprotected Private Routes:** `GET /api/bookings`, `POST /api/bookings`, `PATCH /api/bookings/:id`, `GET /api/notifications`, `POST /api/assistant/*`, `POST /api/agent/query`, `POST /api/releases/check`, and `GET/PUT /api/settings/notifications` lack `requireFirebaseAuth`.
3. **Ephemeral Backend Persistence on Cloud Run:** `BookingAssistant` uses an in-memory `Map` for `bookingSessions`, and backend services persist to ephemeral SQLite instead of Firestore (`ttd-seva-db`).
4. **Permissive CORS & Missing Rate Limiting:** `app.use(cors())` allows any origin; no rate limiting exists on AI or API endpoints.

### P1 — Important
1. **No Persistent AI Memory & Tool Orchestration:** `AgentService` lacks structured LLM tool calling (with deterministic fallback), clarification on ambiguity, and persistent cross-device `agentMemory`.
2. **Notification Reliability & Prioritization:** Missing `CRITICAL` / `IMPORTANT` / `INFORMATIONAL` / `SYSTEM` prioritization and exponential-backoff delivery retry tracking.
3. **Booking State Machine:** `BookingAssistant` needs full `DRAFT -> PREPARING -> READY -> AWAITING_USER -> IN_PROGRESS -> CONFIRMED | FAILED | CANCELLED` persisted states.
4. **PWA Support:** Missing `manifest.webmanifest` and safe service worker for Android/Desktop installation.

### P2 — Enhancement
1. **Cloud Logging & System Health Dashboard:** Structured JSON logging with `correlationId` and real operational health telemetry UI.
2. **Expanded Test Coverage:** Auth allowlist tests, rate-limit tests, repository persistence tests, booking state-machine tests, and frontend component tests.
