# Background Scheduling Architecture

## Problem
On Google Cloud Starter Tier (`subtle-ellipse-ntpdm`), `cloudscheduler.googleapis.com` is `SERVICE_DISABLED` without billing. In-process `node-cron` or `setInterval` inside Cloud Run is unreliable because Cloud Run scales to zero when idle and can scale to multiple instances.

## Solution
1. **External Authenticated Trigger (`.github/workflows/ttd-monitor-cron.yml`):**
   - Runs every 45 minutes on GitHub Actions (`cron: '*/45 * * * *'`)—completely independent of your laptop/browser.
   - Calls `POST https://ttd-seva-companion.cloud.run/api/internal/monitor/run` with `X-Scheduler-Secret`.
2. **Idempotent Execution & Distributed Locking:**
   - `/api/internal/monitor/run` acquires a Firestore transaction lock (`monitor_locks/ttd-monitor-job`, 300s TTL) via `DistributedLockManager`, preventing duplicate runs if multiple instances or overlapping triggers fire.
   - Every run is recorded in Firestore `monitorRuns` (`status`, `checkedSources`, `newCount`, `changedCount`, `durationMs`, `executedAt`).
3. **Upgrading to Cloud Scheduler (Optional):**
   - If you later upgrade to a billed GCP project (`add-billing`), you can disable the GitHub Actions schedule and create a native Cloud Scheduler job targeting the same `/api/internal/monitor/run` endpoint with `TimeZone=Asia/Kolkata`.
