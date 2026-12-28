import crypto from 'node:crypto';
import { DataRepository } from '../db/repository.js';
import { nowIstIso } from '../utils/timezone.js';
import { getServiceBookingRule, ServiceBookingRule } from './ServiceBookingRules.js';

export type BookingWorkflowState =
  | 'REQUESTED'
  | 'SERVICE_IDENTIFIED'
  | 'ACCOUNT_SELECTED'
  | 'RELEASE_PENDING'
  | 'RELEASE_DETECTED'
  | 'PREPARATION'
  | 'READY'
  | 'BROWSER_SESSION_CREATED'
  | 'PORTAL_OPENED'
  | 'AUTHENTICATION_REQUIRED'
  | 'AUTHENTICATED'
  | 'AVAILABILITY_CHECKED'
  | 'BOOKING_DETAILS_PREPARED'
  | 'BOOKING_REVIEW'
  | 'AWAITING_USER_APPROVAL'
  | 'BOOKING_SUBMITTED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_COMPLETED'
  | 'CONFIRMATION_PENDING'
  | 'CONFIRMED'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED';

export interface WorkflowTransitionEntry {
  from: BookingWorkflowState | null;
  to: BookingWorkflowState;
  reason: string;
  at: string;
}

export interface AgenticBookingWorkflow {
  workflowId: string;
  ownerId: string;
  ttdAccountId: string | null;
  ttdAccountName: string | null;
  serviceId: string;
  serviceName: string;
  bookingMonth: string;
  preferredDate: string;
  pilgrimCount: number;
  state: BookingWorkflowState;
  browserSessionId: string | null;
  bookingRecordId: string | null;
  officialAmountInr: number | null;
  displayedConditions: string[];
  userApprovedSubmission: boolean;
  approvalTimestamp: string | null;
  bookingReference: string | null;
  confirmationEvidence: string | null;
  idempotencyKeys: string[];
  history: WorkflowTransitionEntry[];
  createdAt: string;
  updatedAt: string;
}

export class BookingWorkflowEngine {
  constructor(private readonly repo: DataRepository) {}

  async createWorkflow(input: {
    ownerId: string;
    serviceId: string;
    serviceName: string;
    bookingMonth?: string;
    preferredDate?: string;
    pilgrimCount?: number;
    ttdAccountId?: string | null;
    ttdAccountName?: string | null;
  }): Promise<AgenticBookingWorkflow> {
    const now = nowIstIso();
    const rule: ServiceBookingRule | null = getServiceBookingRule(input.serviceId);
    const initialState: BookingWorkflowState = input.ttdAccountId ? 'ACCOUNT_SELECTED' : 'SERVICE_IDENTIFIED';

    const workflow: AgenticBookingWorkflow = {
      workflowId: crypto.randomUUID(),
      ownerId: input.ownerId,
      ttdAccountId: input.ttdAccountId || null,
      ttdAccountName: input.ttdAccountName || null,
      serviceId: input.serviceId,
      serviceName: rule?.serviceName || input.serviceName,
      bookingMonth: input.bookingMonth || 'Upcoming',
      preferredDate: input.preferredDate || 'Select on portal',
      pilgrimCount: Math.max(1, Math.min(10, input.pilgrimCount ?? 2)),
      state: initialState,
      browserSessionId: null,
      bookingRecordId: null,
      officialAmountInr: null,
      displayedConditions: rule ? [rule.eligibility, rule.quotaMechanism, rule.paymentRequirements] : [],
      userApprovedSubmission: false,
      approvalTimestamp: null,
      bookingReference: null,
      confirmationEvidence: null,
      idempotencyKeys: [],
      history: [
        { from: null, to: 'REQUESTED', reason: 'Booking request received', at: now },
        { from: 'REQUESTED', to: initialState, reason: input.ttdAccountId ? 'Service & account identified' : 'Service identified', at: now },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await this.repo.saveBookingSession(
      `wf_${workflow.workflowId}`,
      workflow.ownerId,
      workflow.bookingRecordId || workflow.workflowId,
      workflow.state,
      workflow,
      now
    );
    return workflow;
  }

  async getWorkflow(workflowId: string): Promise<AgenticBookingWorkflow | null> {
    return this.repo.getBookingSession<AgenticBookingWorkflow>(`wf_${workflowId}`);
  }

  async listWorkflows(ownerId: string): Promise<AgenticBookingWorkflow[]> {
    const all = await this.repo.listBookingSessions<AgenticBookingWorkflow>(ownerId, 50);
    return all.filter((item) => Boolean(item && 'workflowId' in item));
  }

  async transition(
    workflowId: string,
    toState: BookingWorkflowState,
    reason: string,
    options?: {
      idempotencyKey?: string;
      patch?: Partial<AgenticBookingWorkflow>;
    }
  ): Promise<{ workflow: AgenticBookingWorkflow; deduplicated: boolean }> {
    const current = await this.getWorkflow(workflowId);
    if (!current) {
      throw new Error(`Workflow ${workflowId} not found`);
    }

    if (options?.idempotencyKey && current.idempotencyKeys.includes(options.idempotencyKey)) {
      return { workflow: current, deduplicated: true };
    }

    // Never allow submission without explicit user approval
    if (toState === 'BOOKING_SUBMITTED' && !current.userApprovedSubmission && !options?.patch?.userApprovedSubmission) {
      throw new Error('Security Policy: Explicit user approval is required before BOOKING_SUBMITTED.');
    }

    // Never mark CONFIRMED without official confirmation evidence
    if (toState === 'CONFIRMED') {
      const ref = options?.patch?.bookingReference || current.bookingReference;
      const evidence = options?.patch?.confirmationEvidence || current.confirmationEvidence;
      if (!ref || !evidence) {
        throw new Error('Verification Policy: Cannot mark CONFIRMED without bookingReference and confirmationEvidence.');
      }
    }

    const now = nowIstIso();
    const next: AgenticBookingWorkflow = {
      ...current,
      ...(options?.patch || {}),
      state: toState,
      idempotencyKeys: options?.idempotencyKey
        ? [...current.idempotencyKeys, options.idempotencyKey]
        : current.idempotencyKeys,
      history: [...current.history, { from: current.state, to: toState, reason, at: now }],
      updatedAt: now,
    };

    await this.repo.saveBookingSession(
      `wf_${next.workflowId}`,
      next.ownerId,
      next.bookingRecordId || next.workflowId,
      next.state,
      next,
      now
    );

    return { workflow: next, deduplicated: false };
  }
}
