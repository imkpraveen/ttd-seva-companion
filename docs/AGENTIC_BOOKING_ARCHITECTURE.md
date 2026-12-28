# Agentic Booking Architecture — TTD Seva Companion

## 1. Overview
TTD Seva Companion operates as a **single-owner, cloud-hosted, human-supervised AI booking agent** running on Google Cloud Run (`asia-southeast1`) with Firestore (`ttd-seva-db`) as the production source of truth and **Browserbase** (`RemoteBrowserProvider`) for managed remote Chromium + Live View.

## 2. Core Components
- **`AgentService` (`server/src/modules/AgentService.ts`)**: Exposes 18 Zod-validated AI tools covering service discovery, rule inspection, two-account selection, release checking, browser session creation, HITL pause/resume, explicit approval gating, payment handoff, and confirmation verification.
- **`BookingWorkflowEngine` (`server/src/modules/BookingWorkflowEngine.ts`)**: Implements the 24-state persistent state machine stored in Firestore (`bookingSessions` collection) with `idempotencyKeys[]`, `userApprovedSubmission` gating, and `bookingReference` + `confirmationEvidence` gating.
- **`RemoteBrowserProvider` (`server/src/modules/RemoteBrowserProvider.ts`)**: Replaceable adapter supporting Browserbase REST API v1 (`POST /v1/contexts`, `POST /v1/sessions`, `GET /v1/sessions/{id}/debug`) and generic CDP endpoints.
- **`CloudBrowserAgent` (`server/src/modules/CloudBrowserAgent.ts`)**: Manages isolated per-account browser sessions (`PRIMARY_ACCOUNT` / `SECONDARY_ACCOUNT`), CDP reconnection across Cloud Run restarts, authorized short-lived Live View URLs, and graceful `MANUAL_HANDOFF` fallback.
- **`ServiceBookingRules` (`server/src/modules/ServiceBookingRules.ts`)**: Deterministic metadata for all 13 TTD services.
- **`TTDAccountManager` (`server/src/modules/TTDAccountManager.ts`)**: Strict isolation between `PRIMARY_ACCOUNT` and `SECONDARY_ACCOUNT`.

## 3. Security & Human-in-the-Loop Boundaries
1. **Single-Owner Auth**: Every `/api/workflows*` and `/api/browser-sessions*` endpoint requires `requireFirebaseAuth` with owner UID/email allowlisting.
2. **Zero Credential Storage**: Never stores TTD passwords, OTPs, Aadhaar numbers, or payment-card details. Never persists raw `wsEndpoint` or provider API keys in Firestore or frontend state.
3. **Explicit Approval Gate**: `BOOKING_SUBMITTED` cannot be entered unless `userApprovedSubmission === true`.
4. **Official Confirmation Gate**: `CONFIRMED` cannot be entered without `bookingReference` and `confirmationEvidence`.
