import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DistributedLockManager } from '../db/firestoreAdmin.js';
import { requireFirebaseAuth, requireSchedulerAuth } from '../middleware/auth.js';
import { AgentService } from '../modules/AgentService.js';
import { AnnouncementMonitor } from '../modules/AnnouncementMonitor.js';
import { BookingAssistant } from '../modules/BookingAssistant.js';
import { BookingHistoryManager } from '../modules/BookingHistoryManager.js';
import { NotificationManager } from '../modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../modules/serviceCatalogue.js';
import { SourceVerificationManager } from '../modules/SourceVerificationManager.js';
import { TTD_KNOWLEDGE_BASE } from '../modules/TTDKnowledgeBase.js';
import { UserPreferenceManager } from '../modules/UserPreferenceManager.js';
import { logger } from '../utils/logger.js';

export interface AppModules {
  services: ServiceCatalogueManager;
  monitor: AnnouncementMonitor;
  preferences: UserPreferenceManager;
  notifications: NotificationManager;
  history: BookingHistoryManager;
  assistant: BookingAssistant;
  sources: SourceVerificationManager;
  agent: AgentService;
  lockManager?: DistributedLockManager;
}

export function createApiRouter(modules: AppModules): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      timezone: 'Asia/Kolkata',
      worker: modules.monitor.getHealth(),
    });
  });

  // Knowledge Centre
  router.get('/knowledge', (_req, res) => {
    res.json(TTD_KNOWLEDGE_BASE);
  });

  // Internal Cloud Scheduler / Cloud Run Job trigger with distributed lock
  router.post('/internal/monitor/run', requireSchedulerAuth, async (_req, res) => {
    const ownerId = `scheduler-${crypto.randomUUID().slice(0, 8)}`;
    if (modules.lockManager) {
      const acquired = await modules.lockManager.acquire('ttd-monitor-job', ownerId, 300);
      if (!acquired) {
        res.status(202).json({ skipped: true, reason: 'Monitor job already running on another instance' });
        return;
      }
    }
    try {
      const result = await modules.monitor.runCheck();
      const defaultProfile = modules.preferences.getDefaultProfile();
      for (const r of [...result.newAnnouncements, ...result.changedAnnouncements]) {
        modules.notifications.scheduleRemindersForRelease(r, defaultProfile);
      }
      const dispatched = await modules.notifications.processDueNotifications(defaultProfile);
      res.json({ ...result, dispatchedCount: dispatched.length, worker: modules.monitor.getHealth() });
    } finally {
      if (modules.lockManager) {
        await modules.lockManager.release('ttd-monitor-job', ownerId);
      }
    }
  });

  // Services Catalogue
  router.get('/services', (_req, res) => {
    res.json(modules.services.listServices());
  });

  router.patch('/services/:id', requireFirebaseAuth, (req, res) => {
    const schema = z.object({ enabled: z.boolean() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = modules.services.toggleService(String(req.params.id), parsed.data.enabled);
    if (!updated) {
      res.status(404).json({ error: 'Service not found' });
      return;
    }
    res.json(updated);
  });

  // Releases & Monitoring
  router.get('/releases', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json(modules.monitor.listAnnouncements({ category, status, search }));
  });

  router.get('/releases/history', (req, res) => {
    const releaseId = typeof req.query.releaseId === 'string' ? req.query.releaseId : undefined;
    res.json(modules.monitor.getReleaseHistory(releaseId));
  });

  router.post('/releases/:id/verify', requireFirebaseAuth, (req, res) => {
    const schema = z.object({
      releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      releaseTime: z.string().regex(/^\d{2}:\d{2}$/),
      bookingMonth: z.string().optional(),
      confirmationStatus: z.enum(['confirmed', 'tentative']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = modules.monitor.verifyAnnouncement(String(req.params.id), parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Announcement not found' });
      return;
    }
    const defaultProfile = modules.preferences.getDefaultProfile();
    modules.notifications.scheduleRemindersForRelease(updated, defaultProfile);
    res.json(updated);
  });

  router.post('/releases/check', async (_req, res) => {
    try {
      const result = await modules.monitor.runCheck();
      const defaultProfile = modules.preferences.getDefaultProfile();
      for (const r of [...result.newAnnouncements, ...result.changedAnnouncements]) {
        modules.notifications.scheduleRemindersForRelease(r, defaultProfile);
      }
      res.json({
        ...result,
        worker: modules.monitor.getHealth(),
      });
    } catch (err) {
      logger.error('Manual release check failed', { error: String(err) });
      res.status(500).json({ error: 'Release check failed' });
    }
  });

  router.post('/releases/ingest', requireFirebaseAuth, async (req, res) => {
    const schema = z.object({
      title: z.string().min(3),
      rawText: z.string().min(10),
      sourceUrl: z.string().url().optional(),
      sourceName: z.string().optional(),
      isOfficial: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const result = await modules.monitor.ingestAnnouncementText(parsed.data);
    if (result.announcement && (result.status === 'new' || result.status === 'changed')) {
      const defaultProfile = modules.preferences.getDefaultProfile();
      modules.notifications.scheduleRemindersForRelease(result.announcement, defaultProfile);
    }
    res.json(result);
  });

  // Source Verification
  router.get('/sources', (_req, res) => {
    res.json(modules.sources.listSources());
  });

  // Profiles & Preferences (Encrypted local storage)
  router.get('/profiles', requireFirebaseAuth, (_req, res) => {
    res.json(modules.preferences.listProfiles());
  });

  router.post('/profiles', requireFirebaseAuth, (req, res) => {
    const schema = z.object({
      id: z.string().optional(),
      profileName: z.string().min(1),
      isDefault: z.boolean().default(false),
      consentGiven: z.boolean(),
      preferredDarshanTypes: z.array(z.string()).default([]),
      preferredSevas: z.array(z.string()).default([]),
      preferredMonths: z.array(z.string()).default([]),
      preferredDates: z.array(z.string()).default([]),
      preferredTimeSlots: z.array(z.string()).default([]),
      pilgrimCount: z.number().int().min(1).max(10).default(2),
      preferredReportingLocation: z.string().default('Tirumala / ATC'),
      accommodationPreference: z.string().default('None'),
      contactEmail: z.string().optional(),
      telegramChatId: z.string().optional(),
      notes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const saved = modules.preferences.upsertProfile(parsed.data);
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Validation failed' });
    }
  });

  router.delete('/profiles/:id', (req, res) => {
    const deleted = modules.preferences.deleteProfile(req.params.id);
    res.json({ deleted });
  });

  // Notifications & SSE Stream
  router.get('/notifications', (_req, res) => {
    res.json(modules.notifications.listNotifications());
  });

  router.get('/notifications/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const unsubscribe = modules.notifications.subscribe((item) => {
      res.write(`data: ${JSON.stringify(item)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(`: ping\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  router.post('/notifications/schedule/:releaseId', (req, res) => {
    const release = modules.monitor.getAnnouncementById(req.params.releaseId);
    if (!release) {
      res.status(404).json({ error: 'Release announcement not found' });
      return;
    }
    const profile = modules.preferences.getDefaultProfile();
    const created = modules.notifications.scheduleRemindersForRelease(release, profile);
    res.json({ created });
  });

  router.post('/notifications/:id/action', (req, res) => {
    const schema = z.object({
      action: z.enum(['confirm', 'remind_later', 'skip']),
      snoozeMinutes: z.number().int().min(5).max(1440).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = modules.notifications.handleAction(
      req.params.id,
      parsed.data.action,
      parsed.data.snoozeMinutes
    );
    if (!updated) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json(updated);
  });

  router.get('/settings/notifications', (_req, res) => {
    res.json(modules.notifications.getSettings());
  });

  router.put('/settings/notifications', (req, res) => {
    const updated = modules.notifications.updateSettings(req.body || {});
    res.json(updated);
  });

  // Guided Booking Assistant
  router.get('/assistant/sessions', (_req, res) => {
    res.json(modules.assistant.listSessions());
  });

  router.post('/assistant/start', async (req, res) => {
    const schema = z.object({
      releaseId: z.string().optional(),
      serviceId: z.string().min(1),
      serviceName: z.string().min(1),
      officialUrl: z.string().url().optional(),
      profileId: z.string().optional(),
      preferredDate: z.string().optional(),
      launchBrowser: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const profile = parsed.data.profileId
      ? modules.preferences.getProfileById(parsed.data.profileId)
      : modules.preferences.getDefaultProfile();

    const result = await modules.assistant.startGuidedSession({
      ...parsed.data,
      officialUrl: parsed.data.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      profile,
    });
    res.json(result);
  });

  router.post('/assistant/:sessionId/step', (req, res) => {
    const schema = z.object({
      action: z.enum([
        'mark_auth_done',
        'mark_slot_selected',
        'approve_summary',
        'mark_payment_opened',
        'close',
      ]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = modules.assistant.advanceStep(req.params.sessionId, parsed.data.action);
    if (!updated) {
      res.status(404).json({ error: 'Guided session not found' });
      return;
    }
    res.json(updated);
  });

  // Booking History & Confirmation Tracking
  router.get('/bookings', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json(modules.history.listBookings(status));
  });

  router.post('/bookings', (req, res) => {
    const schema = z.object({
      releaseId: z.string().optional(),
      profileId: z.string().optional(),
      serviceId: z.string().min(1),
      serviceName: z.string().min(1),
      darshanOrSevaDate: z.string().min(1),
      reportingTime: z.string().optional(),
      reportingLocation: z.string().optional(),
      pilgrimCount: z.number().int().min(1).max(10).default(1),
      officialUrl: z.string().default('https://ttdevasthanams.ap.gov.in/'),
      bookingReference: z.string().optional(),
      status: z.enum(['draft', 'in_progress', 'awaiting_payment', 'confirmed', 'failed', 'cancelled']).optional(),
      paymentStatus: z.enum(['unpaid', 'pending_verification', 'paid', 'failed']).optional(),
      confirmationNotes: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.json(modules.history.createBooking(parsed.data));
  });

  router.patch('/bookings/:id', (req, res) => {
    const updated = modules.history.updateConfirmation(req.params.id, req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Booking record not found' });
      return;
    }
    res.json(updated);
  });

  // Natural Language Agent
  router.post('/agent/query', async (req, res) => {
    const schema = z.object({ query: z.string().min(1) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const response = await modules.agent.handleQuery(parsed.data.query);
    res.json(response);
  });

  return router;
}
