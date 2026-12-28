import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DistributedLockManager } from '../src/db/firestoreAdmin.js';
import { DataRepository } from '../src/db/repository.js';
import { createApp } from '../src/index.js';
import { isAuthorizedOwner } from '../src/middleware/auth.js';
import { BookingAssistant } from '../src/modules/BookingAssistant.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { MemoryManager } from '../src/modules/MemoryManager.js';
import { getNotificationPriority } from '../src/modules/NotificationManager.js';
import { releaseDateExtractor } from '../src/modules/ReleaseDateExtractor.js';
import { buildIstTimestamp, subtractMinutesIst } from '../src/utils/timezone.js';

test('Single-owner allowlist rejects unauthorized users and allows verified owner', () => {
  assert.equal(
    isAuthorizedOwner('uid-123', 'praveenkumarkaruppan@gmail.com', true, '', 'praveenkumarkaruppan@gmail.com'),
    true
  );
  assert.equal(
    isAuthorizedOwner('uid-999', 'other@gmail.com', true, '', 'praveenkumarkaruppan@gmail.com'),
    false
  );
  assert.equal(
    isAuthorizedOwner('uid-123', 'praveenkumarkaruppan@gmail.com', false, '', 'praveenkumarkaruppan@gmail.com'),
    false
  );
  assert.equal(
    isAuthorizedOwner('owner-uid-1', 'any@example.com', true, 'owner-uid-1', 'praveenkumarkaruppan@gmail.com'),
    true
  );
  assert.equal(
    isAuthorizedOwner('other-uid-2', 'praveenkumarkaruppan@gmail.com', true, 'owner-uid-1', 'praveenkumarkaruppan@gmail.com'),
    false
  );
});

test('ReleaseDateExtractor never invents a release date and flags ambiguous items for human verification', async () => {
  const ambiguous = await releaseDateExtractor.extract(
    'TTD Darshan Update',
    'TTD announced updates regarding ₹300 Special Entry Darshan arrangements.',
    'https://news.tirumala.org/',
    true
  );
  assert.ok(ambiguous);
  assert.equal(ambiguous.releaseDate, null);
  assert.equal(ambiguous.confirmationStatus, 'needs_verification');
});

test('Timezone utilities handle IST (+05:30) and midnight subtraction accurately', () => {
  const ts = buildIstTimestamp('2027-02-15', '00:15');
  assert.equal(ts, '2027-02-15T00:15:00+05:30');
  const minus30 = subtractMinutesIst(ts, 30);
  assert.ok(minus30.startsWith('2027-02-14T23:45:00'));
});

test('DistributedLockManager prevents duplicate monitor runs across multiple instances', async () => {
  const db = getDatabase(':memory:');
  const lock = new DistributedLockManager(db);

  const instanceA = await lock.acquire('ttd-monitor-job', 'cloud-run-instance-a', 120);
  const instanceB = await lock.acquire('ttd-monitor-job', 'cloud-run-instance-b', 120);
  assert.equal(instanceA, true);
  assert.equal(instanceB, false);

  await lock.release('ttd-monitor-job', 'cloud-run-instance-a');
  const instanceBAfterRelease = await lock.acquire('ttd-monitor-job', 'cloud-run-instance-b', 120);
  assert.equal(instanceBAfterRelease, true);
});

test('BookingAssistant persists sessions in DataRepository across restarts', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const history = new BookingHistoryManager(db);
  const assistant1 = new BookingAssistant(history, repo);

  const { session } = await assistant1.startGuidedSession({
    ownerId: 'owner-1',
    serviceId: 'suprabhatam',
    serviceName: 'Suprabhatam',
    officialUrl: 'https://ttdevasthanams.ap.gov.in/',
    launchBrowser: false,
  });
  assert.equal(session.state, 'AWAITING_USER');

  // Simulate new Cloud Run instance reading from shared repository
  const assistant2 = new BookingAssistant(history, repo);
  const loaded = await assistant2.getSession(session.sessionId);
  assert.ok(loaded);
  assert.equal(loaded.serviceId, 'suprabhatam');

  const updated = await assistant2.advanceStep(session.sessionId, 'mark_auth_done');
  assert.equal(updated?.state, 'IN_PROGRESS');
});

test('MemoryManager persists preferences and blocks sensitive secrets', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const memory = new MemoryManager(repo);

  await memory.remember({
    ownerId: 'owner-1',
    memoryKey: 'preferred_sevas',
    category: 'seva',
    value: ['Suprabhata Seva', 'Thomala Seva'],
    consentGiven: true,
  });

  const summary = await memory.getSummaryForAgent('owner-1');
  assert.deepEqual(summary.preferred_sevas, ['Suprabhata Seva', 'Thomala Seva']);

  await assert.rejects(
    memory.remember({
      ownerId: 'owner-1',
      memoryKey: 'bad',
      category: 'general',
      value: '1234 5678 9012',
      consentGiven: true,
    }),
    /Security Policy Violation/i
  );
});

test('Notification priorities classify CRITICAL, IMPORTANT, and INFORMATIONAL', () => {
  assert.equal(getNotificationPriority('release_live'), 'CRITICAL');
  assert.equal(getNotificationPriority('one_day_before'), 'IMPORTANT');
  assert.equal(getNotificationPriority('announcement_detected'), 'INFORMATIONAL');
});

test('Express API integration: health, knowledge, AI clarification, memory, and Tamil query', async () => {
  const { app } = createApp(':memory:');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const healthResp = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = (await healthResp.json()) as { ok: boolean; timezone: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.timezone, 'Asia/Kolkata');

    // Ambiguous booking prep must ask clarification instead of silently substituting a service
    const clarifyResp = await fetch(`${baseUrl}/api/agent/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'Prepare my seva booking' }),
    });
    assert.equal(clarifyResp.status, 200);
    const clarifyJson = (await clarifyResp.json()) as { needsClarification?: boolean };
    assert.equal(clarifyJson.needsClarification, true);

    // Tamil query
    const taResp = await fetch(`${baseUrl}/api/agent/query`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'TTD தரிசனம் விதிகள் என்ன?' }),
    });
    assert.equal(taResp.status, 200);
    const taJson = (await taResp.json()) as { language: string; citations: unknown[] };
    assert.equal(taJson.language, 'ta');
    assert.ok(taJson.citations.length > 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
