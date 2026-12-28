import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { config } from '../src/config/env.js';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { createApp } from '../src/index.js';
import { AccountSafetyLockManager } from '../src/modules/AccountSafetyLockManager.js';
import {
  AgentTaskEngine,
  detectRegistrationWindowState,
  syncTasksWithAnnouncements,
} from '../src/modules/AgentTaskEngine.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { FamilyApplicantManager } from '../src/modules/FamilyApplicantManager.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../src/modules/TTDAccountManager.js';
import type { ReleaseAnnouncement } from '../src/types/domain.js';

const REAL_TIRUMALA_EDIP_URL =
  'https://news.tirumala.org/march-2027-darshan-and-accommodation-quota-details-_-%E0%B0%AE%E0%B0%BE%E0%B0%B0%E0%B1%8D%E0%B0%9A%E0%B0%BF-%E0%B0%A8%E0%B1%86%E0%B0%B2-%E0%B0%A6%E0%B0%B0%E0%B1%8D%E0%B0%B6%E0%B0%A8-%E0%B0%AE%E0%B0%B0/';

const REAL_TIRUMALA_EDIP_TEXT =
  'Arjitha Seva Tickets on December 19: The online quota for Arjitha Sevas of Tirumala Sri Venkateswara Swamy, including Suprabhatam, Thomala, Archana and Ashtadala Pada Padmaradhana, will be released on December 19 at 10 AM. Devotees can register online for the electronic dip process until 10 AM on December 21. Those who are allotted tickets through the electronic dip must make payment before 12noon of December 23 to confirm their tickets.';

function buildRealFormatAnnouncement(overrides: Partial<ReleaseAnnouncement> = {}): ReleaseAnnouncement {
  return {
    id: 'real-fmt-march-2027-edip',
    serviceId: 'edip-electronic-dip',
    serviceName: 'e-DIP Electronic Dip Registration',
    category: 'edip',
    title: 'March 2027 Darshan and Accommodation Quota Details',
    rawText: REAL_TIRUMALA_EDIP_TEXT,
    language: 'en',
    bookingMonth: 'March 2027',
    releaseDate: '2026-12-19',
    releaseTime: '10:00',
    releaseTimestampIst: '2026-12-19T10:00:00+05:30',
    registrationDeadline: '2026-12-21T10:00:00+05:30',
    paymentDeadline: '2026-12-23T12:00:00+05:30',
    officialBookingUrl: 'https://ttdevasthanams.ap.gov.in/',
    sourceUrl: REAL_TIRUMALA_EDIP_URL,
    sourceName: 'TTD News Portal',
    publishedAt: '2026-12-12T10:00:00+05:30',
    lastCheckedAt: '2026-12-12T10:30:00+05:30',
    confirmationStatus: 'confirmed',
    confidenceScore: 0.96,
    contentHash: 'real-fmt-march-2027-hash',
    createdAt: '2026-12-12T10:30:00+05:30',
    updatedAt: '2026-12-12T10:30:00+05:30',
    ...overrides,
  };
}

test('REAL-FORMAT PARSER: news.tirumala.org March 2027 e-DIP announcement parses and transitions ANNOUNCED -> REGISTRATION_OPEN -> REGISTRATION_CLOSED in IST', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const sources = new SourceVerificationManager(db, repo);
  const monitor = new AnnouncementMonitor(db, sources, undefined, repo);

  const ingested = await monitor.ingestAnnouncementText({
    title: 'March 2027 Darshan and Accommodation Quota Details',
    rawText: REAL_TIRUMALA_EDIP_TEXT,
    sourceUrl: REAL_TIRUMALA_EDIP_URL,
    sourceName: 'TTD News Portal',
  });

  assert.equal(ingested.status, 'new');
  const parsed = ingested.announcement!;
  assert.equal(parsed.sourceUrl, REAL_TIRUMALA_EDIP_URL);
  assert.ok(parsed.rawText.includes('electronic dip'));

  // Before Dec 19 10:00 IST -> ANNOUNCED (even though publishedAt is Dec 12)
  const beforeOpen = detectRegistrationWindowState(
    parsed,
    Date.parse('2026-12-18T10:00:00+05:30')
  );
  assert.equal(beforeOpen.state, 'ANNOUNCED');

  // Inside window (Dec 20 10:00 IST) -> REGISTRATION_OPEN
  const duringOpen = detectRegistrationWindowState(
    parsed,
    Date.parse('2026-12-20T10:00:00+05:30')
  );
  assert.equal(duringOpen.state, 'REGISTRATION_OPEN');

  // After Dec 21 10:00 IST (Dec 21 11:00 IST) -> REGISTRATION_CLOSED
  const afterClose = detectRegistrationWindowState(
    parsed,
    Date.parse('2026-12-21T11:00:00+05:30')
  );
  assert.equal(afterClose.state, 'REGISTRATION_CLOSED');
  assert.ok(afterClose.evidence.length > 0);
});

