# Booking Workflow Specification — TTD Seva Companion

## 1. 24-State Machine
`REQUESTED` -> `SERVICE_IDENTIFIED` -> `ACCOUNT_SELECTED` -> `RELEASE_PENDING` -> `RELEASE_DETECTED` -> `PREPARATION` -> `READY` -> `BROWSER_SESSION_CREATED` -> `PORTAL_OPENED` -> `AUTHENTICATION_REQUIRED` -> `AUTHENTICATED` -> `AVAILABILITY_CHECKED` -> `BOOKING_DETAILS_PREPARED` -> `BOOKING_REVIEW` -> `AWAITING_USER_APPROVAL` -> `BOOKING_SUBMITTED` -> `PAYMENT_PENDING` -> `PAYMENT_COMPLETED` -> `CONFIRMATION_PENDING` -> `CONFIRMED`

Terminal / Exception states: `FAILED`, `EXPIRED`, `CANCELLED`.

## 2. Service-Specific Workflows (13 Services)
- **Instant Quota**: `suprabhatam`, `thomala-seva`, `archana`, `kalyanotsavam`, `unjal-seva`, `arjitha-brahmotsavam`, `visesha-pooja`
- **Slot Selection**: `sed-300`, `tirumala-accommodation`
- **Electronic Dip Lottery**: `edip-electronic-dip` (registration -> lottery draw -> payment only if selected)
- **Volunteer Registration**: `srivari-seva` (no payment required)
- **Offline / Token**: `sarva-darshan`, `divya-darshan`

## 3. Idempotency & Guards
- `submitPermittedBooking` requires `userApproved: true` and an `idempotencyKey`. Re-invoking with the same key returns `{ deduplicated: true }` without repeating the transition.
- `verifyBookingConfirmation` requires both `bookingReference` and `confirmationEvidence` before transitioning to `CONFIRMED`.
