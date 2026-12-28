import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { AgentService } from '../src/modules/AgentService.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { GmailIntegrationManager } from '../src/modules/GmailIntegrationManager.js';
import { NotificationManager } from '../src/modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../src/modules/serviceCatalogue.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../src/modules/TTDAccountManager.js';
import { ttdServiceClassifier } from '../src/modules/TTDServiceClassifier.js';
import { UserPreferenceManager } from '../src/modules/UserPreferenceManager.js';

test('Classifier covers Visesha Pooja, Divya Darshan, Sarva Darshan, and all core TTD services', () => {
  assert.equal(ttdServiceClassifier.classify('Visesha Pooja tickets released')?.serviceId, 'visesha-pooja');
  assert.equal(ttdServiceClassifier.classify('Divya Darshan footpath tokens')?.serviceId, 'divya-darshan');
  assert.equal(ttdServiceClassifier.classify('Sarva Darshan queue status')?.serviceId, 'sarva-darshan');
  assert.equal(ttdServiceClassifier.classify('Slotted Sarva Darshan SSD tokens')?.serviceId, 'ssd-tokens');
  assert.equal(ttdServiceClassifier.classify('Suprabhatam e-DIP')?.serviceId, 'edip-electronic-dip');
  assert.equal(ttdServiceClassifier.classify('Suprabhatam seva')?.serviceId, 'suprabhatam');
  assert.equal(ttdServiceClassifier.classify('Thomala Seva')?.serviceId, 'thomala-seva');
  assert.equal(ttdServiceClassifier.classify('Archana seva')?.serviceId, 'archana');
  assert.equal(ttdServiceClassifier.classify('Kalyanotsavam')?.serviceId, 'kalyanotsavam');
  assert.equal(ttdServiceClassifier.classify('Unjal Seva')?.serviceId, 'unjal-seva');
  assert.equal(ttdServiceClassifier.classify('Arjitha Brahmotsavam')?.serviceId, 'arjitha-brahmotsavam');
  assert.equal(ttdServiceClassifier.classify('Tirumala accommodation quota')?.serviceId, 'tirumala-accommodation');
});

test('GmailIntegrationManager builds minimum-scope OAuth URL and parses confirmation emails safely', async () => {
  const db = getDatabase(':memory:');
  const accounts = new TTDAccountManager(db);
  const acc = await accounts.upsertAccount({
    ownerId: 'owner-1',
    friendlyName: 'Primary',
    accountRole: 'primary',
    gmailAddress: 'primary@gmail.com',
    mobileNumber: '9876543210',
    consentGiven: true,
  });

  const gmail = new GmailIntegrationManager(accounts);
  const url = gmail.buildOAuthConsentUrl({
    gmailAddress: acc.gmailAddress,
    ttdAccountId: acc.id,
    redirectUri: 'https://ttd-seva-companion.cloud.run/api/ttd-accounts/gmail/callback',
    clientId: 'test-client-id',
  });
  assert.ok(url?.includes('gmail.readonly'));
  assert.ok(url?.includes('login_hint=primary%40gmail.com'));

  const parsed = await gmail.ingestAuthorizedEmail({
    ownerId: 'owner-1',
    ttdAccountId: acc.id,
    subject: 'TTD Booking Confirmed TTD-2027-998811 OTP 123456',
    bodySnippet: 'Kalyanotsavam confirmed for 2027-02-15.',
  });
  assert.equal(parsed.parsed.bookingReference, 'TTD-2027-998811');
  assert.equal(parsed.parsed.serviceName, 'Kalyanotsavam');
  assert.equal(parsed.parsed.bookingDate, '2027-02-15');
  assert.ok(!parsed.event.subject.includes('123456'));
});

test('NotificationManager does not mark sentAt when no provider acknowledges delivery', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const sources = new SourceVerificationManager(db);
  const monitor = new AnnouncementMonitor(db, sources);
  const notifications = new NotificationManager(db, repo);

  const res = await monitor.ingestAnnouncementText({
    title: 'Visesha Pooja March 2027',
    rawText: 'Visesha Pooja quota for March 2027 releases on 21-12-2026 at 10:00 AM.',
    isOfficial: true,
  });

  const created = notifications.scheduleRemindersForRelease(res.announcement!);
  assert.ok(created.length > 0);
  // With no SSE listeners and no SMTP/Telegram configured, sentAt must remain null
  const due = await notifications.processDueNotifications();
  const list = notifications.listNotifications();
  assert.ok(due.length >= 0);
  assert.equal(list[0].sentAt, null);
});

test('AgentService executeToolCall validates arguments with strict Zod schemas', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const sources = new SourceVerificationManager(db);
  const monitor = new AnnouncementMonitor(db, sources);
  const preferences = new UserPreferenceManager(db);
  const notifications = new NotificationManager(db, repo);
  const history = new BookingHistoryManager(db, repo);
  const services = new ServiceCatalogueManager(db);
  const agent = new AgentService(monitor, preferences, notifications, history, services, undefined, repo);

  const valid = (await agent.executeToolCall('validateBookingPreparation', {
    serviceId: 'sed-300',
    preferredDate: '2027-02-15',
    pilgrimCount: 2,
  })) as { valid: boolean };
  assert.equal(valid.valid, true);

  await assert.rejects(
    agent.executeToolCall('validateBookingPreparation', { serviceId: 'sed-300', pilgrimCount: 99 })
  );
  await assert.rejects(agent.executeToolCall('arbitrarySQL', {}));

  await repo.recordMonitorRun({
    id: crypto.randomUUID(),
    workerId: 'test-worker',
    status: 'success',
    checkedSources: 3,
    newCount: 1,
    changedCount: 0,
    durationMs: 120,
    executedAt: new Date().toISOString(),
  });
  const runs = await repo.listMonitorRuns(5);
  assert.equal(runs.length, 1);
});