test('REGISTRATION WINDOW EDGE CASES: explicit closure, unknown dates, and backward-transition protection', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const safetyLocks = new AccountSafetyLockManager(repo);
  const taskEngine = new AgentTaskEngine(repo, safetyLocks);
  const accountsMgr = new TTDAccountManager(db);
  const applicantsMgr = new FamilyApplicantManager(repo);

  const ownerId = 'owner-edge-1';
  const primaryAcc = await accountsMgr.upsertAccount({
    ownerId,
    friendlyName: 'Primary TTD',
    accountRole: 'primary',
    gmailAddress: 'primary@gmail.com',
    mobileNumber: '9876500001',
    consentGiven: true,
  });
  const ownerApplicant = await applicantsMgr.upsertApplicant({
    ownerId,
    ttdAccountId: primaryAcc.id,
    accountRole: 'primary',
    fullName: 'Owner Devotee',
    age: 34,
    gender: 'Male',
    idProofType: 'Aadhaar_Masked',
    idProofLast4: '1234',
    contactPhone: '9876500001',
    contactEmail: 'primary@gmail.com',
    isOwner: true,
    consentGiven: true,
  });

  const applicantsMap = new Map([[primaryAcc.id, [ownerApplicant]]]);

  // 1. Unknown registration dates -> stays ANNOUNCED, never REGISTRATION_CLOSED
  const unknownAnn = buildRealFormatAnnouncement({
    id: 'unknown-dates-ann',
    title: 'Upcoming e-DIP Notification',
    rawText: 'TTD will announce the electronic dip schedule shortly.',
    releaseDate: null,
    releaseTime: null,
    releaseTimestampIst: null,
    registrationDeadline: null,
    paymentDeadline: null,
    publishedAt: '2026-12-01T10:00:00+05:30',
  });
  const unknownWindow = detectRegistrationWindowState(
    unknownAnn,
    Date.parse('2026-12-25T10:00:00+05:30')
  );
  assert.equal(unknownWindow.state, 'ANNOUNCED');

  // 2. Explicit closure announcement -> REGISTRATION_CLOSED
  const closedAnn = buildRealFormatAnnouncement({
    id: 'explicit-closed-ann',
    rawText: 'The online electronic dip registration is closed for March 2027 quota.',
  });
  const closedWindow = detectRegistrationWindowState(
    closedAnn,
    Date.parse('2026-12-20T10:00:00+05:30')
  );
  assert.equal(closedWindow.state, 'REGISTRATION_CLOSED');

  // 3. Existing APPLICATION_SUBMITTED / CONFIRMED task is NEVER moved backwards when window closes
  const created = await taskEngine.processAnnouncement(
    ownerId,
    buildRealFormatAnnouncement(),
    [primaryAcc],
    applicantsMap,
    Date.parse('2026-12-20T10:00:00+05:30')
  );
  assert.equal(created.length, 1);
  assert.equal(created[0].state, 'REGISTRATION_OPEN');
  assert.equal(created[0].sourceUrl, REAL_TIRUMALA_EDIP_URL);
  assert.ok(created[0].detectionEvidence);

  await taskEngine.advanceTask(created[0].taskId, ownerId, {
    toState: 'APPLICATION_SUBMITTED',
    approvalGranted: true,
    acknowledgementRef: 'TTD-EDIP-ACK-991',
    reason: 'Submitted on official TTD portal',
  });
  const submitted = await taskEngine.getTask(created[0].taskId, ownerId);
  assert.equal(submitted?.state, 'APPLICATION_SUBMITTED');

  // Now process expired announcement on Dec 22 -> must preserve APPLICATION_SUBMITTED
  await taskEngine.processAnnouncement(
    ownerId,
    buildRealFormatAnnouncement(),
    [primaryAcc],
    applicantsMap,
    Date.parse('2026-12-22T10:00:00+05:30')
  );
  const afterExpired = await taskEngine.getTask(created[0].taskId, ownerId);
  assert.equal(afterExpired?.state, 'APPLICATION_SUBMITTED');
});

