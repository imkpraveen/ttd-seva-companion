import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DistributedLockManager } from '../src/db/firestoreAdmin.js';
import { createApp } from '../src/index.js';
import { releaseDateExtractor } from '../src/modules/ReleaseDateExtractor.js';
import { buildIstTimestamp, subtractMinutesIst } from '../src/utils/timezone.js';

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

test('Express API integration: health, knowledge, and multilingual AI agent (EN/TE/TA)', async () => {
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

    const kbResp = await fetch(`${baseUrl}/api/knowledge`);
    assert.equal(kbResp.status, 200);
    const kbJson = (await kbResp.json()) as Array<{ id: string }>;
    assert.ok(kbJson.length >= 5);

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
