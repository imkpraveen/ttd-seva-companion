# TTD Seva Companion — Implementation Roadmap

| Phase | Scope | Status |
|---|---|---|
| **Phase 1** | Complete technical audit (`docs/`), single-owner UID/email allowlist, protect all private API routes, strict CORS, rate limiting, structured JSON Cloud Logging | In Progress |
| **Phase 2** | `DataRepository` abstraction (`SqliteRepository` + `FirestoreRepository` for `ttd-seva-db`), persist booking sessions, preparations, conversations, memory, and system health | Planned |
| **Phase 3** | Monitoring reliability, `awaiting_announcement` status, notification priorities (`CRITICAL`/`IMPORTANT`/`INFORMATIONAL`/`SYSTEM`), delivery retries & history | Planned |
| **Phase 4** | Tool-driven AI agent (11 validated tools, EN/TE/TA, clarification on ambiguity) + `MemoryManager` | Planned |
| **Phase 5** | Stateful booking preparation (`DRAFT`..`CONFIRMED`), field validation, portal handoff | Planned |
| **Phase 6** | PWA (`manifest.webmanifest`, safe service worker), mobile bottom nav (`Home \| Releases \| AI \| Bookings \| Profile`), System Health view | Planned |
| **Phase 7** | Comprehensive test suite, production build, deployment plan approval, and Cloud Run deploy | Planned |
