import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDatabase } from '../src/db/database.js';
import { DataRepository } from '../src/db/repository.js';
import { AgentService } from '../src/modules/AgentService.js';
import { AnnouncementMonitor } from '../src/modules/AnnouncementMonitor.js';
import { BookingHistoryManager } from '../src/modules/BookingHistoryManager.js';
import { BookingWorkflowEngine } from '../src/modules/BookingWorkflowEngine.js';
import { CloudBrowserAgent } from '../src/modules/CloudBrowserAgent.js';
import { MemoryManager } from '../src/modules/MemoryManager.js';
import { NotificationManager } from '../src/modules/NotificationManager.js';
import { ServiceCatalogueManager } from '../src/modules/serviceCatalogue.js';
import { getServiceBookingRule } from '../src/modules/ServiceBookingRules.js';
import { SourceVerificationManager } from '../src/modules/SourceVerificationManager.js';
import { TTDAccountManager } from '../src/modules/TTDAccountManager.js';
import { UserPreferenceManager } from '../src/modules/UserPreferenceManager.js';

function startMockTtdPortal(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = req.url || '/';
      if (url === '/auth-otp') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>TTD Login - OTP Required</title></head><body><h1>Sign in</h1><p>Enter OTP sent to registered mobile.</p></body></html>');
        return;
      }
      if (url === '/captcha-gate') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>TTD Security Check</title></head><body><p>Please complete CAPTCHA to verify you are human.</p></body></html>');
        return;
      }
      if (url === '/availability') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>Suprabhata Seva Availability</title></head><body><p>Available dates: 2027-04-15, 2027-04-18. Fee: ₹120</p></body></html>');
        return;
      }
      if (url === '/blocked-403') {
        res.writeHead(403, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>Access Restricted</title></head><body>Rate limit or WAF block</body></html>');
        return;
      }
      if (url === '/payment') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>TTD Payment Gateway</title></head><body><p>Complete UPI or Netbanking payment. Amount ₹120</p></body></html>');
        return;
      }
      if (url === '/confirmed') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>TTD Booking Confirmed</title></head><body><p>Booking Reference: TTD-APRIL27-9981</p></body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><head><title>TTD Official Portal</title></head><body>Welcome to TTD Devotee Portal</body></html>');
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind mock portal');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('E2E Agentic TTD Booking: all 16 scenarios with mocked TTD portal', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-e2e-'));
  const dbPath = path.join(tmpDir, 'e2e.db');
  const { server: mockServer, baseUrl } = await startMockTtdPortal();

  try {
    const db = getDatabase(dbPath);
    const repo = new DataRepository(db);
    const services = new ServiceCatalogueManager(db);
    const sources = new SourceVerificationManager(db, repo);
    const preferences = new UserPreferenceManager(db, undefined, repo);
    const notifications = new NotificationManager(db, repo);
    const history = new BookingHistoryManager(db, repo);
    const memory = new MemoryManager(repo);
    const accountsMgr = new TTDAccountManager(db);
    const monitor = new AnnouncementMonitor(db, sources, undefined, repo);
    const workflowEngine = new BookingWorkflowEngine(repo);
    const browserAgent = new CloudBrowserAgent(repo, { allowHttpInspector: true });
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
      browserAgent
    );

    const ownerId = 'owner-e2e-1';
    const primaryAcct = await accountsMgr.upsertAccount({
      ownerId,
      friendlyName: 'Primary TTD',
      accountRole: 'primary',
      gmailAddress: 'primary@gmail.com',
      mobileNumber: '9876541111',
      ttdAccountLabel: 'TTD-P1',
      consentGiven: true,
      preferredSevas: ['suprabhatam'],
      preferredDarshanTypes: ['sed-300'],
      pilgrimCount: 2,
    });
    const secondaryAcct = await accountsMgr.upsertAccount({
      ownerId,
      friendlyName: 'Secondary TTD',
      accountRole: 'secondary',
      gmailAddress: 'secondary@gmail.com',
      mobileNumber: '9876542222',
      ttdAccountLabel: 'TTD-S2',
      consentGiven: true,
      preferredSevas: ['kalyanotsavam'],
      preferredDarshanTypes: ['sed-300'],
      pilgrimCount: 1,
    });

    // 3. Different seva workflows & rules
    const edipRule = getServiceBookingRule('edip-electronic-dip');
    const sedRule = getServiceBookingRule('sed-300');
    const srivariRule = getServiceBookingRule('srivari-seva');
    assert.equal(edipRule?.workflowType, 'e_dip_lottery');
    assert.equal(sedRule?.workflowType, 'online_fcfs');
    assert.equal(srivariRule?.workflowType, 'voluntary_application');
    assert.match(srivariRule?.paymentRequirements ?? '', /Free/i);

    // 4. Release detection
    const releases = (await agent.executeToolCall('getReleaseStatus', { serviceId: 'suprabhatam' }, ownerId)) as unknown[];
    assert.ok(Array.isArray(releases));

    // 1. Primary account booking preparation
    const primaryWf = (await agent.executeToolCall(
      'prepareSevaBooking',
      {
        serviceId: 'suprabhatam',
        bookingMonth: 'April 2027',
        preferredDate: '2027-04-15',
        pilgrimCount: 2,
        ttdAccountId: primaryAcct.id,
      },
      ownerId
    )) as { workflowId: string; state: string; ttdAccountId: string };
    assert.equal(primaryWf.state, 'READY');
    assert.equal(primaryWf.ttdAccountId, primaryAcct.id);

    // 2. Secondary account booking preparation
    const secondaryWf = (await agent.executeToolCall(
      'prepareSevaBooking',
      {
        serviceId: 'kalyanotsavam',
        bookingMonth: 'April 2027',
        preferredDate: '2027-04-20',
        pilgrimCount: 1,
        ttdAccountId: secondaryAcct.id,
      },
      ownerId
    )) as { workflowId: string; state: string; ttdAccountId: string };
    assert.equal(secondaryWf.state, 'READY');
    assert.equal(secondaryWf.ttdAccountId, secondaryAcct.id);

    // 5. Browser session creation & 6. Authentication pause (OTP detected)
    const session1 = (await agent.executeToolCall(
      'createCloudBrowserSession',
      { workflowId: primaryWf.workflowId, targetUrl: `${baseUrl}/auth-otp` },
      ownerId
    )) as { id: string; status: string; pauseReason: string; accountRole: string };
    assert.equal(session1.accountRole, 'PRIMARY_ACCOUNT');
    assert.equal(session1.status, 'PAUSED_FOR_HUMAN');
    assert.equal(session1.pauseReason, 'OTP_REQUIRED');

    const pausedWf = await workflowEngine.getWorkflow(primaryWf.workflowId);
    assert.equal(pausedWf?.state, 'AUTHENTICATION_REQUIRED');

    // 7. Authentication resume
    const resumed = (await agent.executeToolCall(
      'resumeBookingWorkflow',
      { workflowId: primaryWf.workflowId, sessionId: session1.id, verificationUrl: `${baseUrl}/availability` },
      ownerId
    )) as { workflow: { state: string }; session: { status: string } };
    assert.equal(resumed.workflow.state, 'AUTHENTICATED');
    assert.equal(resumed.session.status, 'ACTIVE');

    // 8. Availability checking
    const avail = (await agent.executeToolCall(
      'checkOfficialAvailability',
      { workflowId: primaryWf.workflowId, sessionId: session1.id, availabilityUrl: `${baseUrl}/availability` },
      ownerId
    )) as { workflow: { state: string }; availableDates: string[] };
    assert.equal(avail.workflow.state, 'AVAILABILITY_CHECKED');
    assert.deepEqual(avail.availableDates, ['2027-04-15', '2027-04-18']);

    // 9. Booking review
    const reviewWf = (await agent.executeToolCall(
      'requestBookingApproval',
      { workflowId: primaryWf.workflowId, displayedAmountInr: 120 },
      ownerId
    )) as { state: string; officialAmountInr: number };
    assert.equal(reviewWf.state, 'AWAITING_USER_APPROVAL');
    assert.equal(reviewWf.officialAmountInr, 120);

    // 10. User approval gate (must reject userApproved: false)
    await assert.rejects(
      () =>
        agent.executeToolCall(
          'submitPermittedBooking',
          { workflowId: primaryWf.workflowId, idempotencyKey: 'idem-submit-1', userApproved: false },
          ownerId
        ),
      /Explicit user approval is required/
    );

    const submitted = (await agent.executeToolCall(
      'submitPermittedBooking',
      { workflowId: primaryWf.workflowId, idempotencyKey: 'idem-submit-1', userApproved: true },
      ownerId
    )) as { workflow: { state: string }; deduplicated: boolean };
    assert.equal(submitted.workflow.state, 'BOOKING_SUBMITTED');
    assert.equal(submitted.deduplicated, false);

    // 15. Duplicate action prevention via idempotencyKey
    const duplicateSubmit = (await agent.executeToolCall(
      'submitPermittedBooking',
      { workflowId: primaryWf.workflowId, idempotencyKey: 'idem-submit-1', userApproved: true },
      ownerId
    )) as { deduplicated: boolean };
    assert.equal(duplicateSubmit.deduplicated, true);

    // 11. Payment handoff
    const payment = (await agent.executeToolCall(
      'requestPaymentHandoff',
      { workflowId: primaryWf.workflowId, sessionId: session1.id, paymentUrl: `${baseUrl}/payment` },
      ownerId
    )) as { workflow: { state: string }; session: { status: string } };
    assert.equal(payment.workflow.state, 'PAYMENT_PENDING');
    assert.equal(payment.session.status, 'PAYMENT_HANDOFF');

    // 12. Confirmation verification (reject missing evidence; accept official ref + evidence)
    await assert.rejects(
      () => agent.executeToolCall('verifyBookingConfirmation', { workflowId: primaryWf.workflowId }, ownerId),
      /bookingReference and confirmationEvidence are required/
    );

    const verified = (await agent.executeToolCall(
      'verifyBookingConfirmation',
      {
        workflowId: primaryWf.workflowId,
        bookingReference: 'TTD-APRIL27-9981',
        confirmationEvidence: `${baseUrl}/confirmed`,
      },
      ownerId
    )) as { confirmed: boolean; workflow: { state: string } };
    assert.equal(verified.confirmed, true);
    assert.equal(verified.workflow.state, 'CONFIRMED');

    await agent.executeToolCall(
      'saveBookingRecord',
      { workflowId: primaryWf.workflowId, bookingReference: 'TTD-APRIL27-9981' },
      ownerId
    );

    // 13. Browser failure recovery (HTTP 403 switches gracefully to MANUAL_HANDOFF)
    const session2 = (await agent.executeToolCall(
      'createCloudBrowserSession',
      { workflowId: secondaryWf.workflowId, targetUrl: `${baseUrl}/blocked-403` },
      ownerId
    )) as { id: string; status: string; accountRole: string };
    assert.equal(session2.accountRole, 'SECONDARY_ACCOUNT');
    assert.equal(session2.status, 'MANUAL_HANDOFF');

    // 14. Cloud Run restart simulation (fresh engine instances against same SQLite/Firestore repo)
    const restartedWorkflowEngine = new BookingWorkflowEngine(repo);
    const restartedBrowserAgent = new CloudBrowserAgent(repo);
    const recoveredWf = await restartedWorkflowEngine.getWorkflow(primaryWf.workflowId);
    const recoveredSession = await restartedBrowserAgent.getSession(session1.id);
    assert.equal(recoveredWf?.state, 'CONFIRMED');
    assert.equal(recoveredWf?.bookingReference, 'TTD-APRIL27-9981');
    assert.equal(recoveredSession?.id, session1.id);

    // 16. Account isolation (Primary booking history never appears in Secondary account history)
    const primaryBookings = (await agent.executeToolCall(
      'getBookingHistory',
      { ttdAccountId: primaryAcct.id },
      ownerId
    )) as Array<{ bookingReference: string }>;
    const secondaryBookings = (await agent.executeToolCall(
      'getBookingHistory',
      { ttdAccountId: secondaryAcct.id },
      ownerId
    )) as Array<{ bookingReference: string }>;
    assert.equal(primaryBookings.length, 1);
    assert.equal(primaryBookings[0].bookingReference, 'TTD-APRIL27-9981');
    assert.equal(secondaryBookings.length, 0);
  } finally {
    mockServer.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P0 Regression: AgentService.getBookingHistory and listWorkflows recover Firestore state after simulated restart', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ttd-p0-reg-'));
  const freshDbPath = path.join(tmpDir, 'fresh-after-restart.db');
  try {
    const db = getDatabase(freshDbPath); // Fresh empty SQLite simulating Cloud Run instance restart
    const repo = new DataRepository(db);

    const firestoreRecords = [
      {
        id: 'rec-fs-1',
        ttdAccountId: 'acct-primary',
        ttdAccountName: 'Primary TTD',
        serviceId: 'suprabhatam',
        serviceName: 'Suprabhatam',
        bookingReference: 'TTD-FS-7712',
        darshanOrSevaDate: '2027-04-15',
        pilgrimCount: 2,
        status: 'confirmed',
        paymentStatus: 'paid',
        officialUrl: 'https://ttdevasthanams.ap.gov.in/',
        updatedAt: '2027-03-01T10:00:00+05:30',
      },
    ];
    const firestoreWorkflows = [
      {
        workflowId: 'wf-fs-1',
        ownerId: 'owner-fs-1',
        ttdAccountId: 'acct-primary',
        serviceId: 'suprabhatam',
        serviceName: 'Suprabhatam',
        state: 'CONFIRMED',
        bookingReference: 'TTD-FS-7712',
        updatedAt: '2027-03-01T10:00:00+05:30',
      },
    ];

    // Stub Firestore-first methods on DataRepository to verify production paths do not fall back to empty SQLite
    repo.listBookingRecordsFirestore = async (_statusFilter?: string, ttdAccountId?: string) =>
      ttdAccountId ? firestoreRecords.filter((r) => r.ttdAccountId === ttdAccountId) : firestoreRecords;
    repo.listBookingSessions = async <T>(ownerId: string): Promise<T[]> =>
      firestoreWorkflows.filter((w) => w.ownerId === ownerId) as unknown as T[];

    const sources = new SourceVerificationManager(db, repo);
    const monitor = new AnnouncementMonitor(db, sources, undefined, repo);
    const preferences = new UserPreferenceManager(db, undefined, repo);
    const notifications = new NotificationManager(db, repo);
    const history = new BookingHistoryManager(db, repo);
    const services = new ServiceCatalogueManager(db);
    const memory = new MemoryManager(repo);
    const accountsMgr = new TTDAccountManager(db);
    const workflowEngine = new BookingWorkflowEngine(repo);
    const browserAgent = new CloudBrowserAgent(repo);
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
      browserAgent
    );

    // P0-2: AgentService.getBookingHistory must return Firestore records even with empty SQLite, and isolate accounts
    const primaryHistory = (await agent.executeToolCall(
      'getBookingHistory',
      { ttdAccountId: 'acct-primary' },
      'owner-fs-1'
    )) as Array<{ bookingReference: string }>;
    const secondaryHistory = (await agent.executeToolCall(
      'getBookingHistory',
      { ttdAccountId: 'acct-secondary' },
      'owner-fs-1'
    )) as Array<{ bookingReference: string }>;

    assert.equal(primaryHistory.length, 1);
    assert.equal(primaryHistory[0].bookingReference, 'TTD-FS-7712');
    assert.equal(secondaryHistory.length, 0);

    // P0-1: BookingWorkflowEngine.listWorkflows recovers workflows from Firestore after restart
    const workflows = await workflowEngine.listWorkflows('owner-fs-1');
    assert.equal(workflows.length, 1);
    assert.equal(workflows[0].workflowId, 'wf-fs-1');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

