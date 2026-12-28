import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import cron from 'node-cron';
import { config } from './config/env.js';
import { getDatabase } from './db/database.js';
import { DistributedLockManager } from './db/firestoreAdmin.js';
import { AgentService } from './modules/AgentService.js';
import { AnnouncementMonitor } from './modules/AnnouncementMonitor.js';
import { BookingAssistant } from './modules/BookingAssistant.js';
import { BookingHistoryManager } from './modules/BookingHistoryManager.js';
import { NotificationManager } from './modules/NotificationManager.js';
import { ServiceCatalogueManager } from './modules/serviceCatalogue.js';
import { SourceVerificationManager } from './modules/SourceVerificationManager.js';
import { UserPreferenceManager } from './modules/UserPreferenceManager.js';
import { createApiRouter } from './routes/api.js';
import { logger } from './utils/logger.js';

process.env.TZ = config.timezone;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(customDbPath?: string) {
  const db = getDatabase(customDbPath);
  const lockManager = new DistributedLockManager(db);
  const services = new ServiceCatalogueManager(db);
  const sources = new SourceVerificationManager(db);
  const preferences = new UserPreferenceManager(db);
  const notifications = new NotificationManager(db);
  const history = new BookingHistoryManager(db);
  const assistant = new BookingAssistant(history);

  const monitor = new AnnouncementMonitor(db, sources, (event) => {
    const profile = preferences.getDefaultProfile();
    notifications.scheduleRemindersForRelease(event.release, profile);
    if (event.type === 'changed') {
      notifications.notifyImmediate(
        event.release,
        'schedule_changed',
        `Schedule Changed – ${event.release.serviceName}`,
        `${event.release.changeNote || 'TTD updated the release schedule.'} New time: ${event.release.releaseDate || 'TBD'} ${event.release.releaseTime || ''} IST.`,
        profile
      );
    } else if (event.release.confirmationStatus === 'confirmed') {
      notifications.notifyImmediate(
        event.release,
        'announcement_detected',
        `Official TTD Release Confirmed – ${event.release.serviceName}`,
        `Official announcement detected for ${event.release.bookingMonth}: ${event.release.releaseDate} at ${event.release.releaseTime} IST.`,
        profile
      );
    }
  });

  const agent = new AgentService(monitor, preferences, notifications, history);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter({
    services,
    monitor,
    preferences,
    notifications,
    history,
    assistant,
    sources,
    agent,
    lockManager,
  }));

  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { app, monitor, notifications, preferences, lockManager };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { app, monitor, notifications, preferences } = createApp();

  // Only run in-process cron in single-machine local dev when explicitly enabled.
  // In Cloud Run production, Cloud Scheduler invokes /api/internal/monitor/run or worker.ts.
  if (config.enableLocalCron) {
    const intervalMin = config.monitorIntervalMinutes;
    const cronExpr = `*/${intervalMin} * * * *`;
    monitor.setNextRunAt(new Date(Date.now() + intervalMin * 60 * 1000).toISOString());

    cron.schedule(
      cronExpr,
      async () => {
        logger.info('Running local scheduled TTD announcement check');
        await monitor.runCheck();
        monitor.setNextRunAt(new Date(Date.now() + intervalMin * 60 * 1000).toISOString());
      },
      { timezone: config.timezone }
    );

    cron.schedule(
      '* * * * *',
      async () => {
        const profile = preferences.getDefaultProfile();
        await notifications.processDueNotifications(profile);
      },
      { timezone: config.timezone }
    );
  }

  app.listen(config.port, config.host, () => {
    logger.info(
      `TTD Seva Companion web server listening on http://${config.host}:${config.port} (env=${config.nodeEnv}, TZ=${config.timezone})`
    );
  });
}
