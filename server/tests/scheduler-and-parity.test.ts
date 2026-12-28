import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { config } from '../src/config/env.js';
import { createApp } from '../src/index.js';

test('Scheduler endpoint enforces SCHEDULER_SECRET, creates monitorRuns, and handles duplicate locks', async () => {
  const originalSecret = config.schedulerSecret;
  config.schedulerSecret = 'test-scheduler-secret-xyz';

  const { app, lockManager, repo } = createApp(':memory:');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Missing secret -> 403
    const missingResp = await fetch(`${baseUrl}/api/internal/monitor/run`, { method: 'POST' });
    assert.equal(missingResp.status, 403);

    // 2. Invalid secret -> 403
    const invalidResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'wrong-secret' },
    });
    assert.equal(invalidResp.status, 403);

    // 3. Duplicate execution while lock is held -> 202 skipped
    await lockManager.acquire('ttd-monitor-job', 'other-cloud-run-instance', 120);
    const dupResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'test-scheduler-secret-xyz' },
    });
    assert.equal(dupResp.status, 202);
    const dupJson = (await dupResp.json()) as { skipped: boolean };
    assert.equal(dupJson.skipped, true);
    await lockManager.release('ttd-monitor-job', 'other-cloud-run-instance');

    // 4. Valid secret -> 200 and monitorRuns record created
    const validResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'test-scheduler-secret-xyz' },
    });
    assert.equal(validResp.status, 200);
    const runs = await repo.listMonitorRuns(5);
    assert.equal(runs.length, 1);
  } finally {
    config.schedulerSecret = originalSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Firestore-parity async methods work seamlessly in local/test mode', async () => {
  const { app } = createApp(':memory:');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const [rel, src, notif, settings] = await Promise.all([
      fetch(`${baseUrl}/api/releases`).then((r) => r.json() as Promise<unknown[]>),
      fetch(`${baseUrl}/api/sources`).then((r) => r.json() as Promise<unknown[]>),
      fetch(`${baseUrl}/api/notifications`).then((r) => r.json() as Promise<unknown[]>),
      fetch(`${baseUrl}/api/settings/notifications`).then((r) => r.json() as Promise<{ desktopEnabled: boolean }>),
    ]);
    assert.ok(rel.length > 0);
    assert.equal(src.length, 3);
    assert.ok(Array.isArray(notif));
    assert.equal(settings.desktopEnabled, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
