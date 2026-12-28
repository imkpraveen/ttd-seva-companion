import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function loadFirebaseConfig(): { projectId?: string; firestoreDatabaseId?: string } {
  const candidates = [
    path.resolve(__dirname, '../../../firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {
        return {};
      }
    }
  }
  return {};
}

const fbConfig = loadFirebaseConfig();
const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

export const config = {
  nodeEnv,
  isProduction,
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  timezone: 'Asia/Kolkata',
  firebaseProjectId: process.env.GOOGLE_CLOUD_PROJECT || fbConfig.projectId || '',
  firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || fbConfig.firestoreDatabaseId || 'ttd-seva-db',
  useFirestore: process.env.USE_FIRESTORE === 'true' || (isProduction && Boolean(fbConfig.projectId)),
  allowLocalDevAuthBypass: !isProduction && process.env.ALLOW_LOCAL_DEV_BYPASS !== 'false',
  enableLocalCron: !isProduction && process.env.ENABLE_LOCAL_CRON === 'true',
  schedulerSecret: process.env.SCHEDULER_SECRET || '',
  ownerUid: process.env.OWNER_UID || '',
  ownerEmail: process.env.OWNER_EMAIL || 'praveenkumarkaruppan@gmail.com',
  allowedOrigins: (
    process.env.ALLOWED_ORIGINS ||
    'https://ttd-seva-companion.cloud.run,https://ttd-seva-companion-27098236320.asia-southeast1.run.app,http://localhost:5173,http://localhost:8080'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  dbPath: process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.resolve(__dirname, '../../data/ttd-companion.db'),
  keyPath: path.resolve(__dirname, '../../data/.local.key'),
  encryptionKeyHex: process.env.ENCRYPTION_KEY || '',
  monitorIntervalMinutes: Math.max(30, Math.min(60, Number(process.env.MONITOR_INTERVAL_MINUTES || 45))),
  monitorTimeoutMs: Number(process.env.MONITOR_TIMEOUT_MS || 15000),
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'TTD Seva Companion <noreply@localhost>',
    to: process.env.ALERT_EMAIL_TO || '',
  },
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || '',
  },
  playwrightHeadless: process.env.PLAYWRIGHT_HEADLESS !== 'false',
};
