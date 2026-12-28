import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: Number(process.env.PORT || 3001),
  host: process.env.HOST || '127.0.0.1',
  timezone: 'Asia/Kolkata',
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
