# Production Deployment Guide — TTD Seva Companion

## 1. Prerequisites
- Google Cloud Project: `subtle-ellipse-ntpdm` (Region: `asia-southeast1`)
- Firestore Database: `ttd-seva-db`
- Firebase Auth: Single-owner UID configured in `OWNER_FIREBASE_UID`
- GitHub Actions Scheduled Monitor: `.github/workflows/ttd-monitor.yml` (every 45 minutes using `SCHEDULER_SECRET`)

## 2. Optional Remote Browser Streaming
To enable live Playwright CDP browser streaming on Cloud Run:
- Set `BROWSER_WS_ENDPOINT` to your managed Playwright/CDP WebSocket endpoint.
- Set `BROWSER_VIEWER_BASE_URL` to the viewer URL for mobile/desktop handoff.
- When unset, `CloudBrowserAgent` safely operates in `http-dom-inspector` mode with `manual-handoff` fallback.

## 3. Verification Before Deploy
1. `npm --prefix server install`
2. `npm test` (all unit, security, Firestore parity, and E2E mocked-portal tests)
3. `npx eslint firestore.rules`
4. `npm run build`

## 4. Deploy Command (Requires Explicit User Approval)
```bash
gcloud run deploy ttd-seva-companion \
  --source . \
  --region asia-southeast1 \
  --no-build \
  --base-image nodejs22 \
  --max-instances 1 \
  --no-cpu-boost \
  --set-env-vars "NODE_ENV=production,FIRESTORE_DATABASE_ID=ttd-seva-db,TZ=Asia/Kolkata"
```