test('SCHEDULER INTEGRATION: missing family profile skipped, both accounts isolated, duplicate/concurrent runs idempotent, safety lock enforced, and failure recovery', async () => {
  const db = getDatabase(':memory:');
  const repo = new DataRepository(db);
  const safetyLocks = new AccountSafetyLockManager(repo);
  const taskEngine = new AgentTaskEngine(repo, safetyLocks);
  const accountsMgr = new TTDAccountManager(db);
  const applicantsMgr = new FamilyApplicantManager(repo);

  const ownerId = 'owner-sched-1';
  const primaryAcc = await accountsMgr.upsertAccount({
    ownerId,
    friendlyName: 'Primary TTD',
    accountRole: 'primary',
    gmailAddress: 'primary@gmail.com',
    mobileNumber: '9876500001',
    consentGiven: true,
  });
  const secondaryAcc = await accountsMgr.upsertAccount({
    ownerId,
    friendlyName: 'Secondary Family TTD',
    accountRole: 'secondary',
    gmailAddress: 'secondary@gmail.com',
    mobileNumber: '9876500002',
    consentGiven: true,
  });

  // Initially only primary has a valid applicant profile; secondary has none
  await applicantsMgr.upsertApplicant({
    ownerId,
    ttdAccountId: primaryAcc.id,
    accountRole: 'primary',
    fullName: 'Primary Owner',
    age: 35,
    gender: 'Male',
    idProofType: 'Aadhaar_Masked',
    idProofLast4: '1111',
    contactPhone: '9876500001',
    contactEmail: 'primary@gmail.com',
    isOwner: true,
    consentGiven: true,
  });

  const ann = buildRealFormatAnnouncement();

  // 1. Missing secondary family profile -> only primary task created
  const sync1 = await syncTasksWithAnnouncements({
    taskEngine,
    accounts: accountsMgr,
    applicants: applicantsMgr,
    announcements: [ann],
    nowMs: Date.parse('2026-12-20T10:00:00+05:30'),
  });
  assert.equal(sync1.errors.length, 0);
  let tasks = await taskEngine.listTasks(ownerId);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].accountRole, 'primary');

  // 2. Add secondary family profile -> next sync creates secondary task without duplicating primary
  await applicantsMgr.upsertApplicant({
    ownerId,
    ttdAccountId: secondaryAcc.id,
    accountRole: 'secondary',
    fullName: 'Family Member',
    age: 31,
    gender: 'Female',
    idProofType: 'Passport',
    idProofLast4: '2222',
    contactPhone: '9876500002',
    contactEmail: 'secondary@gmail.com',
    isOwner: false,
    consentGiven: true,
  });

  // Run concurrent duplicate syncs
  await Promise.all([
    syncTasksWithAnnouncements({
      taskEngine,
      accounts: accountsMgr,
      applicants: applicantsMgr,
      announcements: [ann, ann],
      nowMs: Date.parse('2026-12-20T10:05:00+05:30'),
    }),
    syncTasksWithAnnouncements({
      taskEngine,
      accounts: accountsMgr,
      applicants: applicantsMgr,
      announcements: [ann],
      nowMs: Date.parse('2026-12-20T10:05:00+05:30'),
    }),
  ]);

  tasks = await taskEngine.listTasks(ownerId);
  assert.equal(tasks.length, 2);
  assert.ok(tasks.some((t) => t.accountRole === 'primary'));
  assert.ok(tasks.some((t) => t.accountRole === 'secondary'));

  // 3. Safety lock blocks new cycle creation for locked account
  await safetyLocks.triggerLock({
    ownerId,
    ttdAccountId: secondaryAcc.id,
    accountRole: 'secondary',
    trigger: 'HTTP_429',
    httpStatus: 429,
    evidenceUrl: 'https://ttdevasthanams.ap.gov.in/',
    evidenceExcerpt: 'Rate limit detected',
  });

  const newCycleAnn = buildRealFormatAnnouncement({
    id: 'april-2027-edip',
    title: 'April 2027 e-DIP Quota',
    bookingMonth: 'April 2027',
    releaseDate: '2027-01-19',
    releaseTimestampIst: '2027-01-19T10:00:00+05:30',
    registrationDeadline: '2027-01-21T10:00:00+05:30',
  });

  await syncTasksWithAnnouncements({
    taskEngine,
    accounts: accountsMgr,
    applicants: applicantsMgr,
    announcements: [newCycleAnn],
    nowMs: Date.parse('2027-01-20T10:00:00+05:30'),
  });

  tasks = await taskEngine.listTasks(ownerId);
  const aprilTasks = tasks.filter((t) => t.bookingMonth === 'April 2027');
  assert.equal(aprilTasks.length, 1);
  assert.equal(aprilTasks[0].accountRole, 'primary');

  // 4. Failure recovery: failing taskEngine for one announcement is captured in errors without throwing
  const failingEngine = {
    processAnnouncement: async () => {
      throw new Error('Transient Firestore timeout');
    },
  } as unknown as AgentTaskEngine;
  const errRes = await syncTasksWithAnnouncements({
    taskEngine: failingEngine,
    accounts: accountsMgr,
    applicants: applicantsMgr,
    announcements: [newCycleAnn],
  });
  assert.equal(errRes.errors.length, 1);
  assert.ok(errRes.errors[0].includes('Transient Firestore timeout'));
});

