# Agentic Booking Architecture — TTD Seva Companion

## 1. Overview
TTD Seva Companion operates as a **single-owner, cloud-hosted, human-supervised AI booking agent** running on Google Cloud Run (`asia-southeast1`) with Firestore (`ttd-seva-db`) as the production source of truth.

## 2. Core Components
- **`AgentService` (`server/src/modules/AgentService.ts`)**: Exposes 18 Zod-validated AI tools covering service discovery, rule inspection, two-account selection, release checking, browser session creation, HITL pause/resume, explicit approval gating, payment handoff, and confirmation verification.
- **`BookingWorkflowEngine` (`server/src/modules/BookingWorkflowEngine.ts`)**: Implements the 24-state persistent state machine stored in Firestore (`bookingSessions` collection) with idempotency keys (`idempotencyKeys[]`) and strict transition guards.
- **`CloudBrowserAgent` (`server/src/modules/CloudBrowserAgent.ts`)**: Manages isolated per-account browser sessions (`PRIMARY_ACCOUNT` / `SECONDARY_ACCOUNT`) via Playwright CDP (`BROWSER_WS_ENDPOINT`), local Playwright when enabled, or HTTP/DOM inspection + graceful `MANUAL_HANDOFF` on Cloud Run.
- **`ServiceBookingRules` (`server/src/modules/ServiceBookingRules.ts`)**: Deterministic metadata for all 13 TTD services (Arjitha Sevas, ₹300 SED, Sarva/Divya Darshan, Srivari Seva, Accommodation, e-DIP).
- **`TTDAccountManager` (`server/src/modules/TTDAccountManager.ts`)**: Strict isolation between `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT`.

## 3. Security & Human-in-the-Loop Boundaries
1. **Single-Owner Auth**: Every `/api/workflows*` and `/api/browser-sessions*` endpoint requires `requireFirebaseAuth` with UID allowlisting.
2. **Zero Credential Storage**: Never stores TTD passwords, OTPs, Aadhaar numbers, or payment-card details.
3. **Explicit Approval Gate**: `BOOKING_SUBMITTED` cannot be entered unless `userApprovedSubmission === true`.
4. **Official Confirmation Gate**: `CONFIRMED` cannot be entered without `bookingReference` and `confirmationEvidence`.
