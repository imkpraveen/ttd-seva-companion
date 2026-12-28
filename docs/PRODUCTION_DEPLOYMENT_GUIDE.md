# Production Deployment Guide — TTD Seva Companion

## 1. Prerequisites
- Google Cloud Project: `subtle-ellipse-ntpdm` (Region: `asia-southeast1`)
- Firestore Database: `ttd-seva-db` (Composite Index `CICAgOjXh4EK` on `bookingSessions` is `READY`)
- Firebase Auth: Single-owner email/UID (`OWNER_EMAIL` / `OWNER_UID`)
- GitHub Actions Scheduled Monitor: `.github/workflows/ttd-monitor-cron.yml` (every 45 minutes using `SCHEDULER_SECRET`)

## 2. Managed Remote Browser Configuration (Browserbase)
Set these environment variables on Cloud Run before enabling Live View:
- `BROWSERBASE_API_KEY`: Your Browserbase API key (server-side only; never exposed to frontend)
- `BROWSERBASE_PROJECT_ID`: Your Browserbase Project ID
- *(Optional fallback)* `BROWSER_WS_ENDPOINT` and `BROWSER_VIEWER_BASE_URL` if using a generic CDP provider instead of Browserbase.

## 3. Verification Before Deploy
1. `npm --prefix server install`
2. `npm test` (24/24 unit, security, Firestore parity, mocked-provider, and E2E tests)
3. `npx eslint firestore.rules`
4. `npm run build`

## 4. Deploy Command (Requires Explicit User Approval)
```bash
gcloud run deploy ttd-seva-companion \
  --source . \
  --project subtle-ellipse-ntpdm \
  --region asia-southeast1 \
  --no-build \
  --base-image nodejs22 \
  --max-instances 1 \
  --no-cpu-boost \
  --update-env-vars "BROWSERBASE_API_KEY=<YOUR_KEY>,BROWSERBASE_PROJECT_ID=<YOUR_PROJECT_ID>"
```
