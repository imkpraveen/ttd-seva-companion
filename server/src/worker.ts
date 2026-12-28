import crypto from 'node:crypto';
import { config } from './config/env.js';
import { getDatabase } from './db/database.js';
import { DistributedLockManager } from './db/firestoreAdmin.js';
import { AnnouncementMonitor } from './modules/AnnouncementMonitor.js';
import { NotificationManager } from './modules/NotificationManager.js';
import { SourceVerificationManager } from './modules/SourceVerificationManager.js';
import { UserPreferenceManager } from './modules/UserPreferenceManager.js';
import { logger } from './utils/logger.js';

process.env.TZ = config.timezone;

async function runWorker() {
  const workerId = `worker-${crypto.randomUUID().slice(0, 8)}`;
  const db = getDatabase();
  const lockManager = new DistributedLockManager(db);

  const acquired = await lockManager.acquire('ttd-monitor-job', workerId, 300);
  if (!acquired) {
    logger.info('Monitor job already running on another instance; skipping.');
    return;
  }

  try {
    const sources = new SourceVerificationManager(db);
    const preferences = new UserPreferenceManager(db);
    const notifications = new NotificationManager(db);

    const monitor = new AnnouncementMonitor(db, sources, (event) => {
      const profile = preferences.getDefaultProfile();
      notifications.scheduleRemindersForRelease(event.release, profile);
      if (event.type === 'changed') {
        notifications.notifyImmediate(
          event.release,
          'schedule_changed',
          `Schedule Changed – ${event.release.serviceName}`,
          `${event.release.changeNote || 'TTD updated the release schedule.'} New time: ${event.release.releaseDate} ${event.release.releaseTime} IST.`,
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

    const result = await monitor.runCheck();
    const profile = preferences.getDefaultProfile();
    const due = await notifications.processDueNotifications(profile);

    logger.info('Standalone monitor worker completed', {
      workerId,
      checkedSources: result.checkedSources,
      newCount: result.newAnnouncements.length,
      changedCount: result.changedAnnouncements.length,
      dispatchedNotifications: due.length,
      durationMs: result.durationMs,
    });
  } finally {
    await lockManager.release('ttd-monitor-job', workerId);
  }
}

runWorker().catch((err) => {
  logger.error('Standalone monitor worker failed', { error: String(err) });
  process.exit(1);
});
