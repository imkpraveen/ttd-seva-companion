# TTD Seva Companion — Technical Audit Report

**Date:** 2026-12-28  
**Scope:** Full-stack codebase (`client/`, `server/`, `firestore.rules`, Cloud Run & Firebase config)

---

## Executive Summary

The existing application provides a solid MVP foundation (SQLite persistence, AES-256-GCM local encryption, basic English/Telugu classification, Material UI dashboard, and Cloud Run deployment). However, moving from MVP to a **production-quality, multi-instance Cloud Run + Firebase platform** reveals critical architectural, security, and correctness gaps—most notably **in-process cron scheduling**, **ephemeral SQLite state on Cloud Run**, **unauthenticated Express routes**, and **date-extraction fallback that could invent today's date**.

---

## P0 — Critical (Must Fix Before Production)

| ID | Area | Finding | Impact | Remediation |
|---|---|---|---|---|
| **P0-1** | Cloud Architecture | `node-cron` runs inside the Cloud Run web server (`server/src/index.ts`). | Cloud Run scales to zero (jobs stop) and scales to N instances (duplicate scraping & duplicate alerts). | Extract monitoring into a standalone worker (`server/src/worker.ts`) + protected `POST /api/internal/monitor/run` endpoint with a distributed lock (`monitor_locks`), triggered by Cloud Scheduler / Cloud Run Jobs. |
| **P0-2** | Data Persistence | Backend modules write to local SQLite (`server/data/ttd-companion.db`) while Cloud Run containers are ephemeral. | All releases, notification dedup keys, and source checks reset on every revision or cold start. | Add Firestore Enterprise (`ttd-seva-db`) backend store (`FirestoreStore`) when running on Cloud Run, keeping SQLite for local dev/tests. |
| **P0-3** | Security / Auth | Mutating Express routes (`/api/profiles`, `/api/bookings`, `/api/settings/notifications`, `/api/releases/ingest`) do not verify Firebase ID tokens. | Any unauthenticated caller can read or mutate backend state. | Add `requireFirebaseAuth` middleware (`firebase-admin/auth`) for user-scoped routes and `requireSchedulerAuth` for internal monitor triggers. |
| **P0-4** | Release Accuracy | `ReleaseDateExtractor.ts` falls back to `toIstDateString()` when no date is parsed (`parseDate(...) || toIstDateString()`). | Invents today's date as a release date for ambiguous announcements. | Remove fallback to today's date; return `releaseDate: null` and flag `confirmationStatus: 'needs_verification'` when date/time is ambiguous. |

---

## P1 — High Priority

| ID | Area | Finding | Impact | Remediation |
|---|---|---|---|---|
| **P1-1** | AI Assistant | `AgentService.ts` uses simple regexes, lacks Tamil support, has no tool orchestration, and lacks source citations. | Cannot handle travel planning, booking rules, or Tamil queries; no citation grounding. | Implement tool-based AI orchestrator (`searchReleases`, `getServiceRules`, `prepareBooking`, `scheduleReminder`, `getPilgrimageGuide`) supporting **English, Telugu, and Tamil** with explicit citations and honest "unavailable" fallbacks. |
| **P1-2** | Booking Assistant | `BookingAssistant.ts` statically imports `playwright` (unavailable on Cloud Run) and lacks pre-flight validation. | Fails browser launch in Cloud Run; minimal field validation. | Lazy-load Playwright only for local desktop; build full web-first **Booking Preparation** workflow with field validation, checklist, and explicit approval gate. |
| **P1-3** | UI/UX & Mobile | `client/src/App.tsx` is a 944-line monolith with fixed desktop drawer, no mobile bottom nav, no dark mode, and missing Knowledge Centre & Pilgrimage Planner. | Poor mobile usability; missing core devotee views. | Modularize into 9 views with M3 theme (Warm Ivory, Deep Maroon `#6D1D2B`, Subtle Gold `#C59B27`), Light/Dark mode toggle, mobile bottom navigation, and collapsible desktop sidebar. |
| **P1-4** | Release Parsing | `AnnouncementMonitor.ts` does not extract `<time>` / `article:published_time` metadata or queue ambiguous items for human verification. | Missing publication timestamps and human-in-the-loop verification. | Extract publication dates from HTML meta/time tags and add `needs_verification` status + verify endpoint. |

---

## P2 — Medium Priority

| ID | Area | Finding | Impact | Remediation |
|---|---|---|---|---|
| **P2-1** | Testing | Only 6 backend unit tests exist; no API integration tests, timezone edge-case tests, or frontend tests. | Regressions can slip into API routes, UI, or IST date math. | Add comprehensive backend API, IST timezone, security, extraction, and frontend component tests. |
| **P2-2** | Docs & Config | `README.md` does not reflect Cloud Run + Cloud Scheduler + Firestore architecture. | Confusing deployment and local vs prod config. | Separate dev/prod config cleanly and update `README.md` with full GCP deployment instructions. |
