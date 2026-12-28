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
  sourceUrl: string | null;
  detectionEvidence: string | null;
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

const PROTECTED_PROGRESS_STATES = new Set<AgentTaskState>([
  'APPLICATION_SUBMITTED',
  'LOTTERY_RESULT_PUBLISHED',
  'SELECTED',
  'NOT_SELECTED',
  'PAYMENT_PENDING',
  'CONFIRMED',
]);

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

function taskStorageKey(taskId: string): string {
  return `task_${taskId}`;
}

export function isValidApplicantProfile(ap: FamilyApplicantProfile): boolean {
  return Boolean(
    ap &&
      ap.consentGiven &&
      ap.fullName?.trim().length >= 2 &&
      Number.isFinite(ap.age) &&
      ap.age >= 1 &&
      ap.idProofLast4?.trim().length >= 4 &&
      ap.contactEmail?.includes('@')
  );
}

function parseMonthDayTimeIst(
  monthName: string,
  dayStr: string,
  timeHourStr: string | undefined,
  ampm: string | undefined,
  fallbackYear: number
): number | null {
  const month = MONTHS[monthName.toLowerCase()];
  const day = Number(dayStr);
  if (!month || !day || day < 1 || day > 31) return null;
  let hour = timeHourStr ? Number(timeHourStr) : 10;
  if (ampm) {
    const upper = ampm.toUpperCase();
    if ((upper === 'PM' || upper === 'NOON') && hour < 12) hour += 12;
    if (upper === 'AM' && hour === 12) hour = 0;
  }
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hour).padStart(2, '0');
  return Date.parse(`${fallbackYear}-${mm}-${dd}T${hh}:00:00+05:30`);
}

