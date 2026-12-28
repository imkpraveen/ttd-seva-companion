# Optional Integrations Configuration Guide

All external integrations below are **independently configurable** via Cloud Run environment variables (or Secret Manager once billing is attached). Until configured, they remain **NOT CONFIGURED** and do not block core app functionality.

---

## 1. Telegram Bot Notifications
1. Message `@BotFather` on Telegram and run `/newbot` to obtain `TELEGRAM_BOT_TOKEN`.
2. Message your bot, then fetch your `TELEGRAM_CHAT_ID` from `https://api.telegram.org/bot<TOKEN>/getUpdates`.
3. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in Cloud Run env vars and toggle **Telegram** on in **Notification Settings**.

## 2. SMTP Email Notifications
1. Create an App Password (for Gmail) or SMTP credentials from your mail provider.
2. Set `SMTP_HOST`, `SMTP_PORT` (`587`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and `ALERT_EMAIL_TO` in Cloud Run env vars.

## 3. Gmail OAuth Integration (Both Personal Accounts)
1. In Google Cloud Console (**APIs & Services > Credentials**), create an OAuth 2.0 Web Client with redirect URI `https://ttd-seva-companion.cloud.run/api/ttd-accounts/gmail/callback`.
2. Enable `gmail.googleapis.com` and set `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`.
3. Connect each TTD account using minimum scope `https://www.googleapis.com/auth/gmail.readonly` (no Gmail passwords stored; OTP values are redacted).

## 4. OpenAI API (LLM Tool Calling)
1. Set `OPENAI_API_KEY` (and optionally `OPENAI_MODEL=gpt-4o-mini`) in Cloud Run env vars.
2. Without `OPENAI_API_KEY`, `AgentService` automatically uses deterministic multilingual (EN/TE/TA) tool orchestration.

## 5. Firebase Cloud Messaging (Web Push)
1. Generate a Web Push VAPID key pair in Firebase Console (**Project Settings > Cloud Messaging**).
2. Add the public VAPID key to the PWA frontend and handle background `push` events in `client/public/sw.js`.
