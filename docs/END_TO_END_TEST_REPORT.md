# End-to-End Test Report — TTD Seva Companion

## 1. Scope & Safety
All end-to-end tests in `server/tests/e2e-agentic-booking.test.ts` run against a **local mocked TTD portal HTTP server** (`127.0.0.1`). No real TTD bookings are performed and no real TTD security controls are bypassed.

## 2. Verified Scenarios (16/16)
1. Primary account booking preparation (`PRIMARY_ACCOUNT`)
2. Secondary account booking preparation (`SECONDARY_ACCOUNT`)
3. Service-specific workflows (`electronic_dip_lottery`, `slot_selection`, `volunteer_registration`, `instant_quota`)
4. Release detection (`getReleaseStatus`)
5. Isolated browser session creation (`createCloudBrowserSession`)
6. Authentication pause (`OTP_REQUIRED` -> `PAUSED_FOR_HUMAN` & `AUTHENTICATION_REQUIRED`)
7. Authentication resume (`resumeBookingWorkflow` -> `AUTHENTICATED`)
8. Availability checking (`checkOfficialAvailability` extracting `2027-04-15`, `2027-04-18`)
9. Booking review (`requestBookingApproval` -> `AWAITING_USER_APPROVAL`)
10. User approval gate (rejects `userApproved: false`; accepts `userApproved: true`)
11. Payment handoff (`requestPaymentHandoff` -> `PAYMENT_PENDING` & `PAYMENT_HANDOFF`)
12. Confirmation verification (rejects missing evidence; confirms with `TTD-APRIL27-9981` + evidence)
13. Browser failure recovery (HTTP 403 gracefully switches to `MANUAL_HANDOFF`)
14. Cloud Run restart recovery (fresh `BookingWorkflowEngine` + `CloudBrowserAgent` instances recover persisted state)
15. Duplicate action prevention (`idempotencyKey` deduplication)
16. Account isolation (Primary booking record never visible under Secondary account query)
