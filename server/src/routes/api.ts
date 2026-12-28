import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { DistributedLockManager } from '../db/firestoreAdmin.js';
import { DataRepository } from '../db/repository.js';
import { AuthenticatedRequest, requireFirebaseAuth, requireSchedulerAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { AgentService } from '../modules/AgentService.js';
import { AgentTaskEngine, syncTasksWithAnnouncements } from '../modules/AgentTaskEngine.js';
import { AnnouncementMonitor } from '../modules/AnnouncementMonitor.js';
import { BookingAssistant } from '../modules/BookingAssistant.js';
import { BookingHistoryManager } from '../modules/BookingHistoryManager.js';
import { BookingWorkflowEngine } from '../modules/BookingWorkflowEngine.js';
import { CloudBrowserAgent } from '../modules/CloudBrowserAgent.js';
import { FamilyApplicantManager } from '../modules/FamilyApplicantManager.js';
import { MemoryManager } from '../modules/MemoryManager.js';
import { NotificationManager } from '../modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../modules/serviceCatalogue.js';
import { SourceVerificationManager } from '../modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../modules/TTDAccountManager.js';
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
  ttdAccounts?: TTDAccountManager;
  memory?: MemoryManager;
  repo?: DataRepository;
  lockManager?: DistributedLockManager;
  workflowEngine?: BookingWorkflowEngine;
  browserAgent?: CloudBrowserAgent;
  taskEngine?: AgentTaskEngine;
  applicants?: FamilyApplicantManager;
}

