import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { AccountSafetyLockManager } from '../src/modules/AccountSafetyLockManager.js';
import { AgentService } from '../src/modules/AgentService.js';
import { AgentTaskEngine, type AgentTask } from '../src/modules/AgentTaskEngine.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { BookingWorkflowEngine } from '../src/modules/BookingWorkflowEngine.js';
import { CloudBrowserAgent } from '../src/modules/CloudBrowserAgent.js';
import { FamilyApplicantManager } from '../src/modules/FamilyApplicantManager.js';
import { MemoryManager } from '../src/modules/MemoryManager.js';
import { NotificationManager } from '../src/modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../src/modules/serviceCatalogue.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../src/modules/TTDAccountManager.js';
import { UserPreferenceManager } from '../src/modules/UserPreferenceManager.js';

test('MOCKED E2E: Complete e-DIP & Srivari Seva workflows, Family Applicants, Notifications, Safety Lock, and Restart Recovery', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-cmd-centre-'));
  const dbPath = path.join(tmpDir, 'cmd.db');

  try {
    const db = getDatabase(dbPath);
    const repo = new DataRepository(db);
    const sources = new SourceVerificationManager(db, repo);
    const monitor = new AnnouncementMonitor(db, sources, undefined, repo);
    const preferences = new UserPreferenceManager(db, undefined, repo);
    const notifications = new NotificationManager(db, repo);
    const history = new BookingHistoryManager(db, repo);
    const services = new ServiceCatalogueManager(db);
    const memory = new MemoryManager(repo);
    const accountsMgr = new TTDAccountManager(db);
    const safetyLocks = new AccountSafetyLockManager(repo);
    const workflowEngine = new BookingWorkflowEngine(repo);
    const browserAgent = new CloudBrowserAgent(repo, { safetyLocks });
    const applicants = new FamilyApplicantManager(repo);
    const taskEngine = new AgentTaskEngine(repo, safetyLocks);

    const agent = new AgentService(
      monitor,
      preferences,
      notifications,
      history,
      services,
      memory,
      repo,
      accountsMgr,
      workflowEngine,
      browserAgent,
      taskEngine,
      applicants
    );

    const ownerId = 'owner-cmd-1';
    const primaryAcc = await accountsMgr.upsertAccount({
      ownerId,
      friendlyName: 'Primary Owner TTD',
      accountRole: 'primary',
      gmailAddress: 'owner@gmail.com',
      mobileNumber: '9876500001',
      consentGiven: true,
    });
    const secondaryAcc = await accountsMgr.upsertAccount({
      ownerId,
      friendlyName: 'Secondary Family TTD',
      accountRole: 'secondary',
      gmailAddress: 'family@gmail.com',
      mobileNumber: '9876500002',
      consentGiven: true,
    });

    // 1. Family Applicant Separation & Prohibited Secret Blocking
    await assert.rejects(
      () =>
        applicants.upsertApplicant({
          ownerId,
          ttdAccountId: primaryAcc.id,
          accountRole: 'primary',
          fullName: 'Owner Devotee',
          age: 35,
          gender: 'Male',
          idProofType: 'Aadhaar_Masked',
          idProofLast4: '123456789012', // Full 12-digit Aadhaar must be rejected
          contactPhone: '9876500001',
          contactEmail: 'owner@gmail.com',
          consentGiven: true,
        }),
      /Aadhaar-like 12-digit number|Full 12-digit Aadhaar numbers are prohibited/
    );

    const ownerApplicant = await applicants.upsertApplicant({
      ownerId,
      ttdAccountId: primaryAcc.id,
      accountRole: 'primary',
      fullName: 'Praveen Owner',
      age: 34,
      gender: 'Male',
      idProofType: 'Aadhaar_Masked',
      idProofLast4: '4321',
      contactPhone: '9876500001',
      contactEmail: 'owner@gmail.com',
      isOwner: true,
      consentGiven: true,
    });

    const familyApplicant = await applicants.upsertApplicant({
      ownerId,
      ttdAccountId: secondaryAcc.id,
      accountRole: 'secondary',
      fullName: 'Lakshmi Family',
      age: 60,
      gender: 'Female',
      idProofType: 'Passport',
      idProofLast4: '9876',
      contactPhone: '9876500002',
      contactEmail: 'family@gmail.com',
      isOwner: false,
      consentGiven: true,
    });

    assert.equal((await applicants.listApplicants(ownerId, primaryAcc.id)).length, 1);
    assert.equal((await applicants.listApplicants(ownerId, secondaryAcc.id))[0].fullName, 'Lakshmi Family');
    assert.equal(ownerApplicant.idProofLast4, '4321');
    assert.equal(familyApplicant.isOwner, false);

    // 2. Natural-language e-DIP Workflow ("Apply for April e-DIP using both accounts.")
    const eDipResp = await agent.handleQuery('Apply for April e-DIP using both accounts.', ownerId);
    assert.equal(eDipResp.intent, 'edip_apply_task');
    assert.equal(eDipResp.createdTasks?.length, 2);

    const tasks = (eDipResp.createdTasks || []) as AgentTask[];
    const primaryTask = tasks.find((t) => t.accountRole === 'primary')!;
    const secondaryTask = tasks.find((t) => t.accountRole === 'secondary')!;

    assert.equal(primaryTask.selectionPreference, 'ALL_SEVAS_ALL_DATES');
    assert.equal(primaryTask.browserMode, 'MANUAL_HANDOFF');
    assert.deepEqual(primaryTask.applicantNames, ['Praveen Owner']);
    assert.deepEqual(secondaryTask.applicantNames, ['Lakshmi Family']);

    // Duplicate task detection on re-running the same instruction
    const dupResp = await agent.handleQuery('Apply for April e-DIP using both accounts.', ownerId);
    assert.equal((dupResp.createdTasks as AgentTask[]).length, 2);
    assert.equal((await taskEngine.listTasks(ownerId, { serviceId: 'edip-electronic-dip' })).length, 2);

    // Advance Primary e-DIP task through approval -> manual handoff -> acknowledgement -> lottery SELECTED -> payment -> CONFIRMED
    await assert.rejects(
      () =>
        taskEngine.advanceTask(primaryTask.taskId, ownerId, {
          toState: 'APPLICATION_SUBMITTED',
          reason: 'Should fail without approval',
        }),
      /Explicit owner approval is required/
    );

    await taskEngine.advanceTask(primaryTask.taskId, ownerId, {
      toState: 'AWAITING_HUMAN_ACTION',
      reason: 'Owner approved e-DIP preparation and opened manual TTD portal',
      approvalGranted: true,
    });
    await taskEngine.advanceTask(primaryTask.taskId, ownerId, {
      toState: 'APPLICATION_SUBMITTED',
      reason: 'Owner submitted e-DIP manually',
      acknowledgementRef: 'EDIP-APR-ACK-101',
    });
    await taskEngine.advanceTask(primaryTask.taskId, ownerId, {
      toState: 'LOTTERY_RESULT_PUBLISHED',
      reason: 'Mocked e-DIP result published',
    });
    await taskEngine.advanceTask(primaryTask.taskId, ownerId, {
      toState: 'SELECTED',
      reason: 'Selected in e-DIP lottery',
      paymentDeadline: '2027-03-22 12:00 IST',
    });
    const confirmedEdip = await taskEngine.advanceTask(primaryTask.taskId, ownerId, {
      toState: 'CONFIRMED',
      reason: 'Owner paid personally and verified ticket',
      bookingReference: 'TTD-EDIP-9001',
      confirmationEvidence: 'Mocked TTD Confirmation Receipt #TTD-EDIP-9001',
    });
    assert.equal(confirmedEdip.state, 'CONFIRMED');
    assert.equal(confirmedEdip.acknowledgementRef, 'EDIP-APR-ACK-101');

    // 3. Srivari Seva Workflow from Announcement Detection -> Approval -> Preparation -> Confirmed
    const srivariTasks = await taskEngine.processAnnouncement(
      ownerId,
      {
        id: 'ann-srivari-apr',
        serviceId: 'srivari-seva',
        serviceName: 'Srivari Seva',
        category: 'voluntary',
        bookingMonth: 'May 2027',
        releaseDate: '2027-03-25',
        releaseTime: '10:00',
        releaseTimestampIst: '2027-03-25T10:00:00+05:30',
        registrationDeadline: null,
        paymentDeadline: null,
        officialBookingUrl: 'https://ttdevasthanams.ap.gov.in/',
        sourceUrl: 'https://news.tirumala.org/',
        sourceName: 'TTD News',
        language: 'en',
        confirmationStatus: 'confirmed',
        title: 'Srivari Seva May 2027 Registration Open',
        rawText: 'Srivari Seva registration open now for May 2027.',
        lastCheckedAt: '2027-03-25T10:01:00+05:30',
        publishedAt: '2027-03-25T09:55:00+05:30',
        confidenceScore: 0.95,
        contentHash: 'hash-srivari-may',
        createdAt: '2027-03-25T10:01:00+05:30',
        updatedAt: '2027-03-25T10:01:00+05:30',
      },
      [primaryAcc],
      new Map([[primaryAcc.id, [ownerApplicant]]])
    );
    assert.equal(srivariTasks[0].state, 'REGISTRATION_OPEN');
    const srivariConfirmed = await taskEngine.advanceTask(srivariTasks[0].taskId, ownerId, {
      toState: 'CONFIRMED',
      reason: 'Srivari Seva application confirmed by owner',
      approvalGranted: true,
      bookingReference: 'SRIVARI-MAY-551',
      confirmationEvidence: 'Mocked Srivari Seva Slip',
    });
    assert.equal(srivariConfirmed.state, 'CONFIRMED');

    // 4. Notification Delivery Honesty (Unconfigured channels must NOT report delivered=true)
    const emailTest = await notifications.testChannelDelivery('email');
    const smsTest = await notifications.testChannelDelivery('sms');
    const tgTest = await notifications.testChannelDelivery('telegram');
    assert.equal(emailTest.delivered, false);
    assert.equal(smsTest.delivered, false);
    assert.equal(tgTest.delivered, false);

    let receivedInApp = 0;
    const unsub = notifications.subscribe(() => {
      receivedInApp += 1;
    });
    const inAppTest = await notifications.testChannelDelivery('in_app');
    unsub();
    assert.equal(inAppTest.delivered, true);
    assert.equal(receivedInApp, 1);

    // 5. Safety Lock Blocks Task Advancement
    await safetyLocks.triggerLock({
      ownerId,
      ttdAccountId: secondaryAcc.id,
      accountRole: 'SECONDARY_ACCOUNT',
      trigger: 'HTTP_403',
      httpStatus: 403,
      evidenceUrl: 'https://ttdevasthanams.ap.gov.in/',
      evidenceExcerpt: 'Access Denied',
    });
    await assert.rejects(
      () =>
        taskEngine.advanceTask(secondaryTask.taskId, ownerId, {
          toState: 'AWAITING_HUMAN_ACTION',
          reason: 'Should block while locked',
          approvalGranted: true,
        }),
      /TTD_ACCOUNT_SAFETY_LOCK active/
    );

    // 6. Cloud Run Restart Recovery
    const restartedTasks = new AgentTaskEngine(repo, safetyLocks);
    const restartedApplicants = new FamilyApplicantManager(repo);
    const recoveredTask = await restartedTasks.getTask(primaryTask.taskId, ownerId);
    const recoveredApplicants = await restartedApplicants.listApplicants(ownerId);
    assert.equal(recoveredTask?.state, 'CONFIRMED');
    assert.equal(recoveredTask?.acknowledgementRef, 'EDIP-APR-ACK-101');
    assert.equal(recoveredApplicants.length, 2);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
