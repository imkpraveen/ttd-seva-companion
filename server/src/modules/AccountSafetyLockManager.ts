import type { DataRepository } from '../db/repository.js';
import { logger } from '../utils/logger.js';
import { nowIstIso } from '../utils/timezone.js';
import type { AccountRole } from './CloudBrowserAgent.js';

export type SafetyLockTrigger =
  | 'HTTP_403'
  | 'HTTP_429'
  | 'SUSPICIOUS_ACTIVITY'
  | 'ACCOUNT_RESTRICTION'
  | 'CAPTCHA_ESCALATION'
  | 'ACCESS_DENIED';

export interface AccountSafetyLock {
  lockType: 'TTD_ACCOUNT_SAFETY_LOCK';
  ownerId: string;
  ttdAccountId: string;
  accountRole: AccountRole;
  locked: boolean;
  trigger: SafetyLockTrigger;
  httpStatus: number | null;
  evidenceUrl: string;
  evidenceExcerpt: string;
  workflowId: string | null;
  triggeredAt: string;
  clearedAt: string | null;
  clearedByReviewNotes: string | null;
}

function lockStorageKey(ownerId: string, ttdAccountId: string): string {
  return `safety_lock_${ownerId}_${ttdAccountId}`;
}

export function detectSafetyThreat(input: {
  statusCode: number | null;
  plainText: string;
  captchaCount?: number;
}): { trigger: SafetyLockTrigger; reason: string } | null {
  if (input.statusCode === 403) {
    return { trigger: 'HTTP_403', reason: 'Portal returned HTTP 403 Forbidden.' };
  }
  if (input.statusCode === 429) {
    return { trigger: 'HTTP_429', reason: 'Portal returned HTTP 429 Too Many Requests.' };
  }

  const lower = input.plainText.toLowerCase();
  if (
    lower.includes('suspicious activity') ||
    lower.includes('unusual activity') ||
    lower.includes('automated traffic') ||
    lower.includes('bot detected')
  ) {
    return { trigger: 'SUSPICIOUS_ACTIVITY', reason: 'Portal displayed a suspicious/automated activity warning.' };
  }
  if (
    lower.includes('account locked') ||
    lower.includes('account suspended') ||
    lower.includes('account restricted') ||
    lower.includes('temporarily blocked') ||
    lower.includes('user blocked')
  ) {
    return { trigger: 'ACCOUNT_RESTRICTION', reason: 'Portal displayed an account restriction or lock notice.' };
  }
  if (
    lower.includes('access denied') ||
    lower.includes('permission denied') ||
    lower.includes('request blocked') ||
    lower.includes('you have been blocked')
  ) {
    return { trigger: 'ACCESS_DENIED', reason: 'Portal returned an explicit access-denied response.' };
  }
  if ((input.captchaCount ?? 0) >= 2) {
    return { trigger: 'CAPTCHA_ESCALATION', reason: 'Unexpected repeated CAPTCHA escalation detected.' };
  }
  return null;
}

export class AccountSafetyLockManager {
  constructor(
    private readonly repo: DataRepository,
    private readonly onLockTriggered?: (lock: AccountSafetyLock) => Promise<void> | void
  ) {}

  async getLock(ownerId: string, ttdAccountId: string): Promise<AccountSafetyLock | null> {
    const record = await this.repo.getBookingSession<AccountSafetyLock>(lockStorageKey(ownerId, ttdAccountId));
    if (!record || record.lockType !== 'TTD_ACCOUNT_SAFETY_LOCK') return null;
    return record;
  }

  async isLocked(ownerId: string, ttdAccountId: string): Promise<boolean> {
    const lock = await this.getLock(ownerId, ttdAccountId);
    return Boolean(lock?.locked);
  }

  async triggerLock(input: {
    ownerId: string;
    ttdAccountId: string;
    accountRole: AccountRole;
    trigger: SafetyLockTrigger;
    httpStatus: number | null;
    evidenceUrl: string;
    evidenceExcerpt: string;
    workflowId?: string | null;
  }): Promise<AccountSafetyLock> {
    const lock: AccountSafetyLock = {
      lockType: 'TTD_ACCOUNT_SAFETY_LOCK',
      ownerId: input.ownerId,
      ttdAccountId: input.ttdAccountId,
      accountRole: input.accountRole,
      locked: true,
      trigger: input.trigger,
      httpStatus: input.httpStatus,
      evidenceUrl: input.evidenceUrl,
      evidenceExcerpt: input.evidenceExcerpt.slice(0, 400),
      workflowId: input.workflowId ?? null,
      triggeredAt: nowIstIso(),
      clearedAt: null,
      clearedByReviewNotes: null,
    };

    await this.repo.saveBookingSession(
      lockStorageKey(input.ownerId, input.ttdAccountId),
      input.ownerId,
      input.workflowId ?? input.ttdAccountId,
      'TTD_ACCOUNT_SAFETY_LOCK',
      lock,
      lock.triggeredAt
    );

    logger.error('TTD_ACCOUNT_SAFETY_LOCK triggered — stopping all automation for account', {
      ownerId: input.ownerId,
      ttdAccountId: input.ttdAccountId,
      accountRole: input.accountRole,
      trigger: input.trigger,
      httpStatus: input.httpStatus,
      workflowId: input.workflowId ?? null,
    });

    if (this.onLockTriggered) {
      await Promise.resolve(this.onLockTriggered(lock)).catch((err) => {
        logger.warn('Failed to send safety lock notification', { error: String(err) });
      });
    }

    return lock;
  }

  async clearLock(input: {
    ownerId: string;
    ttdAccountId: string;
    manualReviewConfirmed: boolean;
    reviewNotes: string;
  }): Promise<AccountSafetyLock> {
    if (!input.manualReviewConfirmed) {
      throw new Error('Explicit manual review confirmation is required to clear TTD_ACCOUNT_SAFETY_LOCK.');
    }
    if (!input.reviewNotes || input.reviewNotes.trim().length < 5) {
      throw new Error('Manual review notes (at least 5 characters) are required to clear TTD_ACCOUNT_SAFETY_LOCK.');
    }
    const existing = await this.getLock(input.ownerId, input.ttdAccountId);
    if (!existing) {
      throw new Error('No safety lock found for this TTD account.');
    }
    const now = nowIstIso();
    const cleared: AccountSafetyLock = {
      ...existing,
      locked: false,
      clearedAt: now,
      clearedByReviewNotes: input.reviewNotes.trim(),
    };
    await this.repo.saveBookingSession(
      lockStorageKey(input.ownerId, input.ttdAccountId),
      input.ownerId,
      existing.workflowId ?? input.ttdAccountId,
      'SAFETY_LOCK_CLEARED',
      cleared,
      now
    );
    logger.info('TTD_ACCOUNT_SAFETY_LOCK cleared after explicit manual review', {
      ownerId: input.ownerId,
      ttdAccountId: input.ttdAccountId,
      accountRole: existing.accountRole,
    });
    return cleared;
  }
}
