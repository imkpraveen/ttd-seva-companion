import crypto from 'node:crypto';
import type { DataRepository } from '../db/repository.js';
import type { ReleaseAnnouncement } from '../types/domain.js';
import { logger } from '../utils/logger.js';
import { nowIstIso } from '../utils/timezone.js';
import type { AccountSafetyLockManager } from './AccountSafetyLockManager.js';
import type { FamilyApplicantProfile } from './FamilyApplicantManager.js';
import { getServiceBookingRule } from './ServiceBookingRules.js';
import type { TTDAccount } from './TTDAccountManager.js';

export type AgentTaskState =
  | 'ANNOUNCED'
  | 'REGISTRATION_OPEN'
  | 'REGISTRATION_CLOSED'
  | 'APPLICATION_PREPARED'
  | 'AWAITING_HUMAN_ACTION'
  | 'APPLICATION_SUBMITTED'
  | 'LOTTERY_RESULT_PUBLISHED'
  | 'SELECTED'
  | 'NOT_SELECTED'
  | 'PAYMENT_PENDING'
  | 'CONFIRMED'
  | 'CANCELLED'
  | 'FAILED';

export interface AgentTaskTimelineEntry {
  from: AgentTaskState | null;
  to: AgentTaskState;
  reason: string;
  at: string;
}

export interface AgentTask {
  taskId: string;
  ownerId: string;
  serviceId: string;
  serviceName: string;
  cycleKey: string;
  bookingMonth: string;
  ttdAccountId: string;
  ttdAccountName: string;
  accountRole: 'primary' | 'secondary';
  applicantIds: string[];
  applicantNames: string[];
  selectionPreference: 'ALL_SEVAS_ALL_DATES' | 'PREFERRED_ONLY';
  state: AgentTaskState;
  browserMode: 'MANUAL_HANDOFF';
  officialPortalUrl: string;
  nextAction: string;
  pendingHumanActions: string[];
  approvalRequired: boolean;
  approvalGranted: boolean;
  acknowledgementRef: string | null;
  lotteryResult: 'PENDING' | 'SELECTED' | 'NOT_SELECTED' | 'NOT_APPLICABLE';
  paymentDeadline: string | null;
  bookingReference: string | null;
  confirmationEvidence: string | null;
  dedupKey: string;
  timeline: AgentTaskTimelineEntry[];
  createdAt: string;
  updatedAt: string;
}

function taskStorageKey(taskId: string): string {
  return `task_${taskId}`;
}

export class AgentTaskEngine {
  constructor(
    private readonly repo: DataRepository,
    private readonly safetyLocks?: AccountSafetyLockManager
  ) {}

  async listTasks(ownerId: string, filters?: { serviceId?: string; ttdAccountId?: string }): Promise<AgentTask[]> {
    const all = await this.repo.listBookingSessions<AgentTask>(ownerId, 100);
    return all
      .filter((item) => Boolean(item && 'taskId' in item && 'cycleKey' in item))
      .filter((t) => (!filters?.serviceId || t.serviceId === filters.serviceId))
      .filter((t) => (!filters?.ttdAccountId || t.ttdAccountId === filters.ttdAccountId));
  }

  async getTask(taskId: string, ownerId: string): Promise<AgentTask | null> {
    const task = await this.repo.getBookingSession<AgentTask>(taskStorageKey(taskId));
    if (!task || task.ownerId !== ownerId || !('taskId' in task)) return null;
    return task;
  }

