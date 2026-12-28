# Firestore Parity Report (`ttd-seva-db`)

**Database:** Google Cloud Firestore Enterprise (`projects/subtle-ellipse-ntpdm/databases/ttd-seva-db`, `asia-southeast1`)  
**Production Flag:** `USE_FIRESTORE=true` (automatic when `NODE_ENV=production` and `firebase-applet-config.json` is present)

## Module-by-Module Parity Verification

| Module | Firestore Collection(s) | Read Path in Production (`USE_FIRESTORE=true`) | Write Path in Production |
|---|---|---|---|
| `AnnouncementMonitor` | `announcements`, `releaseHistory` | `listAnnouncementsAsync()` reads Firestore first | `insertAnnouncement()` mirrors to Firestore |
| `NotificationManager` | `notifications`, `notificationPreferences`, `notificationHistory` | `listNotificationsAsync()`, `getSettingsAsync()` read Firestore first | `createIfNew()`, `handleAction()`, `updateSettings()`, `recordNotificationAttempt()` mirror to Firestore |
| `UserPreferenceManager` | `devoteeProfiles` | `listProfilesAsync()` reads Firestore first (AES-256-GCM encrypted payload) | `upsertProfile()`, `deleteProfile()` mirror to Firestore |
| `SourceVerificationManager` | `sourceChecks` | `listSourcesAsync()` reads Firestore first | `recordCheck()` mirrors to Firestore |
| `TTDAccountManager` | `ttdAccounts`, `accountPreferences`, `accountEmailEvents` | `listAccounts()`, `getAccountById()` read Firestore first | `upsertAccount()`, `deleteAccount()`, `recordGmailBookingEvent()` mirror to Firestore |
| `BookingHistoryManager` | `bookingRecords` | `listBookingsAsync()` reads Firestore first | `createBooking()`, `updateConfirmation()` mirror to Firestore |
| `BookingAssistant` | `bookingSessions` | `getSession()`, `listSessions()` read Firestore first | `saveBookingSession()` writes to Firestore |
| `MemoryManager` & `AgentService` | `agentMemory`, `agentConversations` | `listMemory()` reads Firestore first | `upsertMemory()`, `appendConversationMessage()` write to Firestore |
| `DistributedLockManager` | `monitor_locks` | Firestore transaction (`runTransaction`) | Transactional lock acquire/release |
| `SystemHealth` & `MonitorRuns` | `systemHealth`, `monitorRuns` | `listMonitorRuns()` reads Firestore first | `updateSystemHealth()`, `recordMonitorRun()` write to Firestore |

SQLite (`node:sqlite`) is retained strictly for local development and automated unit/integration testing (`:memory:`).
