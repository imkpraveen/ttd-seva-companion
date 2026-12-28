import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import cron from 'node-cron';
import { config } from './config/env.js';
import { getDatabase } from './db/database.js';
import { DistributedLockManager } from './db/firestoreAdmin.js';
import { DataRepository } from './db/repository.js';
import { attachCorrelationId } from './middleware/rateLimit.js';
import { AccountSafetyLockManager } from './modules/AccountSafetyLockManager.js';
import { AgentService } from './modules/AgentService.js';
import { AgentTaskEngine, syncTasksWithAnnouncements } from './modules/AgentTaskEngine.js';
import { AnnouncementMonitor } from './modules/AnnouncementMonitor.js';
import { BookingAssistant } from './modules/BookingAssistant.js';
import { BookingHistoryManager } from './modules/BookingHistoryManager.js';
import { BookingWorkflowEngine } from './modules/BookingWorkflowEngine.js';
import { CloudBrowserAgent } from './modules/CloudBrowserAgent.js';
import { FamilyApplicantManager } from './modules/FamilyApplicantManager.js';
import { MemoryManager } from './modules/MemoryManager.js';
import { NotificationManager } from './modules/NotificationManager.js';
import { ServiceCatalogueManager } from './modules/serviceCatalogue.js';
import { SourceVerificationManager } from './modules/SourceVerificationManager.js';
import { TTDAccountManager } from './modules/TTDAccountManager.js';
import { UserPreferenceManager } from './modules/UserPreferenceManager.js';
import { createApiRouter } from './routes/api.js';
import { logger } from './utils/logger.js';

process.env.TZ = config.timezone;

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp(customDbPath?: string) {
  const db = getDatabase(customDbPath);
  const repo = new DataRepository(db);
  const lockManager = new DistributedLockManager(db);
  const services = new ServiceCatalogueManager(db);
  const sources = new SourceVerificationManager(db, repo);
  const preferences = new UserPreferenceManager(db, undefined, repo);
  const notifications = new NotificationManager(db, repo);
  const history = new BookingHistoryManager(db, repo);
  const assistant = new BookingAssistant(history, repo);
  const memory = new MemoryManager(repo);
  const ttdAccounts = new TTDAccountManager(db);

  const monitor = new AnnouncementMonitor(
    db,
    sources,
    (event) => {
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
    },
    repo
  );

  const workflowEngine = new BookingWorkflowEngine(repo);
  const safetyLocks = new AccountSafetyLockManager(repo, async (lock) => {
    const profile = preferences.getDefaultProfile();
    await notifications.notifyImmediate(
      {
        id: `safety-${lock.ttdAccountId}-${Date.now()}`,
        serviceId: 'ttd-account-safety',
        serviceName: `TTD Account Safety Lock (${lock.accountRole})`,
        category: 'festival',
        bookingMonth: 'Immediate',
        releaseDate: null,
        releaseTime: null,
        releaseTimestampIst: null,
        registrationDeadline: null,
        paymentDeadline: null,
        officialBookingUrl: lock.evidenceUrl,
        sourceUrl: lock.evidenceUrl,
        sourceName: 'TTD_ACCOUNT_SAFETY_LOCK',
        language: 'en',
        confirmationStatus: 'needs_verification',
        title: `TTD_ACCOUNT_SAFETY_LOCK (${lock.accountRole})`,
        rawText: lock.evidenceExcerpt,
        lastCheckedAt: lock.triggeredAt,
        confidenceScore: 1,
        contentHash: `safety-${lock.ttdAccountId}-${lock.triggeredAt}`,
        publishedAt: lock.triggeredAt,
        createdAt: lock.triggeredAt,
        updatedAt: lock.triggeredAt,
      },
      'announcement_detected',
      `CRITICAL: TTD_ACCOUNT_SAFETY_LOCK Triggered (${lock.accountRole})`,
      `Automation stopped immediately due to ${lock.trigger}. Manual review is required before resuming.`,
      profile
    );
  });
  const browserAgent = new CloudBrowserAgent(repo, { safetyLocks });
  const applicants = new FamilyApplicantManager(repo);
  const taskEngine = new AgentTaskEngine(repo, safetyLocks);
  const agent = new AgentService(monitor, preferences, notifications, history, services, memory, repo, ttdAccounts, workflowEngine, browserAgent, taskEngine, applicants);

  const app = express();
  app.set('trust proxy', 1);
  app.use(attachCorrelationId);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || config.allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS'));
        }
      },
      credentials: true,
    })
  );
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
    ttdAccounts,
    memory,
    repo,
    lockManager,
    workflowEngine,
    browserAgent,
    taskEngine,
    applicants,
  }));

  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { app, monitor, notifications, preferences, lockManager, repo, ttdAccounts, applicants, taskEngine };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { app, monitor, notifications, preferences } = createApp();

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
    logger.info('TTD Seva Companion web server started', {
      host: config.host,
      port: config.port,
      env: config.nodeEnv,
      timezone: config.timezone,
    });
  });
}