  async createOrGetTask(input: {
    ownerId: string;
    serviceId: string;
    serviceName?: string;
    cycleKey: string;
    bookingMonth?: string;
    account: TTDAccount;
    applicants: FamilyApplicantProfile[];
    selectionPreference?: 'ALL_SEVAS_ALL_DATES' | 'PREFERRED_ONLY';
    initialState?: AgentTaskState;
    approvalGranted?: boolean;
  }): Promise<{ task: AgentTask; deduplicated: boolean }> {
    const dedupKey = `${input.ownerId}:${input.account.id}:${input.serviceId}:${input.cycleKey.toLowerCase()}`;
    const existingList = await this.listTasks(input.ownerId, {
      serviceId: input.serviceId,
      ttdAccountId: input.account.id,
    });
    const duplicate = existingList.find((t) => t.dedupKey === dedupKey && t.state !== 'CANCELLED');
    if (duplicate) {
      return { task: duplicate, deduplicated: true };
    }

    if (this.safetyLocks && (await this.safetyLocks.isLocked(input.ownerId, input.account.id))) {
      throw new Error(
        `TTD_ACCOUNT_SAFETY_LOCK active for ${input.account.friendlyName}. Manual review required before creating tasks.`
      );
    }

    const rule = getServiceBookingRule(input.serviceId);
    const now = nowIstIso();
    const isEdip = input.serviceId === 'edip-electronic-dip';
    const isPaidService = input.serviceId !== 'srivari-seva' && input.serviceId !== 'sarva-darshan' && input.serviceId !== 'divya-darshan';
    const initialState: AgentTaskState = input.initialState ?? 'APPLICATION_PREPARED';

    const pendingHumanActions = [
      `Open official TTD portal (${rule?.officialSourceUrl ?? 'https://ttdevasthanams.ap.gov.in/'}) in your browser`,
      `Sign in manually to ${input.account.friendlyName} (${input.account.gmailAddress}) and complete OTP/CAPTCHA`,
      ...(isPaidService && !input.approvalGranted ? ['Explicitly approve booking/payment preparation'] : []),
      isEdip
        ? 'Select ALL_SEVAS_ALL_DATES and submit e-DIP registration manually, then record acknowledgement reference'
        : 'Complete permitted booking steps on portal and record official confirmation reference',
    ];

    const task: AgentTask = {
      taskId: crypto.randomUUID(),
      ownerId: input.ownerId,
      serviceId: input.serviceId,
      serviceName: input.serviceName || rule?.serviceName || input.serviceId,
      cycleKey: input.cycleKey,
      bookingMonth: input.bookingMonth || input.cycleKey,
      ttdAccountId: input.account.id,
      ttdAccountName: input.account.friendlyName,
      accountRole: input.account.accountRole === 'secondary' ? 'secondary' : 'primary',
      applicantIds: input.applicants.map((a) => a.id),
      applicantNames: input.applicants.map((a) => a.fullName),
      selectionPreference: input.selectionPreference ?? (isEdip ? 'ALL_SEVAS_ALL_DATES' : 'PREFERRED_ONLY'),
      state: initialState,
      browserMode: 'MANUAL_HANDOFF',
      officialPortalUrl: rule?.officialSourceUrl ?? 'https://ttdevasthanams.ap.gov.in/',
      nextAction: pendingHumanActions[0],
      pendingHumanActions,
      approvalRequired: isPaidService,
      approvalGranted: Boolean(input.approvalGranted),
      acknowledgementRef: null,
      lotteryResult: isEdip ? 'PENDING' : 'NOT_APPLICABLE',
      paymentDeadline: null,
      bookingReference: null,
      confirmationEvidence: null,
      dedupKey,
      timeline: [
        {
          from: null,
          to: initialState,
          reason: `Created ${input.account.accountRole} task for ${input.cycleKey} (${input.applicants.length} applicant(s))`,
          at: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await this.save(task);
    logger.info('Created persistent agent task', {
      taskId: task.taskId,
      serviceId: task.serviceId,
      accountRole: task.accountRole,
      state: task.state,
    });
    return { task, deduplicated: false };
  }

  async advanceTask(
    taskId: string,
    ownerId: string,
    input: {
      toState: AgentTaskState;
      reason: string;
      approvalGranted?: boolean;
      acknowledgementRef?: string;
      lotteryResult?: AgentTask['lotteryResult'];
      paymentDeadline?: string;
      bookingReference?: string;
      confirmationEvidence?: string;
      nextAction?: string;
    }
  ): Promise<AgentTask> {
    const current = await this.getTask(taskId, ownerId);
    if (!current) {
      throw new Error(`Agent task not found: ${taskId}`);
    }
    if (this.safetyLocks && (await this.safetyLocks.isLocked(ownerId, current.ttdAccountId))) {
      throw new Error(`TTD_ACCOUNT_SAFETY_LOCK active for ${current.ttdAccountName}. Manual review required.`);
    }

    const nextApproval = input.approvalGranted ?? current.approvalGranted;
    if (
      current.approvalRequired &&
      !nextApproval &&
      (input.toState === 'APPLICATION_SUBMITTED' || input.toState === 'PAYMENT_PENDING' || input.toState === 'CONFIRMED')
    ) {
      throw new Error('Explicit owner approval is required before submission or payment.');
    }

    if (input.toState === 'CONFIRMED') {
      const ref = input.bookingReference ?? current.bookingReference;
      const evidence = input.confirmationEvidence ?? current.confirmationEvidence;
      if (!ref || !evidence) {
        throw new Error('Official bookingReference and confirmationEvidence are required before marking CONFIRMED.');
      }
    }

    const now = nowIstIso();
    const updated: AgentTask = {
      ...current,
      state: input.toState,
      approvalGranted: nextApproval,
      acknowledgementRef: input.acknowledgementRef ?? current.acknowledgementRef,
      lotteryResult:
        input.lotteryResult ??
        (input.toState === 'SELECTED'
          ? 'SELECTED'
          : input.toState === 'NOT_SELECTED'
            ? 'NOT_SELECTED'
            : current.lotteryResult),
      paymentDeadline: input.paymentDeadline ?? current.paymentDeadline,
      bookingReference: input.bookingReference ?? current.bookingReference,
      confirmationEvidence: input.confirmationEvidence ?? current.confirmationEvidence,
      nextAction: input.nextAction ?? this.defaultNextAction(input.toState, current.officialPortalUrl),
      timeline: [
        ...current.timeline,
        { from: current.state, to: input.toState, reason: input.reason, at: now },
      ],
      updatedAt: now,
    };

    await this.save(updated);
    return updated;
  }

  /**
   * Proactive announcement hook:
   * - Distinguishes ANNOUNCED vs REGISTRATION_OPEN based on official announcement text/dates.
   * - Enforces permanent e-DIP rule: ALWAYS create tasks for every eligible e-DIP cycle across accounts.
   */
  async processAnnouncement(
    ownerId: string,
    announcement: ReleaseAnnouncement,
    accounts: TTDAccount[],
    applicantsByAccount: Map<string, FamilyApplicantProfile[]>
  ): Promise<AgentTask[]> {
    const lower = `${announcement.title} ${announcement.rawText}`.toLowerCase();
    const isRegOpen = lower.includes('registration open') || lower.includes('quota open') || lower.includes('released now');
    const targetState: AgentTaskState = isRegOpen ? 'REGISTRATION_OPEN' : 'ANNOUNCED';
    const cycleKey = announcement.bookingMonth || announcement.releaseDate || announcement.id;
    const createdOrUpdated: AgentTask[] = [];

    for (const acc of accounts) {
      if (this.safetyLocks && (await this.safetyLocks.isLocked(ownerId, acc.id))) {
        logger.warn('Skipping proactive task creation for locked account', { accountId: acc.id });
        continue;
      }
      const applicants = applicantsByAccount.get(acc.id) ?? [];
      const { task, deduplicated } = await this.createOrGetTask({
        ownerId,
        serviceId: announcement.serviceId,
        serviceName: announcement.serviceName,
        cycleKey,
        bookingMonth: announcement.bookingMonth,
        account: acc,
        applicants,
        initialState: targetState,
      });

      if (deduplicated && isRegOpen && task.state === 'ANNOUNCED') {
        createdOrUpdated.push(
          await this.advanceTask(task.taskId, ownerId, {
            toState: 'REGISTRATION_OPEN',
            reason: 'Official announcement indicates registration is now open',
          })
        );
      } else {
        createdOrUpdated.push(task);
      }
    }
    return createdOrUpdated;
  }

  private defaultNextAction(state: AgentTaskState, portalUrl: string): string {
    switch (state) {
      case 'ANNOUNCED':
        return 'Monitor registration window opening; prepare applicant profiles.';
      case 'REGISTRATION_OPEN':
        return `Open ${portalUrl} manually, sign in with OTP/CAPTCHA, and prepare application.`;
      case 'REGISTRATION_CLOSED':
        return 'Registration window closed. Await next cycle or lottery result.';
      case 'APPLICATION_PREPARED':
      case 'AWAITING_HUMAN_ACTION':
        return `Complete login/OTP/CAPTCHA and submit on ${portalUrl}, then save acknowledgement reference.`;
      case 'APPLICATION_SUBMITTED':
        return 'Monitor e-DIP lottery result or booking confirmation.';
      case 'LOTTERY_RESULT_PUBLISHED':
        return 'Check official e-DIP result and record SELECTED or NOT_SELECTED.';
      case 'SELECTED':
      case 'PAYMENT_PENDING':
        return 'Complete payment personally on TTD portal before payment deadline, then verify confirmation.';
      case 'NOT_SELECTED':
        return 'Not selected in this cycle. Permanent e-DIP monitor remains active for next cycle.';
      case 'CONFIRMED':
        return 'Completed and verified in Booking History.';
      default:
        return 'Review task status.';
    }
  }

  private async save(task: AgentTask): Promise<void> {
    await this.repo.saveBookingSession(
      taskStorageKey(task.taskId),
      task.ownerId,
      task.bookingReference || task.taskId,
      task.state,
      task,
      task.updatedAt
    );
  }
}
