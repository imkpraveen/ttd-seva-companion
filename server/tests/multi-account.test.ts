import assert from 'node:assert/strict';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { AgentService } from '../src/modules/AgentService.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { BookingAssistant } from '../src/modules/BookingAssistant.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { MemoryManager } from '../src/modules/MemoryManager.js';
import { NotificationManager } from '../src/modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../src/modules/serviceCatalogue.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../src/modules/TTDAccountManager.js';
import { UserPreferenceManager } from '../src/modules/UserPreferenceManager.js';

test('Multi-Account Personal TTD: all 10 isolation, workflow, Gmail, and AI selection scenarios', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const accountsMgr = new TTDAccountManager(db);
  const history = new BookingHistoryManager(db);
  const assistant = new BookingAssistant(history, repo);
  const sources = new SourceVerificationManager(db);
  const monitor = new AnnouncementMonitor(db, sources);
  const preferences = new UserPreferenceManager(db);
  const notifications = new NotificationManager(db);
  const services = new ServiceCatalogueManager(db);
  const memory = new MemoryManager(repo);
  const agent = new AgentService(monitor, preferences, notifications, history, services, memory, repo, accountsMgr);

  // 1, 2, 3, 5: Configure both accounts with distinct Gmail, masked mobile, and independent preferences
  const primary = await accountsMgr.upsertAccount({
    ownerId: 'owner-1',
    friendlyName: 'Primary TTD Account',
    accountRole: 'primary',
    gmailAddress: 'primary.ttd@gmail.com',
    mobileNumber: '9876543210',
    gmailOAuthConnected: true,
    consentGiven: true,
    preferredSevas: ['Suprabhatam'],
    pilgrimCount: 2,
    notificationChannels: ['desktop', 'email'],
  });

  const secondary = await accountsMgr.upsertAccount({
    ownerId: 'owner-1',
    friendlyName: 'Secondary TTD Account',
    accountRole: 'secondary',
    gmailAddress: 'secondary.ttd@gmail.com',
    mobileNumber: '9123456789',
    gmailOAuthConnected: true,
    consentGiven: true,
    preferredSevas: ['Kalyanotsavam'],
    pilgrimCount: 4,
    notificationChannels: ['desktop'],
  });

  const list = await accountsMgr.listAccounts('owner-1');
  assert.equal(list.length, 2);
  assert.equal(primary.gmailAddress, 'primary.ttd@gmail.com');
  assert.equal(secondary.gmailAddress, 'secondary.ttd@gmail.com');
  assert.equal(primary.maskedMobile, '******3210');
  assert.equal(secondary.maskedMobile, '******6789');
  assert.deepEqual(primary.preferredSevas, ['Suprabhatam']);
  assert.deepEqual(secondary.preferredSevas, ['Kalyanotsavam']);

  // 6: No cross-account / cross-owner leakage
  const otherOwnerList = await accountsMgr.listAccounts('attacker-uid');
  assert.equal(otherOwnerList.length, 0);

  // 4, 7, 8: Independent booking workflows, independent failure & confirmation
  const pSession = await assistant.startGuidedSession({
    ownerId: 'owner-1',
    ttdAccountId: primary.id,
    ttdAccountName: primary.friendlyName,
    serviceId: 'suprabhatam',
    serviceName: 'Suprabhatam',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    pilgrimCount: primary.pilgrimCount,
  });

  const sSession = await assistant.startGuidedSession({
    ownerId: 'owner-1',
    ttdAccountId: secondary.id,
    ttdAccountName: secondary.friendlyName,
    serviceId: 'kalyanotsavam',
    serviceName: 'Kalyanotsavam',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    pilgrimCount: secondary.pilgrimCount,
  });

  // Confirm Primary, Fail Secondary independently
  await assistant.advanceStep(pSession.session.sessionId, 'confirm');
  history.updateConfirmation(pSession.booking.id, { status: 'confirmed', paymentStatus: 'paid', bookingReference: 'TTD-PRI-001' });

  await assistant.advanceStep(sSession.session.sessionId, 'fail');
  history.updateConfirmation(sSession.booking.id, { status: 'failed', paymentStatus: 'failed' });

  const primaryBookings = history.listBookings(undefined, primary.id);
  const secondaryBookings = history.listBookings(undefined, secondary.id);
  assert.equal(primaryBookings.length, 1);
  assert.equal(secondaryBookings.length, 1);
  assert.equal(primaryBookings[0].status, 'confirmed');
  assert.equal(secondaryBookings[0].status, 'failed');

  // 9: Account-specific Gmail confirmation event detection with OTP redaction
  const emailEv = await accountsMgr.recordGmailBookingEvent({
    ownerId: 'owner-1',
    ttdAccountId: primary.id,
    subject: 'TTD Booking Confirmed Ref TTD-PRI-001 OTP 482910',
    bodySnippet: 'Your Suprabhatam e-ticket is confirmed.',
  });
  assert.equal(emailEv.detectedType, 'booking_confirmation');
  assert.equal(emailEv.bookingReference, 'TTD-PRI-001');
  assert.ok(!emailEv.subject.includes('482910'));
  assert.equal(accountsMgr.listEmailEvents(secondary.id, 'owner-1').length, 0);

  // 10: AI account selection & TTD rule notice
  const prepPrimary = await agent.handleQuery('Prepare booking for my primary account.', 'owner-1');
  assert.equal(prepPrimary.intent, 'prepare_account_booking');
  assert.equal(prepPrimary.suggestedAction?.ttdAccountId, primary.id);

  const histSecondary = await agent.handleQuery('Show secondary account booking history.', 'owner-1');
  assert.equal(histSecondary.intent, 'account_booking_history');
  assert.ok(histSecondary.reply.includes('Kalyanotsavam'));
  assert.ok(!histSecondary.reply.includes('Suprabhatam'));

  const bothPrep = await agent.handleQuery('Prepare Suprabhata Seva for both accounts.', 'owner-1');
  assert.equal(bothPrep.intent, 'prepare_both_accounts');
  assert.ok(bothPrep.reply.includes('TTD Rule Notice'));

  const ambiguous = await agent.handleQuery('Prepare booking for my TTD account.', 'owner-1');
  assert.equal(ambiguous.needsClarification, true);
});
