import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { BookingAssistant } from '../src/modules/BookingAssistant.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { NotificationManager } from '../src/modules/NotificationManager.js';
import { releaseDateExtractor } from '../src/modules/ReleaseDateExtractor.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { ttdServiceClassifier } from '../src/modules/TTDServiceClassifier.js';
import { UserPreferenceManager } from '../src/modules/UserPreferenceManager.js';
import { LocalEncryption } from '../src/utils/encryption.js';
import { redactSensitive } from '../src/utils/logger.js';

test('TTDServiceClassifier classifies English and Telugu announcements', () => {
  const en = ttdServiceClassifier.classify('TTD releases ₹300 Special Entry Darshan tickets for February 2027');
  assert.equal(en?.serviceId, 'sed-300');
  assert.equal(en?.language, 'en');

  const te = ttdServiceClassifier.classify('తిరుమల శ్రీవారి సుప్రభాత సేవ ఈ-డిప్ నమోదు ప్రకటన');
  assert.equal(te?.serviceId, 'edip-electronic-dip');
  assert.equal(te?.language, 'te');

  const srivari = ttdServiceClassifier.classify('Srivari Seva voluntary service quota for March 2027');
  assert.equal(srivari?.serviceId, 'srivari-seva');
  assert.equal(srivari?.category, 'voluntary_seva');
});

test('ReleaseDateExtractor distinguishes confirmed vs tentative and parses IST times', async () => {
  const confirmed = await releaseDateExtractor.extract(
    'TTD Official Press Release: ₹300 Special Entry Darshan',
    'TTD will release ₹300 Special Entry Darshan quota for February 2027 on 24-11-2026 at 10:00 AM via https://ttdevasthanams.ap.gov.in/',
    'https://news.tirumala.org/',
    true
  );
  assert.ok(confirmed);
  assert.equal(confirmed.releaseDate, '2026-11-24');
  assert.equal(confirmed.releaseTime, '10:00');
  assert.equal(confirmed.confirmationStatus, 'confirmed');
  assert.equal(confirmed.bookingMonth, 'February 2027');

  const tentative = await releaseDateExtractor.extract(
    'Expected Srivari Seva Release',
    'Srivari Seva applications are expected to open around January 27, 2027 at 10:00 AM.',
    'https://news.tirumala.org/',
    false
  );
  assert.ok(tentative);
  assert.equal(tentative.confirmationStatus, 'tentative');
});

test('LocalEncryption and UserPreferenceManager enforce consent and block prohibited secrets', () => {
  const keyHex = crypto.randomBytes(32).toString('hex');
  const enc = new LocalEncryption(keyHex);
  const cipher = enc.encrypt('Tirumala Cottage');
  assert.notEqual(cipher, 'Tirumala Cottage');
  assert.equal(enc.decrypt(cipher), 'Tirumala Cottage');

  const db = getDatabase(':memory:');
  const prefs = new UserPreferenceManager(db, enc);

  assert.throws(() => {
    prefs.upsertProfile({
      profileName: 'No Consent',
      isDefault: true,
      consentGiven: false,
      preferredDarshanTypes: [],
      preferredSevas: [],
      preferredMonths: [],
      preferredDates: [],
      preferredTimeSlots: [],
      pilgrimCount: 2,
      preferredReportingLocation: 'ATC',
      accommodationPreference: 'None',
    });
  }, /consent/i);

  assert.throws(() => {
    prefs.upsertProfile({
      profileName: 'Unsafe Profile',
      isDefault: true,
      consentGiven: true,
      preferredDarshanTypes: [],
      preferredSevas: [],
      preferredMonths: [],
      preferredDates: [],
      preferredTimeSlots: [],
      pilgrimCount: 2,
      preferredReportingLocation: 'ATC',
      accommodationPreference: 'None',
      notes: '1234 5678 9012',
    });
  }, /Security Policy Violation/i);

  const saved = prefs.upsertProfile({
    profileName: 'Valid Family Profile',
    isDefault: true,
    consentGiven: true,
    preferredDarshanTypes: ['₹300 Special Entry Darshan'],
    preferredSevas: ['Kalyanotsavam'],
    preferredMonths: ['February 2027'],
    preferredDates: ['2027-02-15'],
    preferredTimeSlots: ['10:00 AM'],
    pilgrimCount: 3,
    preferredReportingLocation: 'Tirumala / ATC',
    accommodationPreference: 'Tirumala Cottage',
  });
  assert.equal(saved.pilgrimCount, 3);
  assert.equal(prefs.getDefaultProfile()?.profileName, 'Valid Family Profile');
});

test('AnnouncementMonitor deduplicates and detects schedule changes', async () => {
  const db = getDatabase(':memory:');
  const sources = new SourceVerificationManager(db);
  const monitor = new AnnouncementMonitor(db, sources);

  const first = await monitor.ingestAnnouncementText({
    title: 'Kalyanotsavam Quota for April 2027',
    rawText: 'Kalyanotsavam quota for April 2027 releases on 21-01-2027 at 10:00 AM.',
    isOfficial: true,
  });
  assert.equal(first.status, 'new');

  const dup = await monitor.ingestAnnouncementText({
    title: 'Kalyanotsavam Quota for April 2027',
    rawText: 'Kalyanotsavam quota for April 2027 releases on 21-01-2027 at 10:00 AM.',
    isOfficial: true,
  });
  assert.equal(dup.status, 'duplicate');

  const changed = await monitor.ingestAnnouncementText({
    title: 'Kalyanotsavam Quota Revised for April 2027',
    rawText: 'Kalyanotsavam quota for April 2027 releases on 22-01-2027 at 11:00 AM.',
    isOfficial: true,
  });
  assert.equal(changed.status, 'changed');
  assert.equal(monitor.getReleaseHistory(first.announcement!.id).length, 1);
});

test('NotificationManager schedules reminders without duplicates', async () => {
  const db = getDatabase(':memory:');
  const sources = new SourceVerificationManager(db);
  const monitor = new AnnouncementMonitor(db, sources);
  const notifications = new NotificationManager(db);

  const res = await monitor.ingestAnnouncementText({
    title: 'Srivari Seva May 2027',
    rawText: 'Srivari Seva quota for May 2027 releases on 27-02-2027 at 10:00 AM.',
    isOfficial: true,
  });

  const firstPass = notifications.scheduleRemindersForRelease(res.announcement!);
  assert.equal(firstPass.length, 3);

  const secondPass = notifications.scheduleRemindersForRelease(res.announcement!);
  assert.equal(secondPass.length, 0);
});

test('BookingAssistant never auto-confirms when payment page opens and logger redacts PII', async () => {
  const db = getDatabase(':memory:');
  const { DataRepository } = await import('../src/db/repository.js');
  const repo = new DataRepository(db);
  const history = new BookingHistoryManager(db);
  const assistant = new BookingAssistant(history, repo);

  const { session, booking } = await assistant.startGuidedSession({
    serviceId: 'sed-300',
    serviceName: '₹300 Special Entry Darshan',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    launchBrowser: false,
  });

  await assistant.advanceStep(session.sessionId, 'mark_payment_opened');
  const updated = history.getBookingById(booking.id)!;
  assert.equal(updated.status, 'awaiting_payment');
  assert.equal(updated.paymentStatus, 'pending_verification');

  const redacted = redactSensitive({ email: 'user@example.com', note: '1234 5678 9012' }) as Record<string, string>;
  assert.equal(redacted.email, '[REDACTED]');
  assert.equal(redacted.note, '[REDACTED_ID]');
});
