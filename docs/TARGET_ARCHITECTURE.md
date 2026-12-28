# TTD Seva Companion — Target Cloud Architecture

## 1. Architectural Style
**Modular Monolith on Google Cloud**, designed strictly for a **single personal owner** (`praveenkumarkaruppan@gmail.com` / authorized Firebase UID).

```text
[Android / Desktop / Tablet PWA]
        │  HTTPS + Firebase ID Token
        ▼
[Cloud Run Service: ttd-seva-companion (asia-southeast1)]
  ├── Single-Owner Auth Guard (Firebase Admin verifyIdToken + OWNER_UID/EMAIL allowlist)
  ├── Strict Origin CORS + Sliding-Window Rate Limiter + Correlation IDs
  ├── Modular Services:
  │     ├── AgentService (OpenAI Structured Tool Calling + Deterministic Fallback + EN/TE/TA)
  │     ├── MemoryManager (Persistent Personal Preferences & Conversations)
  │     ├── ReleaseIntelligence (Classifier, Deterministic Extractor, Change Detector)
  │     ├── BookingPreparationService (Stateful Workflow: DRAFT -> CONFIRMED)
  │     └── NotificationEngine (CRITICAL/IMPORTANT/INFO/SYSTEM + Retries + Dedup)
  └── DataRepository Abstraction
        ├── Production: Google Cloud Firestore Enterprise (ttd-seva-db)
        └── Local/Test: SQLite (node:sqlite)

[Cloud Scheduler (every 45m, Asia/Kolkata)]
        │  Authenticated Trigger (OIDC / X-Scheduler-Secret)
        ▼
[POST /api/internal/monitor/run] or [Cloud Run Job: server/dist/worker.js]
        │  DistributedLockManager (monitor_locks in Firestore)
        ▼
[news.tirumala.org | tirumala.org | ttdevasthanams.ap.gov.in]
```

## 2. Firestore Collections (`ttd-seva-db`)
- `users`, `devoteeProfiles`, `ttdServices`, `announcements`, `releaseEvents`, `releaseHistory`, `notificationPreferences`, `notificationHistory`, `bookingPreparations`, `bookingSessions`, `bookingRecords`, `agentConversations`, `agentMemory`, `scheduledTasks`, `systemHealth`, `monitor_locks`.

## 3. Infrastructure Justification
- **Cloud Run:** Stateless autoscaling HTTPS hosting with zero idle cost.
- **Cloud Scheduler + Cloud Run Job / Internal Endpoint:** Ensures monitoring runs 24/7 even when the user's laptop/phone is off, without duplicate runs across instances.
- **Firestore Enterprise (`ttd-seva-db`):** Shared persistent state between API instances and background monitor jobs.
- **Secret Manager (for billed/BYOP projects):** Stores `OPENAI_API_KEY`, `SMTP_PASS`, `TELEGRAM_BOT_TOKEN`, `SCHEDULER_SECRET` outside source code; on Starter Tier, configured via Cloud Run env vars without hardcoding in git.
- **Cloud Logging & Error Reporting:** Structured JSON logs (`severity`, `correlationId`, `uid`) emitted to stdout/stderr.