test('API SCHEDULER & RELEASES ENDPOINTS: /api/internal/monitor/run and /api/releases/check invoke AgentTaskEngine and release locks on error', async () => {
  const originalSecret = config.schedulerSecret;
  config.schedulerSecret = 'test-scheduler-secret-e2e';

  const { app, monitor, ttdAccounts, applicants, taskEngine, lockManager } = createApp(':memory:');
  const ownerId = 'local-dev-owner';

  const primaryAcc = await ttdAccounts.upsertAccount({
    ownerId,
    friendlyName: 'Primary TTD',
    accountRole: 'primary',
    gmailAddress: 'primary@gmail.com',
    mobileNumber: '9876500001',
    consentGiven: true,
  });
  await applicants.upsertApplicant({
    ownerId,
    ttdAccountId: primaryAcc.id,
    accountRole: 'primary',
    fullName: 'Owner Devotee',
    age: 34,
    gender: 'Male',
    idProofType: 'Aadhaar_Masked',
    idProofLast4: '4321',
    contactPhone: '9876500001',
    contactEmail: 'primary@gmail.com',
    isOwner: true,
    consentGiven: true,
  });

  // Mock monitor.runCheck to return the real-format March 2027 announcement without hitting live TTD network
  let shouldFail = false;
  monitor.runCheck = async () => {
    if (shouldFail) {
      throw new Error('Simulated upstream network failure');
    }
    return {
      newAnnouncements: [buildRealFormatAnnouncement()],
      changedAnnouncements: [],
      checkedSources: 3,
      durationMs: 12,
    };
  };

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Trigger /api/internal/monitor/run
    const schedResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'test-scheduler-secret-e2e' },
    });
    assert.equal(schedResp.status, 200);
    const schedJson = (await schedResp.json()) as {
      newAnnouncements: unknown[];
      taskSync?: { processedTasks: number; errors: string[] };
    };
    assert.equal(schedJson.newAnnouncements.length, 1);
    assert.ok((schedJson.taskSync?.processedTasks ?? 0) >= 1);

    const createdTasks = (await taskEngine.listTasks(ownerId)).filter(
      (t) => t.bookingMonth === 'March 2027' && t.serviceId === 'edip-electronic-dip'
    );
    assert.equal(createdTasks.length, 1);
    assert.equal(createdTasks[0].sourceUrl, REAL_TIRUMALA_EDIP_URL);

    // 2. Trigger /api/releases/check (must be idempotent, no duplicate task)
    const checkResp = await fetch(`${baseUrl}/api/releases/check`, { method: 'POST' });
    assert.equal(checkResp.status, 200);
    const afterCheck = (await taskEngine.listTasks(ownerId)).filter(
      (t) => t.bookingMonth === 'March 2027' && t.serviceId === 'edip-electronic-dip'
    );
    assert.equal(afterCheck.length, 1);

    // 3. Simulate failure -> 500 returned, lock released so subsequent run succeeds
    shouldFail = true;
    const failResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'test-scheduler-secret-e2e' },
    });
    assert.equal(failResp.status, 500);

    // Verify lock was released by immediately running again after recovery
    shouldFail = false;
    const recoverResp = await fetch(`${baseUrl}/api/internal/monitor/run`, {
      method: 'POST',
      headers: { 'X-Scheduler-Secret': 'test-scheduler-secret-e2e' },
    });
    assert.equal(recoverResp.status, 200);
    assert.ok(lockManager);
  } finally {
    config.schedulerSecret = originalSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