export function createApiRouter(modules: AppModules): Router {
  const router = Router();
  const generalLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120 });
  const agentLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30 });

  router.use(generalLimiter);

  // Minimal public liveness endpoint (no PII or internal telemetry)
  router.get('/health', (_req, res) => {
    res.json({ ok: true, timezone: 'Asia/Kolkata' });
  });

  // Protected operational system health dashboard endpoint
  router.get('/system/health', requireFirebaseAuth, async (_req, res) => {
    const sys = modules.repo ? await modules.repo.getSystemHealth() : null;
    res.json({
      ok: true,
      timezone: 'Asia/Kolkata',
      worker: modules.monitor.getHealth(),
      metrics: sys,
    });
  });

  // Knowledge Centre (public static TTD rules & guidance)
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
      const allTracked = await modules.monitor.listAnnouncementsAsync();
      const uniqueAnnouncements = Array.from(
        new Map([...result.newAnnouncements, ...result.changedAnnouncements, ...allTracked].map((a) => [a.id, a])).values()
      );
      const taskSync = await syncTasksWithAnnouncements({
        taskEngine: modules.taskEngine,
        accounts: modules.ttdAccounts,
        applicants: modules.applicants,
        announcements: uniqueAnnouncements,
      });
      const dispatched = await modules.notifications.processDueNotifications(defaultProfile);
      if (modules.repo) {
        const cur = await modules.repo.getSystemHealth();
        await modules.repo.updateSystemHealth({ monitorRunsTotal: cur.monitorRunsTotal + 1 });
        await modules.repo.recordMonitorRun({
          id: crypto.randomUUID(),
          workerId: ownerId,
          status: 'success',
          checkedSources: result.checkedSources,
          newCount: result.newAnnouncements.length,
          changedCount: result.changedAnnouncements.length,
          durationMs: result.durationMs,
          executedAt: new Date().toISOString(),
        });
      }
      res.json({ ...result, taskSync, dispatchedCount: dispatched.length, worker: modules.monitor.getHealth() });
    } catch (err) {
      if (modules.repo) {
        const cur = await modules.repo.getSystemHealth();
        await modules.repo.updateSystemHealth({
          monitorRunsTotal: cur.monitorRunsTotal + 1,
          monitorFailuresTotal: cur.monitorFailuresTotal + 1,
          lastError: err instanceof Error ? err.message : String(err),
        });
        await modules.repo.recordMonitorRun({
          id: crypto.randomUUID(),
          workerId: ownerId,
          status: 'failed',
          checkedSources: 0,
          newCount: 0,
          changedCount: 0,
          durationMs: 0,
          errorMessage: err instanceof Error ? err.message : String(err),
          executedAt: new Date().toISOString(),
        });
      }
      res.status(500).json({ error: 'Scheduled monitor run failed' });
    } finally {
      if (modules.lockManager) {
        await modules.lockManager.release('ttd-monitor-job', ownerId);
      }
    }
  });

  router.get('/monitor/runs', requireFirebaseAuth, async (_req, res) => {
    res.json(modules.repo ? await modules.repo.listMonitorRuns() : []);
  });

  // Services Catalogue
  router.get('/services', requireFirebaseAuth, (_req, res) => {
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

  // Releases & Monitoring (all protected by single-owner auth)
  router.get('/releases', requireFirebaseAuth, async (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    res.json(await modules.monitor.listAnnouncementsAsync({ category, status, search }));
  });

  router.get('/releases/history', requireFirebaseAuth, async (req, res) => {
    const releaseId = typeof req.query.releaseId === 'string' ? req.query.releaseId : undefined;
    res.json(modules.repo ? await modules.repo.listReleaseHistory(releaseId) : modules.monitor.getReleaseHistory(releaseId));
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

  router.post('/releases/check', requireFirebaseAuth, async (_req, res) => {
    try {
      const result = await modules.monitor.runCheck();
      const defaultProfile = modules.preferences.getDefaultProfile();
      for (const r of [...result.newAnnouncements, ...result.changedAnnouncements]) {
        modules.notifications.scheduleRemindersForRelease(r, defaultProfile);
      }
      const allTracked = await modules.monitor.listAnnouncementsAsync();
      const uniqueAnnouncements = Array.from(
        new Map([...result.newAnnouncements, ...result.changedAnnouncements, ...allTracked].map((a) => [a.id, a])).values()
      );
      const taskSync = await syncTasksWithAnnouncements({
        taskEngine: modules.taskEngine,
        accounts: modules.ttdAccounts,
        applicants: modules.applicants,
        announcements: uniqueAnnouncements,
      });
      res.json({ ...result, taskSync, worker: modules.monitor.getHealth() });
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
      await syncTasksWithAnnouncements({
        taskEngine: modules.taskEngine,
        accounts: modules.ttdAccounts,
        applicants: modules.applicants,
        announcements: [result.announcement],
      });
    }
    res.json(result);
  });

  // Source Verification
  router.get('/sources', requireFirebaseAuth, async (_req, res) => {
    res.json(await modules.sources.listSourcesAsync());
  });

  // Profiles & Preferences
  router.get('/profiles', requireFirebaseAuth, async (_req, res) => {
    res.json(await modules.preferences.listProfilesAsync());
  });

  router.post('/profiles', requireFirebaseAuth, (req, res) => {
    const schema = z.object({
      id: z.string().optional(),
      profileName: z.string().min(1).max(100),
      isDefault: z.boolean().default(false),
      consentGiven: z.boolean(),
      preferredDarshanTypes: z.array(z.string()).default([]),
      preferredSevas: z.array(z.string()).default([]),
      preferredMonths: z.array(z.string()).default([]),
      preferredDates: z.array(z.string()).default([]),
      preferredTimeSlots: z.array(z.string()).default([]),
      pilgrimCount: z.number().int().min(1).max(10).default(2),
      preferredReportingLocation: z.string().max(120).default('Tirumala / ATC'),
      accommodationPreference: z.string().max(120).default('None'),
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

  router.delete('/profiles/:id', requireFirebaseAuth, (req, res) => {
    const deleted = modules.preferences.deleteProfile(String(req.params.id));
    res.json({ deleted });
  });

  // Personal Memory
  router.get('/memory', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.memory) {
      res.json([]);
      return;
    }
    res.json(await modules.memory.getAll(req.user?.uid || 'local-dev-owner'));
  });

  router.post('/memory', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.memory) {
      res.status(501).json({ error: 'Memory service unavailable' });
      return;
    }
    const schema = z.object({
      memoryKey: z.string().min(1).max(80),
      category: z.enum(['seva', 'darshan', 'dates', 'pilgrims', 'travel', 'notifications', 'general']),
      value: z.unknown(),
      consentGiven: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const saved = await modules.memory.remember({
        ownerId: req.user?.uid || 'local-dev-owner',
        memoryKey: parsed.data.memoryKey,
        category: parsed.data.category,
        value: parsed.data.value ?? null,
        consentGiven: parsed.data.consentGiven,
      });
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save memory' });
    }
  });

  router.delete('/memory/:key', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.memory) {
      res.json({ deleted: false });
      return;
    }
    const deleted = await modules.memory.forget(req.user?.uid || 'local-dev-owner', String(req.params.key));
    res.json({ deleted });
  });

  // Notifications & SSE Stream
  router.get('/notifications', requireFirebaseAuth, async (_req, res) => {
    res.json(await modules.notifications.listNotificationsAsync());
  });

  router.get('/notifications/stream', requireFirebaseAuth, (req, res) => {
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

  router.post('/notifications/schedule/:releaseId', requireFirebaseAuth, (req, res) => {
    const release = modules.monitor.getAnnouncementById(String(req.params.releaseId));
    if (!release) {
      res.status(404).json({ error: 'Release announcement not found' });
      return;
    }
    const profile = modules.preferences.getDefaultProfile();
    const created = modules.notifications.scheduleRemindersForRelease(release, profile);
    res.json({ created });
  });

  router.post('/notifications/:id/action', requireFirebaseAuth, (req, res) => {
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
      String(req.params.id),
      parsed.data.action,
      parsed.data.snoozeMinutes
    );
    if (!updated) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    res.json(updated);
  });

  router.get('/settings/notifications', requireFirebaseAuth, async (_req, res) => {
    res.json(await modules.notifications.getSettingsAsync());
  });

  router.put('/settings/notifications', requireFirebaseAuth, (req, res) => {
    const updated = modules.notifications.updateSettings(req.body || {});
    res.json(updated);
  });

  // My TTD Accounts (Multi-Account Personal Management)
  router.get('/ttd-accounts', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.json([]);
      return;
    }
    res.json(await modules.ttdAccounts.listAccounts(req.user?.uid || 'local-dev-owner'));
  });

  router.post('/ttd-accounts', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.status(501).json({ error: 'TTDAccountManager unavailable' });
      return;
    }
    const schema = z.object({
      id: z.string().optional(),
      friendlyName: z.string().min(1).max(80),
      accountRole: z.enum(['primary', 'secondary', 'other']).optional(),
      gmailAddress: z.string().email(),
      mobileNumber: z.string().min(4).max(20),
      ttdAccountLabel: z.string().max(80).optional(),
      gmailOAuthConnected: z.boolean().optional(),
      consentGiven: z.boolean(),
      preferredSevas: z.array(z.string()).optional(),
      preferredDarshanTypes: z.array(z.string()).optional(),
      pilgrimCount: z.number().int().min(1).max(10).optional(),
      notificationChannels: z.array(z.enum(['desktop', 'email', 'telegram'])).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const saved = await modules.ttdAccounts.upsertAccount({
        ...parsed.data,
        ownerId: req.user?.uid || 'local-dev-owner',
      });
      res.json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Account validation failed' });
    }
  });

  router.delete('/ttd-accounts/:id', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.json({ deleted: false });
      return;
    }
    const deleted = await modules.ttdAccounts.deleteAccount(String(req.params.id), req.user?.uid || 'local-dev-owner');
    res.json({ deleted });
  });

  router.get('/ttd-accounts/:id/email-events', requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.json([]);
      return;
    }
    res.json(modules.ttdAccounts.listEmailEvents(String(req.params.id), req.user?.uid || 'local-dev-owner'));
  });

  router.post('/ttd-accounts/:id/email-event', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.status(501).json({ error: 'TTDAccountManager unavailable' });
      return;
    }
    const schema = z.object({
      subject: z.string().min(1).max(300),
      bodySnippet: z.string().max(2000).default(''),
      receivedAt: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const ev = await modules.ttdAccounts.recordGmailBookingEvent({
        ownerId: req.user?.uid || 'local-dev-owner',
        ttdAccountId: String(req.params.id),
        ...parsed.data,
      });
      res.json(ev);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Account not found' });
    }
  });

  router.get('/ttd-accounts/:id/gmail/auth-url', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.ttdAccounts) {
      res.status(501).json({ error: 'TTDAccountManager unavailable' });
      return;
    }
    const account = await modules.ttdAccounts.getAccountById(
      String(req.params.id),
      req.user?.uid || 'local-dev-owner'
    );
    if (!account) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    const { GmailIntegrationManager } = await import('../modules/GmailIntegrationManager.js');
    const gmail = new GmailIntegrationManager(modules.ttdAccounts);
    const url = gmail.buildOAuthConsentUrl({
      gmailAddress: account.gmailAddress,
      ttdAccountId: account.id,
      redirectUri: `${req.protocol}://${req.get('host')}/api/ttd-accounts/gmail/callback`,
    });
    res.json({ configured: Boolean(url), authUrl: url, scopes: ['https://www.googleapis.com/auth/gmail.readonly'] });
  });

  router.get('/notifications/history', requireFirebaseAuth, async (_req, res) => {
    res.json(modules.repo ? await modules.repo.listNotificationHistory() : []);
  });

  // Guided Booking Assistant (persisted sessions!)
  router.get('/assistant/sessions', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    res.json(await modules.assistant.listSessions(req.user?.uid || 'local-dev-owner'));
  });

  router.post('/assistant/start', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      ttdAccountId: z.string().optional(),
      releaseId: z.string().optional(),
      serviceId: z.string().min(1).max(80),
      serviceName: z.string().min(1).max(120),
      officialUrl: z.string().url().optional(),
      profileId: z.string().optional(),
      preferredDate: z.string().optional(),
      pilgrimCount: z.number().int().min(1).max(10).optional(),
      launchBrowser: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const profile = parsed.data.profileId
      ? modules.preferences.getProfileById(parsed.data.profileId)
      : modules.preferences.getDefaultProfile();
    const account =
      parsed.data.ttdAccountId && modules.ttdAccounts
        ? await modules.ttdAccounts.getAccountById(parsed.data.ttdAccountId, ownerId)
        : null;

    const result = await modules.assistant.startGuidedSession({
      ...parsed.data,
      ownerId,
      ttdAccountId: account?.id || parsed.data.ttdAccountId || null,
      ttdAccountName: account?.friendlyName || null,
      officialUrl: parsed.data.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      profile,
    });
    res.json(result);
  });

  router.post('/assistant/:sessionId/step', requireFirebaseAuth, async (req, res) => {
    const schema = z.object({
      action: z.enum([
        'mark_auth_done',
        'mark_slot_selected',
        'approve_summary',
        'mark_payment_opened',
        'confirm',
        'fail',
        'close',
      ]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = await modules.assistant.advanceStep(String(req.params.sessionId), parsed.data.action);
    if (!updated) {
      res.status(404).json({ error: 'Guided session not found' });
      return;
    }
    res.json(updated);
  });

  // Booking History & Confirmation Tracking
  router.get('/bookings', requireFirebaseAuth, async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const ttdAccountId = typeof req.query.ttdAccountId === 'string' ? req.query.ttdAccountId : undefined;
    res.json(await modules.history.listBookingsAsync(status, ttdAccountId));
  });

  router.post('/bookings', requireFirebaseAuth, (req, res) => {
    const schema = z.object({
      ttdAccountId: z.string().optional(),
      ttdAccountName: z.string().optional(),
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

  router.patch('/bookings/:id', requireFirebaseAuth, (req, res) => {
    const updated = modules.history.updateConfirmation(String(req.params.id), req.body || {});
    if (!updated) {
      res.status(404).json({ error: 'Booking record not found' });
      return;
    }
    res.json(updated);
  });

  // Personal AI Agent (rate-limited + authenticated)
  router.post('/agent/query', agentLimiter, requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({ query: z.string().min(1).max(1000) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const response = await modules.agent.handleQuery(parsed.data.query, req.user?.uid || 'local-dev-owner');
    res.json(response);
  });

  router.get('/agent/history', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.repo) {
      res.json([]);
      return;
    }
    res.json(await modules.repo.listConversationMessages(req.user?.uid || 'local-dev-owner'));
  });

  // Agentic Booking Workflows (24-state persistent state machine)
  router.get('/workflows', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.workflowEngine) {
      res.json([]);
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    res.json(await modules.workflowEngine.listWorkflows(ownerId));
  });

  router.post('/workflows', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      serviceId: z.string().min(1),
      bookingMonth: z.string().optional(),
      preferredDate: z.string().optional(),
      pilgrimCount: z.number().int().min(1).max(10).optional(),
      ttdAccountId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const workflow = await modules.agent.executeToolCall('prepareSevaBooking', parsed.data, ownerId);
    res.status(201).json(workflow);
  });

  router.get('/workflows/:id', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.workflowEngine) {
      res.status(404).json({ error: 'Workflow engine unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const wf = await modules.workflowEngine.getWorkflow(String(req.params.id));
    if (!wf || wf.ownerId !== ownerId) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    res.json(wf);
  });

  router.post('/workflows/:id/step', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.workflowEngine) {
      res.status(400).json({ error: 'Workflow engine unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const workflowId = String(req.params.id);
    const existing = await modules.workflowEngine.getWorkflow(workflowId);
    if (!existing || existing.ownerId !== ownerId) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }

    const schema = z.object({
      action: z.enum([
        'selectAccount',
        'createBrowserSession',
        'checkAvailability',
        'pauseForAuth',
        'resumeAfterAuth',
        'requestApproval',
        'approveAndSubmit',
        'requestPaymentHandoff',
        'verifyConfirmation',
        'cancel',
      ]),
      ttdAccountId: z.string().optional(),
      accountRole: z.enum(['primary', 'secondary']).optional(),
      targetUrl: z.string().url().optional(),
      availabilityUrl: z.string().url().optional(),
      reason: z.enum(['AUTHENTICATION_REQUIRED', 'OTP_REQUIRED', 'CAPTCHA_REQUIRED', 'USER_ACTION_REQUIRED']).optional(),
      message: z.string().optional(),
      verificationUrl: z.string().url().optional(),
      displayedAmountInr: z.number().nonnegative().optional(),
      idempotencyKey: z.string().optional(),
      userApproved: z.boolean().optional(),
      paymentUrl: z.string().url().optional(),
      bookingReference: z.string().optional(),
      confirmationEvidence: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const p = parsed.data;
      switch (p.action) {
        case 'selectAccount':
          res.json(await modules.agent.executeToolCall('selectTTDAccount', { workflowId, ttdAccountId: p.ttdAccountId, accountRole: p.accountRole }, ownerId));
          return;
        case 'createBrowserSession':
          res.json(await modules.agent.executeToolCall('createCloudBrowserSession', { workflowId, targetUrl: p.targetUrl }, ownerId));
          return;
        case 'checkAvailability':
          res.json(await modules.agent.executeToolCall('checkOfficialAvailability', { workflowId, sessionId: existing.browserSessionId, availabilityUrl: p.availabilityUrl }, ownerId));
          return;
        case 'pauseForAuth':
          res.json(await modules.agent.executeToolCall('requestHumanAuthentication', { workflowId, sessionId: existing.browserSessionId, reason: p.reason || 'OTP_REQUIRED', message: p.message }, ownerId));
          return;
        case 'resumeAfterAuth':
          res.json(await modules.agent.executeToolCall('resumeBookingWorkflow', { workflowId, sessionId: existing.browserSessionId || undefined, verificationUrl: p.verificationUrl }, ownerId));
          return;
        case 'requestApproval':
          res.json(await modules.agent.executeToolCall('requestBookingApproval', { workflowId, displayedAmountInr: p.displayedAmountInr, notes: p.message }, ownerId));
          return;
        case 'approveAndSubmit':
          res.json(await modules.agent.executeToolCall('submitPermittedBooking', { workflowId, idempotencyKey: p.idempotencyKey || crypto.randomUUID(), userApproved: Boolean(p.userApproved) }, ownerId));
          return;
        case 'requestPaymentHandoff':
          res.json(await modules.agent.executeToolCall('requestPaymentHandoff', { workflowId, sessionId: existing.browserSessionId || undefined, paymentUrl: p.paymentUrl }, ownerId));
          return;
        case 'verifyConfirmation': {
          const result = await modules.agent.executeToolCall('verifyBookingConfirmation', {
            workflowId,
            bookingReference: p.bookingReference,
            confirmationEvidence: p.confirmationEvidence,
          }, ownerId);
          await modules.agent.executeToolCall('saveBookingRecord', {
            workflowId,
            bookingReference: p.bookingReference,
          }, ownerId);
          res.json(result);
          return;
        }
        case 'cancel': {
          const { workflow } = await modules.workflowEngine.transition(workflowId, 'CANCELLED', p.message || 'Cancelled by user');
          if (existing.browserSessionId && modules.browserAgent) {
            await modules.browserAgent.closeSession(existing.browserSessionId, false);
          }
          res.json(workflow);
          return;
        }
      }
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Workflow step failed' });
    }
  });

  router.get('/browser-sessions/:id', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.status(404).json({ error: 'Browser agent unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const session = await modules.browserAgent.getSession(String(req.params.id));
    if (!session || session.ownerId !== ownerId) {
      res.status(404).json({ error: 'Browser session not found' });
      return;
    }
    res.json(session);
  });

  router.post('/browser-sessions/:id/resume', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.status(404).json({ error: 'Browser agent unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const existing = await modules.browserAgent.getSession(String(req.params.id));
    if (!existing || existing.ownerId !== ownerId) {
      res.status(404).json({ error: 'Browser session not found' });
      return;
    }
    const schema = z.object({ verificationUrl: z.string().url().optional(), notes: z.string().optional() });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.json(await modules.browserAgent.resumeAfterHuman(existing.id, parsed.data));
  });

  router.get('/browser-sessions/:id/live-view', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.status(404).json({ error: 'Browser agent unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    try {
      const liveView = await modules.browserAgent.getAuthorizedLiveView(String(req.params.id), ownerId);
      res.json(liveView);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Live view unavailable';
      res.status(msg.includes('Unauthorized') ? 403 : 400).json({ error: msg });
    }
  });

  router.post('/browser-sessions/:id/reconnect', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.status(404).json({ error: 'Browser agent unavailable' });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    try {
      const session = await modules.browserAgent.reconnectSession(String(req.params.id), ownerId);
      res.json(session);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Reconnect failed';
      res.status(msg.includes('Unauthorized') ? 403 : 400).json({ error: msg });
    }
  });

  // TTD Account Safety Lock inspection & explicit manual-review unlock
  router.get('/ttd-accounts/:id/safety-lock', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.json({ locked: false });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const lock = await modules.browserAgent.safetyLocks.getLock(ownerId, String(req.params.id));
    res.json(lock ?? { locked: false, ttdAccountId: String(req.params.id) });
  });

  router.post('/ttd-accounts/:id/safety-lock/clear', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.browserAgent) {
      res.status(404).json({ error: 'Safety lock manager unavailable' });
      return;
    }
    const schema = z.object({
      manualReviewConfirmed: z.boolean(),
      reviewNotes: z.string().min(5).max(500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    try {
      const cleared = await modules.browserAgent.safetyLocks.clearLock({
        ownerId,
        ttdAccountId: String(req.params.id),
        manualReviewConfirmed: parsed.data.manualReviewConfirmed,
        reviewNotes: parsed.data.reviewNotes,
      });
      res.json(cleared);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Could not clear safety lock' });
    }
  });

  // Family Applicant Profiles (Primary Owner & Secondary Family)
  router.get('/applicants', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.applicants) {
      res.json([]);
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const ttdAccountId = typeof req.query.ttdAccountId === 'string' ? req.query.ttdAccountId : undefined;
    res.json(await modules.applicants.listApplicants(ownerId, ttdAccountId));
  });

  router.post('/applicants', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.applicants) {
      res.status(404).json({ error: 'Applicant manager unavailable' });
      return;
    }
    const schema = z.object({
      id: z.string().optional(),
      ttdAccountId: z.string().min(1),
      accountRole: z.enum(['primary', 'secondary']),
      fullName: z.string().min(2).max(120),
      age: z.number().int().min(1).max(120),
      gender: z.enum(['Male', 'Female', 'Other']),
      idProofType: z.enum(['Aadhaar_Masked', 'Passport', 'VoterID', 'PAN', 'DrivingLicense']),
      idProofLast4: z.string().min(4).max(20),
      contactPhone: z.string().min(4).max(20),
      contactEmail: z.string().email(),
      isOwner: z.boolean().optional(),
      consentGiven: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    try {
      res.status(201).json(await modules.applicants.upsertApplicant({ ...parsed.data, ownerId }));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to save applicant' });
    }
  });

  // Persistent Agent Tasks (e-DIP & Seva State Machine)
  router.get('/agent/tasks', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.taskEngine) {
      res.json([]);
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    const serviceId = typeof req.query.serviceId === 'string' ? req.query.serviceId : undefined;
    const ttdAccountId = typeof req.query.ttdAccountId === 'string' ? req.query.ttdAccountId : undefined;
    res.json(await modules.taskEngine.listTasks(ownerId, { serviceId, ttdAccountId }));
  });

  router.post('/agent/tasks/:id/advance', requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
    if (!modules.taskEngine) {
      res.status(404).json({ error: 'Task engine unavailable' });
      return;
    }
    const schema = z.object({
      toState: z.enum([
        'ANNOUNCED',
        'REGISTRATION_OPEN',
        'REGISTRATION_CLOSED',
        'APPLICATION_PREPARED',
        'AWAITING_HUMAN_ACTION',
        'APPLICATION_SUBMITTED',
        'LOTTERY_RESULT_PUBLISHED',
        'SELECTED',
        'NOT_SELECTED',
        'PAYMENT_PENDING',
        'CONFIRMED',
        'CANCELLED',
        'FAILED',
      ]),
      reason: z.string().min(1).max(300),
      approvalGranted: z.boolean().optional(),
      acknowledgementRef: z.string().optional(),
      paymentDeadline: z.string().optional(),
      bookingReference: z.string().optional(),
      confirmationEvidence: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const ownerId = req.user?.uid || 'local-dev-owner';
    try {
      const updated = await modules.taskEngine.advanceTask(String(req.params.id), ownerId, parsed.data);
      if (updated.state === 'CONFIRMED' && updated.bookingReference) {
        modules.history.createBooking({
          ttdAccountId: updated.ttdAccountId,
          ttdAccountName: updated.ttdAccountName,
          serviceId: updated.serviceId,
          serviceName: updated.serviceName,
          bookingReference: updated.bookingReference,
          darshanOrSevaDate: updated.bookingMonth,
          pilgrimCount: Math.max(1, updated.applicantIds.length),
          officialUrl: updated.officialPortalUrl,
          status: 'confirmed',
          paymentStatus: 'paid',
          confirmationNotes: `Task ${updated.taskId} confirmed (${updated.confirmationEvidence || ''})`,
        });
      }
      res.json(updated);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Could not advance task' });
    }
  });

  // Notification Channel Delivery Testing (In-app, Email, SMS, Telegram)
  router.post('/notifications/test', requireFirebaseAuth, async (req, res) => {
    const schema = z.object({
      channel: z.enum(['in_app', 'email', 'sms', 'telegram']),
      target: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    res.json(await modules.notifications.testChannelDelivery(parsed.data.channel, parsed.data.target));
  });

  return router;
}