export function detectRegistrationWindowState(
  announcement: ReleaseAnnouncement,
  nowMs: number = Date.now()
): { state: 'ANNOUNCED' | 'REGISTRATION_OPEN' | 'REGISTRATION_CLOSED'; evidence: string } {
  const combined = `${announcement.title} ${announcement.rawText}`;
  const lower = combined.toLowerCase();

  // 1. Explicit official closure notices
  if (
    /\b((?:registration|registrations|e-?dip|electronic\s+dip|window|booking)\s+(?:is\s+|are\s+|has\s+|have\s+)?closed|quota\s+exhausted)\b/i.test(
      lower
    )
  ) {
    return {
      state: 'REGISTRATION_CLOSED',
      evidence: `Explicit closure notice detected in ${announcement.sourceUrl}`,
    };
  }

  // Determine reference year from releaseTimestampIst or current IST year (NEVER confuse publishedAt with registration date)
  const istYear = Number(new Date(nowMs + 5.5 * 3600 * 1000).toISOString().slice(0, 4));
  const refYear = announcement.releaseTimestampIst
    ? Number(announcement.releaseTimestampIst.slice(0, 4)) || istYear
    : istYear;

  // 2. Parse explicit registration deadline (registrationDeadline field or "register ... until/till <time> on <Month Day>")
  let deadlineMs: number | null = announcement.registrationDeadline
    ? Date.parse(
        announcement.registrationDeadline.includes('T')
          ? announcement.registrationDeadline
          : `${announcement.registrationDeadline}T23:59:59+05:30`
      )
    : null;

  if (deadlineMs === null || Number.isNaN(deadlineMs)) {
    const untilMatch = combined.match(
      /(?:register|registration)[^.]{0,90}?(?:until|till)\s+(\d{1,2})\s*(AM|PM|noon)?\s+on\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})/i
    );
    if (untilMatch) {
      deadlineMs = parseMonthDayTimeIst(untilMatch[3], untilMatch[4], untilMatch[1], untilMatch[2], refYear);
    }
  }

  // 3. Parse registration opening timestamp (releaseTimestampIst or "released (?:online )?on <Month Day> at <time>")
  let openMs: number | null = announcement.releaseTimestampIst
    ? Date.parse(announcement.releaseTimestampIst)
    : null;

  if (openMs === null || Number.isNaN(openMs)) {
    const openMatch = combined.match(
      /(?:released|open)(?:\s+online)?\s+(?:at\s+(\d{1,2})\s*(AM|PM)?\s+on\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})|on\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})\s+at\s+(\d{1,2})\s*(AM|PM)?)/i
    );
    if (openMatch) {
      if (openMatch[3]) {
        openMs = parseMonthDayTimeIst(openMatch[3], openMatch[4], openMatch[1], openMatch[2], refYear);
      } else if (openMatch[5]) {
        openMs = parseMonthDayTimeIst(openMatch[5], openMatch[6], openMatch[7], openMatch[8], refYear);
      }
    }
  }

  // 4. Evaluate IST time against actual registration window (never treat unknown dates as closed!)
  if (deadlineMs !== null && !Number.isNaN(deadlineMs) && nowMs > deadlineMs) {
    return {
      state: 'REGISTRATION_CLOSED',
      evidence: `Registration deadline (${new Date(deadlineMs).toISOString()}) has passed in IST.`,
    };
  }

  if (openMs !== null && !Number.isNaN(openMs) && nowMs >= openMs) {
    return {
      state: 'REGISTRATION_OPEN',
      evidence: `Registration window open since ${new Date(openMs).toISOString()} (${announcement.sourceUrl}).`,
    };
  }

  if (/\b(registration\s+open|quota\s+open|released\s+now|apply\s+now)\b/i.test(lower)) {
    return {
      state: 'REGISTRATION_OPEN',
      evidence: `Official text indicates registration is open (${announcement.sourceUrl}).`,
    };
  }

  return {
    state: 'ANNOUNCED',
    evidence: openMs
      ? `Scheduled opening at ${new Date(openMs).toISOString()} (${announcement.sourceUrl}).`
      : `Announcement detected; registration dates pending verification (${announcement.sourceUrl}).`,
  };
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
    sourceUrl?: string | null;
    detectionEvidence?: string | null;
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
      sourceUrl: input.sourceUrl ?? null,
      detectionEvidence: input.detectionEvidence ?? null,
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
      sourceUrl?: string | null;
      detectionEvidence?: string | null;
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
      sourceUrl: input.sourceUrl ?? current.sourceUrl,
      detectionEvidence: input.detectionEvidence ?? current.detectionEvidence,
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
   * - Distinguishes ANNOUNCED vs REGISTRATION_OPEN vs REGISTRATION_CLOSED using IST dates & official text.
   * - Skips accounts with missing/incomplete applicant profiles.
   * - Preserves existing submitted/lottery/confirmed states (never moves backwards).
   */
  async processAnnouncement(
    ownerId: string,
    announcement: ReleaseAnnouncement,
    accounts: TTDAccount[],
    applicantsByAccount: Map<string, FamilyApplicantProfile[]>,
    nowMs: number = Date.now()
  ): Promise<AgentTask[]> {
    const { state: targetState, evidence } = detectRegistrationWindowState(announcement, nowMs);
    const cycleKey = announcement.bookingMonth || announcement.releaseDate || announcement.id;
    const processed: AgentTask[] = [];

    for (const acc of accounts) {
      if (this.safetyLocks && (await this.safetyLocks.isLocked(ownerId, acc.id))) {
        logger.warn('Skipping proactive task creation for locked account', { accountId: acc.id });
        continue;
      }

      const validApplicants = (applicantsByAccount.get(acc.id) ?? []).filter(isValidApplicantProfile);
      if (validApplicants.length === 0) {
        logger.warn('Skipping task creation: missing or incomplete applicant profile for account', {
          ownerId,
          accountId: acc.id,
          accountRole: acc.accountRole,
          serviceId: announcement.serviceId,
        });
        continue;
      }

      const { task, deduplicated } = await this.createOrGetTask({
        ownerId,
        serviceId: announcement.serviceId,
        serviceName: announcement.serviceName,
        cycleKey,
        bookingMonth: announcement.bookingMonth,
        account: acc,
        applicants: validApplicants,
        initialState: targetState,
        sourceUrl: announcement.sourceUrl,
        detectionEvidence: evidence,
      });

      if (!deduplicated) {
        processed.push(task);
        continue;
      }

      // Never move submitted, lottery, payment, or confirmed tasks backwards
      if (PROTECTED_PROGRESS_STATES.has(task.state)) {
        processed.push(task);
        continue;
      }

      if (targetState === 'REGISTRATION_OPEN' && task.state === 'ANNOUNCED') {
        processed.push(
          await this.advanceTask(task.taskId, ownerId, {
            toState: 'REGISTRATION_OPEN',
            reason: evidence,
            sourceUrl: announcement.sourceUrl,
            detectionEvidence: evidence,
          })
        );
      } else if (
        targetState === 'REGISTRATION_CLOSED' &&
        task.state !== 'REGISTRATION_CLOSED' &&
        task.state !== 'CANCELLED'
      ) {
        processed.push(
          await this.advanceTask(task.taskId, ownerId, {
            toState: 'REGISTRATION_CLOSED',
            reason: evidence,
            sourceUrl: announcement.sourceUrl,
            detectionEvidence: evidence,
          })
        );
      } else {
        processed.push(task);
      }
    }
    return processed;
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

let activeSyncChain: Promise<unknown> = Promise.resolve();

export async function syncTasksWithAnnouncements(deps: {
  taskEngine?: AgentTaskEngine;
  accounts?: { listAllAccounts: () => Promise<TTDAccount[]> };
  applicants?: { listApplicants: (ownerId: string) => Promise<FamilyApplicantProfile[]> };
  announcements: ReleaseAnnouncement[];
  nowMs?: number;
}): Promise<{ processedTasks: number; errors: string[] }> {
  const run = activeSyncChain.then(() => executeSyncTasksWithAnnouncements(deps));
  activeSyncChain = run.catch(() => undefined);
  return run;
}

async function executeSyncTasksWithAnnouncements(deps: {
  taskEngine?: AgentTaskEngine;
  accounts?: { listAllAccounts: () => Promise<TTDAccount[]> };
  applicants?: { listApplicants: (ownerId: string) => Promise<FamilyApplicantProfile[]> };
  announcements: ReleaseAnnouncement[];
  nowMs?: number;
}): Promise<{ processedTasks: number; errors: string[] }> {
  if (!deps.taskEngine || !deps.accounts || !deps.applicants || deps.announcements.length === 0) {
    return { processedTasks: 0, errors: [] };
  }

  const errors: string[] = [];
  let processedTasks = 0;

  try {
    const allAccounts = await deps.accounts.listAllAccounts();
    if (allAccounts.length === 0) {
      return { processedTasks: 0, errors: [] };
    }

    const accountsByOwner = new Map<string, TTDAccount[]>();
    for (const acc of allAccounts) {
      const list = accountsByOwner.get(acc.ownerId) ?? [];
      list.push(acc);
      accountsByOwner.set(acc.ownerId, list);
    }

    for (const [ownerId, ownerAccounts] of accountsByOwner.entries()) {
      const ownerApplicants = await deps.applicants.listApplicants(ownerId);
      const byAcc = new Map<string, FamilyApplicantProfile[]>();
      for (const ap of ownerApplicants) {
        const list = byAcc.get(ap.ttdAccountId) ?? [];
        list.push(ap);
        byAcc.set(ap.ttdAccountId, list);
      }

      for (const ann of deps.announcements) {
        try {
          const tasks = await deps.taskEngine.processAnnouncement(
            ownerId,
            ann,
            ownerAccounts,
            byAcc,
            deps.nowMs
          );
          processedTasks += tasks.length;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`Announcement ${ann.id}: ${msg}`);
          logger.error('Failed to process announcement into agent tasks', {
            ownerId,
            announcementId: ann.id,
            error: msg,
          });
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    errors.push(msg);
    logger.error('syncTasksWithAnnouncements failed', { error: msg });
  }

  return { processedTasks, errors };
}
