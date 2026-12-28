import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config/env.js';
import { DataRepository } from '../db/repository.js';
import { nowIstIso } from '../utils/timezone.js';
import { AnnouncementMonitor } from './AnnouncementMonitor.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';
import { BookingWorkflowEngine } from './BookingWorkflowEngine.js';
import { CloudBrowserAgent, type HumanPauseReason } from './CloudBrowserAgent.js';
import { MemoryManager } from './MemoryManager.js';
import { NotificationManager } from './NotificationManager.js';
import { ServiceCatalogueManager } from './serviceCatalogue.js';
import { getServiceBookingRule } from './ServiceBookingRules.js';
import { TTDAccountManager } from './TTDAccountManager.js';
import { AgentTaskEngine } from './AgentTaskEngine.js';
import { FamilyApplicantManager } from './FamilyApplicantManager.js';
import { TTD_KNOWLEDGE_BASE } from './TTDKnowledgeBase.js';
import { ttdServiceClassifier } from './TTDServiceClassifier.js';
import { UserPreferenceManager } from './UserPreferenceManager.js';

export interface Citation {
  title: string;
  url: string;
}

export interface AgentResponse {
  reply: string;
  language: 'en' | 'te' | 'ta';
  intent: string;
  toolsUsed: string[];
  citations: Citation[];
  needsClarification?: boolean;
  clarificationOptions?: string[];
  memorySaved?: { key: string; value: unknown };
  suggestedAction?: {
    type: 'open_booking_assistant' | 'create_reminder' | 'view_calendar' | 'view_history' | 'view_knowledge';
    serviceId?: string;
    releaseId?: string;
    preferredDate?: string;
    ttdAccountId?: string;
  };
  matchedReleases?: unknown[];
  createdTasks?: unknown[];
}

export const AGENT_TOOL_NAMES = [
  'getTTDServices',
  'getServiceBookingRules',
  'getTTDAccounts',
  'selectTTDAccount',
  'getReleaseStatus',
  'checkOfficialAvailability',
  'prepareSevaBooking',
  'validateBookingDetails',
  'createCloudBrowserSession',
  'getBrowserSessionStatus',
  'requestHumanAuthentication',
  'resumeBookingWorkflow',
  'requestBookingApproval',
  'submitPermittedBooking',
  'requestPaymentHandoff',
  'verifyBookingConfirmation',
  'saveBookingRecord',
  'getBookingHistory',
  // Legacy aliases retained for backward compatibility
  'getReleaseCalendar',
  'getLatestAnnouncements',
  'getTTDAccount',
  'prepareBooking',
  'validateBookingPreparation',
  'createReleaseMonitor',
  'createReminder',
] as const;

export const OPENAI_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'getTTDServices',
      description: 'List supported TTD Darshan, Arjitha Seva, Voluntary Seva, Accommodation, and e-DIP services.',
      parameters: { type: 'object', properties: { category: { type: 'string' } }, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getServiceBookingRules',
      description: 'Get verified booking method, quota mechanism, release schedule, required details, and payment rules for a specific TTD service.',
      parameters: { type: 'object', properties: { serviceId: { type: 'string' } }, required: ['serviceId'], additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTTDAccounts',
      description: 'Retrieve configured personal TTD accounts (primary/secondary) without sensitive credentials.',
      parameters: { type: 'object', properties: { role: { type: 'string', enum: ['primary', 'secondary', 'all'] } }, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'selectTTDAccount',
      description: 'Select PRIMARY_ACCOUNT or SECONDARY_ACCOUNT for a booking workflow.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          accountRole: { type: 'string', enum: ['primary', 'secondary'] },
          ttdAccountId: { type: 'string' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getReleaseStatus',
      description: 'Get official release status and announcements for a TTD service and/or booking month.',
      parameters: { type: 'object', properties: { serviceId: { type: 'string' }, month: { type: 'string' }, limit: { type: 'number' } }, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'checkOfficialAvailability',
      description: 'Check portal availability inside an active cloud browser session.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          sessionId: { type: 'string' },
          availabilityUrl: { type: 'string' },
        },
        required: ['workflowId', 'sessionId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'prepareSevaBooking',
      description: 'Create or advance a persistent booking workflow with service, month, preferred date, pilgrim count, and TTD account.',
      parameters: {
        type: 'object',
        properties: {
          serviceId: { type: 'string' },
          bookingMonth: { type: 'string' },
          preferredDate: { type: 'string' },
          pilgrimCount: { type: 'number' },
          ttdAccountId: { type: 'string' },
        },
        required: ['serviceId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'validateBookingDetails',
      description: 'Validate pilgrim count, date format, and service booking rules before opening the portal.',
      parameters: {
        type: 'object',
        properties: {
          serviceId: { type: 'string' },
          preferredDate: { type: 'string' },
          pilgrimCount: { type: 'number' },
        },
        required: ['serviceId', 'pilgrimCount'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'createCloudBrowserSession',
      description: 'Create an isolated per-account cloud browser session for the booking workflow.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          targetUrl: { type: 'string' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getBrowserSessionStatus',
      description: 'Inspect the current cloud browser session status, URL, DOM snapshot, or human pause reason.',
      parameters: {
        type: 'object',
        properties: { sessionId: { type: 'string' } },
        required: ['sessionId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'requestHumanAuthentication',
      description: 'Pause the browser and workflow for human-in-the-loop TTD login, OTP, or CAPTCHA completion.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          sessionId: { type: 'string' },
          reason: { type: 'string', enum: ['AUTHENTICATION_REQUIRED', 'OTP_REQUIRED', 'CAPTCHA_REQUIRED', 'USER_ACTION_REQUIRED'] },
          message: { type: 'string' },
        },
        required: ['workflowId', 'sessionId', 'reason'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'resumeBookingWorkflow',
      description: 'Resume a paused booking workflow after the user completes authentication, OTP, or CAPTCHA.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          sessionId: { type: 'string' },
          verificationUrl: { type: 'string' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'requestBookingApproval',
      description: 'Present final booking summary (account, seva, date, pilgrims, amount) and move workflow to AWAITING_USER_APPROVAL.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          displayedAmountInr: { type: 'number' },
          notes: { type: 'string' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'submitPermittedBooking',
      description: 'Submit permitted booking step ONLY after explicit user approval has been recorded on the workflow.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          idempotencyKey: { type: 'string' },
          userApproved: { type: 'boolean' },
        },
        required: ['workflowId', 'idempotencyKey', 'userApproved'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'requestPaymentHandoff',
      description: 'Stop automation and hand over official payment interface to the user.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          sessionId: { type: 'string' },
          paymentUrl: { type: 'string' },
        },
        required: ['workflowId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'verifyBookingConfirmation',
      description: 'Verify official booking confirmation evidence (booking reference or official confirmation page/email) before marking CONFIRMED.',
      parameters: {
        type: 'object',
        properties: {
          bookingId: { type: 'string' },
          workflowId: { type: 'string' },
          bookingReference: { type: 'string' },
          confirmationEvidence: { type: 'string' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'saveBookingRecord',
      description: 'Persist a verified booking record associated with the specific TTD account.',
      parameters: {
        type: 'object',
        properties: {
          workflowId: { type: 'string' },
          bookingReference: { type: 'string' },
          darshanDate: { type: 'string' },
          status: { type: 'string', enum: ['confirmed', 'pending_payment', 'failed', 'cancelled'] },
          paymentStatus: { type: 'string', enum: ['paid', 'pending', 'failed', 'not_required'] },
        },
        required: ['workflowId', 'bookingReference'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getBookingHistory',
      description: 'Retrieve booking history optionally filtered by ttdAccountId or status.',
      parameters: { type: 'object', properties: { ttdAccountId: { type: 'string' }, status: { type: 'string' } }, additionalProperties: false },
    },
  },
];

export class AgentService {
  constructor(
    private readonly monitor: AnnouncementMonitor,
    private readonly preferences: UserPreferenceManager,
    private readonly notifications: NotificationManager,
    private readonly history: BookingHistoryManager,
    private readonly services?: ServiceCatalogueManager,
    private readonly memory?: MemoryManager,
    private readonly repo?: DataRepository,
    private readonly accounts?: TTDAccountManager,
    private readonly workflows?: BookingWorkflowEngine,
    private readonly browser?: CloudBrowserAgent,
    private readonly taskEngine?: AgentTaskEngine,
    private readonly applicants?: FamilyApplicantManager
  ) {}

  async executeToolCall(toolName: string, rawArgs: unknown, ownerId: string = 'local-dev-owner'): Promise<unknown> {
    switch (toolName) {
      case 'getTTDServices': {
        const args = z.object({ category: z.string().optional() }).parse(rawArgs || {});
        const list = this.services?.listServices() || [];
        return args.category ? list.filter((s) => s.category === args.category) : list;
      }
      case 'getServiceBookingRules': {
        const args = z.object({ serviceId: z.string().min(1) }).parse(rawArgs);
        const rule = getServiceBookingRule(args.serviceId);
        if (!rule) throw new Error(`No booking rule found for service: ${args.serviceId}`);
        return rule;
      }
      case 'getReleaseStatus':
      case 'getReleaseCalendar':
      case 'getLatestAnnouncements': {
        const args = z.object({ serviceId: z.string().optional(), month: z.string().optional(), limit: z.number().int().min(1).max(20).optional() }).parse(rawArgs || {});
        const all = this.monitor.listAnnouncements();
        const filtered = all.filter((r) => {
          if (args.serviceId && r.serviceId !== args.serviceId) return false;
          if (args.month && r.bookingMonth && !r.bookingMonth.toLowerCase().includes(args.month.toLowerCase())) return false;
          return true;
        });
        return filtered.slice(0, args.limit || 10);
      }
      case 'getTTDAccounts':
      case 'getTTDAccount': {
        const args = z.object({ role: z.enum(['primary', 'secondary', 'all']).optional() }).parse(rawArgs || {});
        const list = this.accounts ? await this.accounts.listAccounts(ownerId) : [];
        return args.role && args.role !== 'all' ? list.filter((a) => a.accountRole === args.role) : list;
      }
      case 'selectTTDAccount': {
        if (!this.workflows || !this.accounts) throw new Error('Workflow/Account engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          accountRole: z.enum(['primary', 'secondary']).optional(),
          ttdAccountId: z.string().optional(),
        }).parse(rawArgs);
        const all = await this.accounts.listAccounts(ownerId);
        const selected = args.ttdAccountId
          ? all.find((a) => a.id === args.ttdAccountId)
          : all.find((a) => a.accountRole === args.accountRole);
        if (!selected) throw new Error('Requested TTD account not found');
        const result = await this.workflows.transition(args.workflowId, 'ACCOUNT_SELECTED', `Selected ${selected.friendlyName} (${selected.accountRole})`, {
          patch: { ttdAccountId: selected.id, ttdAccountName: selected.friendlyName },
        });
        return result.workflow;
      }
      case 'prepareSevaBooking':
      case 'prepareBooking': {
        const args = z.object({
          serviceId: z.string().min(1),
          bookingMonth: z.string().optional(),
          preferredDate: z.string().optional(),
          pilgrimCount: z.number().int().min(1).max(10).optional(),
          ttdAccountId: z.string().optional(),
        }).parse(rawArgs);
        const service = this.services?.listServices().find((s) => s.id === args.serviceId);
        const rule = getServiceBookingRule(args.serviceId);
        if (!this.workflows) {
          return { serviceId: args.serviceId, serviceName: service?.name ?? args.serviceId, rule };
        }
        const accounts = this.accounts ? await this.accounts.listAccounts(ownerId) : [];
        const acct = args.ttdAccountId ? accounts.find((a) => a.id === args.ttdAccountId) : undefined;
        let wf = await this.workflows.createWorkflow({
          ownerId,
          serviceId: args.serviceId,
          serviceName: service?.name ?? rule?.serviceName ?? args.serviceId,
          bookingMonth: args.bookingMonth,
          preferredDate: args.preferredDate,
          pilgrimCount: args.pilgrimCount ?? 1,
          ttdAccountId: acct?.id ?? null,
          ttdAccountName: acct?.friendlyName ?? null,
        });
        ({ workflow: wf } = await this.workflows.transition(wf.workflowId, 'SERVICE_IDENTIFIED', `Identified ${wf.serviceName}`));
        if (acct) {
          ({ workflow: wf } = await this.workflows.transition(wf.workflowId, 'ACCOUNT_SELECTED', `Account ${acct.friendlyName} selected`));
        }
        ({ workflow: wf } = await this.workflows.transition(wf.workflowId, 'PREPARATION', 'Prepared booking rules and checklist'));
        ({ workflow: wf } = await this.workflows.transition(wf.workflowId, 'READY', 'Workflow ready for browser session'));
        return wf;
      }
      case 'validateBookingDetails':
      case 'validateBookingPreparation': {
        const args = z
          .object({
            serviceId: z.string().min(1),
            preferredDate: z.string().optional(),
            pilgrimCount: z.number().int().min(1).max(10),
          })
          .parse(rawArgs);
        const rule = getServiceBookingRule(args.serviceId) as (ReturnType<typeof getServiceBookingRule> & { maxPilgrimsPerBooking?: number }) | null;
        const dateValid = !args.preferredDate || /^\d{4}-\d{2}-\d{2}$/.test(args.preferredDate);
        const maxPilgrims = rule?.maxPilgrimsPerBooking ?? 10;
        const withinLimit = args.pilgrimCount <= maxPilgrims;
        return {
          valid: dateValid && withinLimit,
          dateValid,
          withinLimit,
          maxPilgrimsPerBooking: maxPilgrims,
          serviceId: args.serviceId,
          pilgrimCount: args.pilgrimCount,
        };
      }
      case 'createCloudBrowserSession': {
        if (!this.workflows || !this.browser) throw new Error('Workflow/Browser engine not configured');
        const args = z.object({ workflowId: z.string().min(1), targetUrl: z.string().url().optional() }).parse(rawArgs);
        const wf = await this.workflows.getWorkflow(args.workflowId);
        if (!wf) throw new Error(`Workflow not found: ${args.workflowId}`);
        if (!wf.ttdAccountId) throw new Error('TTD account must be selected before creating a browser session');
        const accounts = this.accounts ? await this.accounts.listAccounts(ownerId) : [];
        const acct = accounts.find((a) => a.id === wf.ttdAccountId);
        const accountRole = acct?.accountRole === 'secondary' ? 'SECONDARY_ACCOUNT' : 'PRIMARY_ACCOUNT';
        const rule = getServiceBookingRule(wf.serviceId);
        const targetUrl = args.targetUrl ?? rule?.officialSourceUrl ?? 'https://ttdevasthanams.ap.gov.in/';
        const session = await this.browser.createSession({
          ownerId,
          workflowId: wf.workflowId,
          ttdAccountId: wf.ttdAccountId,
          accountRole,
          targetUrl,
        });
        await this.workflows.transition(wf.workflowId, 'BROWSER_SESSION_CREATED', `Created isolated ${accountRole} session`, {
          patch: { browserSessionId: session.id },
        });
        const inspected = await this.browser.navigateAndInspect(session.id, targetUrl);
        await this.workflows.transition(wf.workflowId, 'PORTAL_OPENED', `Opened ${targetUrl}`);
        if (inspected.pauseReason) {
          await this.workflows.transition(wf.workflowId, 'AUTHENTICATION_REQUIRED', `Paused for ${inspected.pauseReason}`);
        }
        return inspected;
      }
      case 'getBrowserSessionStatus': {
        if (!this.browser) throw new Error('Browser engine not configured');
        const args = z.object({ sessionId: z.string().min(1) }).parse(rawArgs);
        const session = await this.browser.getSession(args.sessionId);
        if (!session) throw new Error(`Browser session not found: ${args.sessionId}`);
        return session;
      }
      case 'checkOfficialAvailability': {
        if (!this.workflows || !this.browser) throw new Error('Workflow/Browser engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          sessionId: z.string().min(1),
          availabilityUrl: z.string().url().optional(),
        }).parse(rawArgs);
        const inspected = await this.browser.navigateAndInspect(args.sessionId, args.availabilityUrl);
        const availableDates = inspected.lastDomSnapshot?.availableDates ?? [];
        const wf = await this.workflows.transition(
          args.workflowId,
          'AVAILABILITY_CHECKED',
          `Checked availability (${availableDates.length} dates detected)`
        );
        return { workflow: wf.workflow, session: inspected, availableDates };
      }
      case 'requestHumanAuthentication': {
        if (!this.workflows || !this.browser) throw new Error('Workflow/Browser engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          sessionId: z.string().min(1),
          reason: z.enum(['AUTHENTICATION_REQUIRED', 'OTP_REQUIRED', 'CAPTCHA_REQUIRED', 'USER_ACTION_REQUIRED']),
          message: z.string().optional(),
        }).parse(rawArgs);
        const session = await this.browser.pauseForHuman(
          args.sessionId,
          args.reason as HumanPauseReason,
          args.message ?? `Human completion required: ${args.reason}`
        );
        const { workflow } = await this.workflows.transition(
          args.workflowId,
          'AUTHENTICATION_REQUIRED',
          session.pauseMessage ?? args.reason
        );
        return { workflow, session };
      }
      case 'resumeBookingWorkflow': {
        if (!this.workflows) throw new Error('Workflow engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          sessionId: z.string().optional(),
          verificationUrl: z.string().url().optional(),
        }).parse(rawArgs);
        const session = args.sessionId && this.browser
          ? await this.browser.resumeAfterHuman(args.sessionId, { verificationUrl: args.verificationUrl })
          : null;
        const { workflow } = await this.workflows.transition(
          args.workflowId,
          'AUTHENTICATED',
          'Human authentication/OTP completed'
        );
        return { workflow, session };
      }
      case 'requestBookingApproval': {
        if (!this.workflows) throw new Error('Workflow engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          displayedAmountInr: z.number().nonnegative().optional(),
          notes: z.string().optional(),
        }).parse(rawArgs);
        const wf = await this.workflows.getWorkflow(args.workflowId);
        if (!wf) throw new Error(`Workflow not found: ${args.workflowId}`);
        await this.workflows.transition(args.workflowId, 'BOOKING_DETAILS_PREPARED', 'Prepared booking details', {
          patch: { officialAmountInr: args.displayedAmountInr ?? wf.officialAmountInr },
        });
        await this.workflows.transition(args.workflowId, 'BOOKING_REVIEW', 'Ready for user review');
        const { workflow } = await this.workflows.transition(
          args.workflowId,
          'AWAITING_USER_APPROVAL',
          args.notes ?? 'Awaiting explicit user approval before submission'
        );
        return workflow;
      }
      case 'submitPermittedBooking': {
        if (!this.workflows) throw new Error('Workflow engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          idempotencyKey: z.string().min(4),
          userApproved: z.boolean(),
        }).parse(rawArgs);
        if (!args.userApproved) {
          throw new Error('Explicit user approval is required before submitting booking');
        }
        const { workflow, deduplicated } = await this.workflows.transition(
          args.workflowId,
          'BOOKING_SUBMITTED',
          'User approved permitted booking submission',
          {
            idempotencyKey: args.idempotencyKey,
            patch: { userApprovedSubmission: true },
          }
        );
        return { workflow, deduplicated };
      }
      case 'requestPaymentHandoff': {
        if (!this.workflows) throw new Error('Workflow engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          sessionId: z.string().optional(),
          paymentUrl: z.string().url().optional(),
        }).parse(rawArgs);
        const wfCurrent = await this.workflows.getWorkflow(args.workflowId);
        if (!wfCurrent) throw new Error(`Workflow not found: ${args.workflowId}`);
        const rule = getServiceBookingRule(wfCurrent.serviceId);
        const paymentUrl = args.paymentUrl ?? rule?.officialSourceUrl ?? 'https://ttdevasthanams.ap.gov.in/';
        const session = args.sessionId && this.browser
          ? await this.browser.handoffToPayment(args.sessionId, paymentUrl)
          : null;
        const { workflow } = await this.workflows.transition(
          args.workflowId,
          'PAYMENT_PENDING',
          'Handed over to user for payment authorization'
        );
        return { workflow, session, paymentUrl };
      }
      case 'verifyBookingConfirmation': {
        const args = z.object({
          bookingId: z.string().optional(),
          workflowId: z.string().optional(),
          bookingReference: z.string().optional(),
          confirmationEvidence: z.string().optional(),
        }).parse(rawArgs || {});
        if (args.workflowId && this.workflows) {
          if (!args.bookingReference || !args.confirmationEvidence) {
            throw new Error('Official bookingReference and confirmationEvidence are required to verify confirmation');
          }
          await this.workflows.transition(args.workflowId, 'PAYMENT_COMPLETED', 'User completed payment');
          await this.workflows.transition(args.workflowId, 'CONFIRMATION_PENDING', 'Verifying official confirmation evidence');
          const { workflow } = await this.workflows.transition(args.workflowId, 'CONFIRMED', 'Verified official TTD confirmation', {
            patch: {
              bookingReference: args.bookingReference,
              confirmationEvidence: args.confirmationEvidence,
            },
          });
          return { confirmed: true, workflow };
        }
        if (args.bookingId) {
          const rec = this.history.getBookingById(args.bookingId);
          if (!rec) throw new Error('Booking not found');
          return { confirmed: rec.status === 'confirmed' && rec.paymentStatus === 'paid', status: rec.status, paymentStatus: rec.paymentStatus };
        }
        throw new Error('Provide either workflowId with evidence or bookingId');
      }
      case 'saveBookingRecord': {
        if (!this.workflows) throw new Error('Workflow engine not configured');
        const args = z.object({
          workflowId: z.string().min(1),
          bookingReference: z.string().min(1),
          darshanDate: z.string().optional(),
          status: z.enum(['draft', 'in_progress', 'awaiting_payment', 'confirmed', 'failed', 'cancelled']).optional(),
          paymentStatus: z.enum(['unpaid', 'pending_verification', 'paid', 'failed']).optional(),
        }).parse(rawArgs);
        const wf = await this.workflows.getWorkflow(args.workflowId);
        if (!wf) throw new Error(`Workflow not found: ${args.workflowId}`);
        const rule = getServiceBookingRule(wf.serviceId);
        const record = this.history.createBooking({
          ttdAccountId: wf.ttdAccountId ?? undefined,
          ttdAccountName: wf.ttdAccountName ?? undefined,
          serviceId: wf.serviceId,
          serviceName: wf.serviceName,
          bookingReference: args.bookingReference,
          darshanOrSevaDate: args.darshanDate ?? wf.preferredDate ?? wf.bookingMonth ?? nowIstIso().slice(0, 10),
          pilgrimCount: wf.pilgrimCount,
          officialUrl: rule?.officialSourceUrl ?? 'https://ttdevasthanams.ap.gov.in/',
          status: args.status ?? 'confirmed',
          paymentStatus: args.paymentStatus ?? 'paid',
          confirmationNotes: `Workflow ${wf.workflowId} saved`,
        });
        return record;
      }
      case 'getBookingHistory': {
        const args = z.object({ ttdAccountId: z.string().optional(), status: z.string().optional() }).parse(rawArgs || {});
        return await this.history.listBookingsAsync(args.status, args.ttdAccountId);
      }
      case 'createReleaseMonitor': {
        const args = z.object({ serviceId: z.string().min(1) }).parse(rawArgs);
        return this.services?.toggleService(args.serviceId, true) || { enabled: true };
      }
      case 'createReminder': {
        const args = z.object({ releaseId: z.string().min(1) }).parse(rawArgs);
        const rel = this.monitor.getAnnouncementById(args.releaseId);
        if (!rel) throw new Error('Release not found');
        return this.notifications.scheduleRemindersForRelease(rel, this.preferences.getDefaultProfile());
      }
      default:
        throw new Error(`Unsupported or unauthorized tool: ${toolName}`);
    }
  }

  detectLanguage(text: string): 'en' | 'te' | 'ta' {
    if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
    if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
    return 'en';
  }

  async handleQuery(query: string, ownerId: string = 'local-dev-owner'): Promise<AgentResponse> {
    const startMs = Date.now();
    const q = query.trim();
    const language = this.detectLanguage(q);

    try {
      if (this.repo) {
        await this.repo.appendConversationMessage({
          id: crypto.randomUUID(),
          ownerId,
          role: 'user',
          content: q,
          language,
          createdAt: nowIstIso(),
        });
      }

      const response = await this.orchestrate(q, language, ownerId);

      if (this.repo) {
        const latency = Date.now() - startMs;
        const health = await this.repo.getSystemHealth();
        await this.repo.updateSystemHealth({
          aiRequestsTotal: health.aiRequestsTotal + 1,
          aiLastLatencyMs: latency,
        });
        await this.repo.appendConversationMessage({
          id: crypto.randomUUID(),
          ownerId,
          role: 'assistant',
          content: response.reply,
          language: response.language,
          toolsUsed: response.toolsUsed,
          citations: response.citations,
          createdAt: nowIstIso(),
        });
      }

      return response;
    } catch (err) {
      if (this.repo) {
        const health = await this.repo.getSystemHealth();
        await this.repo.updateSystemHealth({
          aiRequestsTotal: health.aiRequestsTotal + 1,
          aiFailuresTotal: health.aiFailuresTotal + 1,
          lastError: err instanceof Error ? err.message : String(err),
        });
      }
      throw err;
    }
  }

  private async orchestrate(q: string, language: 'en' | 'te' | 'ta', ownerId: string): Promise<AgentResponse> {
    const lower = q.toLowerCase();
    const defaultProfile = this.preferences.getDefaultProfile();
    const allReleases = this.monitor.listAnnouncements();
    const userMemory = this.memory ? await this.memory.getSummaryForAgent(ownerId) : {};
    const ttdAccounts = this.accounts ? await this.accounts.listAccounts(ownerId) : [];

    // -1. Natural-language persistent task creation & execution ("Apply for April e-DIP using both accounts", "Apply for the next e-DIP cycle", "Check Srivari Seva registration", "Book Special Entry Darshan...")
    if (
      this.taskEngine &&
      ttdAccounts.length > 0 &&
      /\b(apply|book|register|e-?dip|srivari\s+seva|special\s+entry|sed|arjitha|suprabhatam|accommodation)\b/i.test(lower) &&
      !/\b(history|which\s+account)\b/i.test(lower)
    ) {
      const mentionsEdip = /\be-?dip\b|electronic\s+dip/i.test(lower);
      const classified = mentionsEdip
        ? { serviceId: 'edip-electronic-dip', serviceName: 'e-DIP Electronic Dip' }
        : ttdServiceClassifier.classify(q);

      if (classified && (/\b(apply|book|register|monitor|check)\b/i.test(lower))) {
        const mentionsPrimary = /primary/i.test(lower);
        const mentionsSecondary = /secondary/i.test(lower);
        const mentionsBoth = /both/i.test(lower) || (!mentionsPrimary && !mentionsSecondary && mentionsEdip);
        const primaryAcc = ttdAccounts.find((a) => a.accountRole === 'primary') || ttdAccounts[0];
        const secondaryAcc = ttdAccounts.find((a) => a.accountRole === 'secondary') || ttdAccounts[1];
        const targetAccounts = mentionsBoth
          ? [primaryAcc, secondaryAcc].filter(Boolean)
          : mentionsSecondary && secondaryAcc
            ? [secondaryAcc]
            : primaryAcc
              ? [primaryAcc]
              : [];

        const monthMatch = q.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+202[6-9])?\b/i);
        const cycleKey = monthMatch ? monthMatch[0] : allReleases.find((r) => r.serviceId === classified.serviceId)?.bookingMonth || 'Next Eligible Cycle';
        const allApplicants = this.applicants ? await this.applicants.listApplicants(ownerId) : [];

        const createdTasks = [];
        for (const acc of targetAccounts) {
          const accApplicants = allApplicants.filter((ap) => ap.ttdAccountId === acc.id);
          const { task } = await this.taskEngine.createOrGetTask({
            ownerId,
            serviceId: classified.serviceId,
            serviceName: classified.serviceName,
            cycleKey,
            bookingMonth: cycleKey,
            account: acc,
            applicants: accApplicants,
            selectionPreference: classified.serviceId === 'edip-electronic-dip' ? 'ALL_SEVAS_ALL_DATES' : 'PREFERRED_ONLY',
          });
          createdTasks.push(task);
        }

        const taskLines = createdTasks.map(
          (t) =>
            `• **${t.ttdAccountName}** (${t.accountRole.toUpperCase()}): State \`${t.state}\` • Applicants: ${t.applicantNames.length > 0 ? t.applicantNames.join(', ') : 'None saved yet'} • Pref: \`${t.selectionPreference}\` • Next: ${t.nextAction}`
        );

        return {
          intent: mentionsEdip ? 'edip_apply_task' : 'seva_booking_task',
          language,
          toolsUsed: ['getTTDAccounts', 'prepareSevaBooking', 'getServiceBookingRules'],
          citations: [{ title: 'TTD Official Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          createdTasks,
          reply: `Persistent ${classified.serviceName} task(s) prepared for **${cycleKey}** (Mode: \`MANUAL_HANDOFF\`):\n\n${taskLines.join('\n')}\n\nOpen the **Agent Command Centre** to launch the official TTD portal, complete login/OTP/CAPTCHA manually, approve submission, and record your acknowledgement reference.`,
          suggestedAction: {
            type: 'open_booking_assistant',
            serviceId: classified.serviceId,
            ttdAccountId: targetAccounts[0]?.id,
          },
        };
      }
    }

    // 0. Multi-account context queries ("primary account", "secondary account", "both accounts", "which account has a pending booking")
    if (ttdAccounts.length > 0 && /account|primary|secondary|both\s+accounts/i.test(lower)) {
      const mentionsPrimary = /primary/i.test(lower);
      const mentionsSecondary = /secondary/i.test(lower);
      const mentionsBoth = /both/i.test(lower);

      const primaryAcc = ttdAccounts.find((a) => a.accountRole === 'primary') || ttdAccounts[0];
      const secondaryAcc = ttdAccounts.find((a) => a.accountRole === 'secondary') || ttdAccounts[1];

      if (/which\s+account.*pending|pending\s+booking/i.test(lower)) {
        const allBookings = this.history.listBookings();
        const pending = allBookings.filter((b) => b.status === 'in_progress' || b.status === 'awaiting_payment' || b.status === 'draft');
        if (pending.length === 0) {
          return {
            intent: 'check_pending_account',
            language,
            toolsUsed: ['getBookingHistory'],
            citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
            reply: 'Neither TTD account currently has a pending booking.',
          };
        }
        const lines = pending.map((b) => `• **${b.ttdAccountName || 'Unassigned Account'}**: ${b.serviceName} (${b.status})`);
        return {
          intent: 'check_pending_account',
          language,
          toolsUsed: ['getBookingHistory'],
          citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          reply: `Accounts with pending bookings:\n\n${lines.join('\n')}`,
          suggestedAction: { type: 'view_history' },
        };
      }

      if (/booking\s+history|show.*history/i.test(lower)) {
        const targetAcc = mentionsSecondary ? secondaryAcc : mentionsPrimary ? primaryAcc : null;
        if (!targetAcc && !mentionsBoth) {
          return {
            intent: 'clarify_account',
            language,
            toolsUsed: ['getBookingHistory'],
            citations: [],
            needsClarification: true,
            clarificationOptions: ttdAccounts.map((a) => a.friendlyName),
            reply: 'Which TTD account booking history would you like to view?',
          };
        }
        const records = targetAcc ? this.history.listBookings(undefined, targetAcc.id) : this.history.listBookings();
        const lines = records.map((r) => `• **${r.serviceName}** (${r.darshanOrSevaDate}) — ${r.status}`);
        return {
          intent: 'account_booking_history',
          language,
          toolsUsed: ['getBookingHistory'],
          citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          reply:
            records.length > 0
              ? `Booking history for **${targetAcc ? targetAcc.friendlyName : 'All Accounts'}**:\n\n${lines.join('\n')}`
              : `No booking records found for **${targetAcc ? targetAcc.friendlyName : 'your accounts'}**.`,
          suggestedAction: { type: 'view_history' },
        };
      }

      if (/check\s+release.*both/i.test(lower)) {
        const summary = ttdAccounts.map((acc) => {
          const prefs = acc.preferredSevas.length > 0 ? acc.preferredSevas.join(', ') : 'All services';
          return `• **${acc.friendlyName}** (${acc.gmailAddress}): Monitoring ${prefs}`;
        });
        return {
          intent: 'check_both_accounts_releases',
          language,
          toolsUsed: ['getReleaseCalendar'],
          citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
          matchedReleases: allReleases.slice(0, 5),
          reply: `Release check for both TTD accounts:\n\n${summary.join('\n')}\n\nNext tracked release: **${allReleases[0]?.serviceName || 'None'}** (${allReleases[0]?.releaseDate || 'TBD'}).`,
        };
      }

      if (/prepare/i.test(lower)) {
        const classified = ttdServiceClassifier.classify(q);
        if (mentionsBoth) {
          return {
            intent: 'prepare_both_accounts',
            language,
            toolsUsed: ['prepareBooking', 'validateBookingPreparation'],
            citations: [{ title: 'TTD Official Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
            reply: `Independent booking preparation ready for **${classified?.serviceName || 'your selected service'}** across both accounts (${ttdAccounts.map((a) => a.friendlyName).join(' & ')}).\n\n**TTD Rule Notice:** Two accounts cannot blindly submit simultaneous bookings for the same quota without separate devotee IDs/eligibility. Each account maintains an independent state machine, requires separate OTP/login, and requires your explicit approval.`,
            suggestedAction: {
              type: 'open_booking_assistant',
              serviceId: classified?.serviceId || 'suprabhatam',
              ttdAccountId: primaryAcc?.id,
            },
          };
        }
        const targetAcc = mentionsSecondary ? secondaryAcc : mentionsPrimary ? primaryAcc : null;
        if (!targetAcc) {
          return {
            intent: 'clarify_account',
            language,
            toolsUsed: ['prepareBooking'],
            citations: [],
            needsClarification: true,
            clarificationOptions: ttdAccounts.map((a) => a.friendlyName),
            reply: 'Which TTD account would you like to prepare this booking for (Primary, Secondary, or Both)?',
          };
        }
        return {
          intent: 'prepare_account_booking',
          language,
          toolsUsed: ['prepareBooking', 'validateBookingPreparation'],
          citations: [{ title: 'TTD Official Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          reply: `Prepared booking workflow for **${targetAcc.friendlyName}** (${targetAcc.gmailAddress}, ${targetAcc.maskedMobile}) — Service: **${classified?.serviceName || targetAcc.preferredSevas[0] || 'Select service'}**, Pilgrims: **${targetAcc.pilgrimCount}**.`,
          suggestedAction: {
            type: 'open_booking_assistant',
            serviceId: classified?.serviceId || 'sed-300',
            ttdAccountId: targetAcc.id,
          },
        };
      }
    }

    // 1. Personal memory save: "I prefer Suprabhata Seva and Thomala Seva"
    if (/\bi\s+prefer\b|\bmy\s+preferred\b|\bremember\s+that\b/i.test(lower)) {
      const matchedServices = (this.services?.listServices() || []).filter((s) =>
        lower.includes(s.name.toLowerCase()) ||
        (s.id === 'suprabhatam' && /suprabhata/i.test(lower)) ||
        (s.id === 'thomala-seva' && /thomala/i.test(lower)) ||
        (s.id === 'archana' && /archana/i.test(lower)) ||
        (s.id === 'sed-300' && /300|special\s*entry/i.test(lower)) ||
        (s.id === 'srivari-seva' && /srivari\s*seva/i.test(lower))
      );

      if (matchedServices.length === 0) {
        return {
          intent: 'clarify_preference',
          language,
          toolsUsed: ['getTTDServices'],
          citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          needsClarification: true,
          clarificationOptions: ['Suprabhatam', 'Thomala Seva', '₹300 Special Entry Darshan', 'Srivari Seva'],
          reply: 'Which specific TTD Darshan or Seva would you like me to remember as your preference?',
        };
      }

      const names = matchedServices.map((s) => s.name);
      if (this.memory) {
        await this.memory.remember({
          ownerId,
          memoryKey: 'preferred_sevas',
          category: 'seva',
          value: names,
          consentGiven: true,
        });
      }

      return {
        intent: 'save_memory',
        language,
        toolsUsed: ['getTTDServices'],
        citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
        memorySaved: { key: 'preferred_sevas', value: names },
        reply: `Saved **${names.join(', ')}** to your personal memory. You can ask me anytime to check your preferred sevas for upcoming months.`,
      };
    }

    // 2. Retrieve preferred sevas from memory: "Check my preferred sevas for next month"
    if (/preferred\s+sevas?|my\s+sevas|my\s+preferences/i.test(lower)) {
      const remembered = (userMemory.preferred_sevas as string[] | undefined) || defaultProfile?.preferredSevas || [];
      if (remembered.length === 0) {
        return {
          intent: 'get_memory',
          language,
          toolsUsed: ['getReleaseCalendar'],
          citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
          needsClarification: true,
          reply: 'You have not saved any preferred sevas yet. Tell me which sevas you prefer (e.g., "I prefer Suprabhata Seva and Thomala Seva").',
        };
      }
      const matched = allReleases.filter((r) =>
        remembered.some((pref) => r.serviceName.toLowerCase().includes(pref.toLowerCase().replace(' seva', '')))
      );
      const lines = matched.map(
        (r) => `• **${r.serviceName}** (${r.bookingMonth}): ${r.releaseDate || 'TBD'} ${r.releaseTime || ''} IST [${r.confirmationStatus}]`
      );
      return {
        intent: 'check_preferred_sevas',
        language,
        toolsUsed: ['getReleaseCalendar'],
        citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
        matchedReleases: matched,
        reply:
          matched.length > 0
            ? `Release status for your preferred sevas (**${remembered.join(', ')}**):\n\n${lines.join('\n')}`
            : `Your preferred sevas are **${remembered.join(', ')}**, and no official release dates are announced yet.`,
      };
    }

    // 3. System / Agent Health tool
    if (/agent\s*health|system\s*health|monitoring\s*status|worker\s*status/i.test(lower)) {
      const health = this.monitor.getHealth();
      const sys = this.repo ? await this.repo.getSystemHealth() : null;
      return {
        intent: 'system_health',
        language,
        toolsUsed: ['getAgentHealth'],
        citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
        reply: `Monitor status: **${health.status}** (interval: ${health.intervalMinutes} min, checks: ${health.totalChecks}, backend: ${sys?.databaseBackend || 'sqlite'}).`,
      };
    }

    // 4. Booking history tool
    if (/did my booking|booking.*confirm|payment status|my bookings|upcoming bookings|బుకింగ్|பதிவு/i.test(lower)) {
      const records = this.history.listBookings();
      const citations = [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }];
      if (records.length === 0) {
        return {
          intent: 'check_booking_status',
          language,
          toolsUsed: ['getBookingHistory'],
          citations,
          reply:
            language === 'te'
              ? 'ఇప్పటివరకు నమోదైన బుకింగ్‌లు లేవు.'
              : language === 'ta'
                ? 'இதுவரை பதிவு செய்யப்பட்ட டிக்கெட்டுகள் இல்லை.'
                : 'You have no recorded bookings yet.',
          suggestedAction: { type: 'view_history' },
        };
      }
      const latest = records[0];
      return {
        intent: 'check_booking_status',
        language,
        toolsUsed: ['getBookingHistory'],
        citations,
        reply: `Latest booking: **${latest.serviceName}** (${latest.darshanOrSevaDate}) — Status: **${latest.status}** (Payment: **${latest.paymentStatus}**)${latest.bookingReference ? `, Ref: \`${latest.bookingReference}\`` : ''}.`,
        suggestedAction: { type: 'view_history' },
      };
    }

    // 5. Latest announcements / upcoming releases
    if (/all upcoming|latest.*announcement|show.*upcoming|list.*releases|రాబోయే|வரவிருக்கும்/i.test(lower)) {
      const upcoming = allReleases.slice(0, 6);
      const citations = [
        { title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' },
        { title: 'TTD Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' },
      ];
      const lines = upcoming.map(
        (r) =>
          `• **${r.serviceName}** (${r.bookingMonth}) — ${r.releaseDate ? `${r.releaseDate} at ${r.releaseTime || 'TBD'} IST` : 'Pending verification'} [${r.confirmationStatus}]`
      );
      return {
        intent: 'list_upcoming',
        language,
        toolsUsed: ['getLatestAnnouncements', 'getReleaseCalendar'],
        citations,
        reply: upcoming.length > 0 ? `Tracked TTD releases:\n\n${lines.join('\n')}` : 'No official announcements available yet.',
        matchedReleases: upcoming,
        suggestedAction: { type: 'view_calendar' },
      };
    }

    // 6. Prepare booking (ask clarification if ambiguous!)
    if (/prepare\s+.*booking|prepare\s+for|start\s+booking|బుక్|முன்பதிவு/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      if (!classified) {
        return {
          intent: 'clarify_booking',
          language,
          toolsUsed: ['getTTDServices'],
          citations: [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
          needsClarification: true,
          clarificationOptions: ['₹300 Special Entry Darshan', 'Suprabhatam', 'Kalyanotsavam', 'Srivari Seva'],
          reply: 'Which specific Darshan or Seva would you like to prepare for? (I never substitute a service without your confirmation.)',
        };
      }
      const dateMatch = q.match(/(?:on\s+)?([A-Za-z]+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i);
      const targetDate = dateMatch?.[1] || defaultProfile?.preferredDates?.[0] || 'Select on TTD portal';
      const pilgrims = defaultProfile?.pilgrimCount ?? 2;
      const release = allReleases.find((r) => r.serviceId === classified.serviceId);

      return {
        intent: 'prepare_booking',
        language,
        toolsUsed: ['prepareBooking', 'validateBookingPreparation'],
        citations: [{ title: 'TTD Official Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
        reply: `Preparation ready for **${classified.serviceName}** (Date: **${targetDate}**, Pilgrims: **${pilgrims}**). You will complete TTD login (OTP/CAPTCHA) and payment directly.`,
        suggestedAction: {
          type: 'open_booking_assistant',
          serviceId: classified.serviceId,
          releaseId: release?.id,
          preferredDate: targetDate,
        },
      };
    }

    // 7. Cancel or create reminder
    if (/cancel\s+reminder/i.test(lower)) {
      const pending = this.notifications.listNotifications(20).find((n) => n.actionStatus === 'pending');
      if (pending) {
        this.notifications.handleAction(pending.id, 'skip');
        return {
          intent: 'cancel_reminder',
          language,
          toolsUsed: ['cancelReminder'],
          citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
          reply: `Cancelled reminder: **${pending.title}**.`,
        };
      }
      return {
        intent: 'cancel_reminder',
        language,
        toolsUsed: ['cancelReminder'],
        citations: [],
        reply: 'No pending reminders to cancel.',
      };
    }

    if (/remind\s+me|notify\s+me|monitor\s+.*quota|గుర్తు|நினைவூட்டு/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      const target = classified ? allReleases.find((r) => r.serviceId === classified.serviceId) : null;
      if (!target) {
        return {
          intent: 'clarify_reminder',
          language,
          toolsUsed: ['getTTDServices'],
          citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
          needsClarification: true,
          reply: 'Which specific TTD service release should I monitor and remind you about?',
        };
      }
      if (!target.releaseTimestampIst) {
        return {
          intent: 'set_reminder',
          language,
          toolsUsed: ['monitorSevaRelease'],
          citations: [{ title: target.sourceName, url: target.sourceUrl }],
          reply: `Official release date/time for **${target.serviceName}** is not yet confirmed. I will not invent a date—once an official announcement is detected, I will notify you.`,
          matchedReleases: [target],
        };
      }
      const created = this.notifications.scheduleRemindersForRelease(target, defaultProfile);
      return {
        intent: 'set_reminder',
        language,
        toolsUsed: ['monitorSevaRelease', 'createReminder'],
        citations: [{ title: target.sourceName, url: target.sourceUrl }],
        reply: `Reminders active for **${target.serviceName}** (${target.releaseDate} at ${target.releaseTime} IST — ${target.confirmationStatus}). ${created.length} new reminder(s) created.`,
        matchedReleases: [target],
      };
    }

    // 8. Knowledge base lookup
    const kbMatches = TTD_KNOWLEDGE_BASE.filter((art) =>
      art.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    );
    if (kbMatches.length > 0 && !/release|opens|quota|విడుదల|வெளியீடு/i.test(lower)) {
      const top = kbMatches[0];
      return {
        intent: 'knowledge_query',
        language,
        toolsUsed: ['getTTDKnowledge'],
        citations: [top.officialCitation],
        reply: `**${top.title}**\n${top.summary}\n\n${top.details.map((d) => `• ${d}`).join('\n')}`,
        suggestedAction: { type: 'view_knowledge' },
      };
    }

    // 9. Specific service release lookup
    const classified = ttdServiceClassifier.classify(q);
    if (classified) {
      const matches = allReleases.filter((r) => r.serviceId === classified.serviceId);
      if (matches.length > 0) {
        const top = matches[0];
        return {
          intent: 'find_release',
          language,
          toolsUsed: ['getReleaseCalendar'],
          citations: [{ title: top.sourceName, url: top.sourceUrl }],
          reply: `**${top.serviceName}** (${top.bookingMonth}):\n• Release: **${top.releaseDate ? `${top.releaseDate} at ${top.releaseTime || 'TBD'} IST` : 'Official date unavailable'}**\n• Status: **${top.confirmationStatus}**\n• Source: ${top.sourceName}`,
          matchedReleases: matches,
          suggestedAction: {
            type: 'open_booking_assistant',
            serviceId: top.serviceId,
            releaseId: top.id,
          },
        };
      }
      return {
        intent: 'find_release',
        language,
        toolsUsed: ['getReleaseCalendar'],
        citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
        reply: `Official release information for **${classified.serviceName}** is currently unavailable.`,
      };
    }

    // Optional OpenAI fallback for open-ended natural language when configured
    if (config.openaiApiKey) {
      try {
        const resp = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.openaiApiKey}`,
          },
          body: JSON.stringify({
            model: config.openaiModel,
            temperature: 0.2,
            messages: [
              {
                role: 'system',
                content:
                  'You are a personal TTD Seva Companion assistant. Answer concisely in the user language (English, Telugu, or Tamil). Never invent TTD release dates or bypass TTD login/OTP/CAPTCHA/payment.',
              },
              { role: 'user', content: q },
            ],
          }),
        });
        if (resp.ok) {
          const data = (await resp.json()) as { choices?: Array<{ message?: { content?: string } }> };
          const text = data.choices?.[0]?.message?.content;
          if (text) {
            return {
              intent: 'llm_response',
              language,
              toolsUsed: ['getTTDKnowledge'],
              citations: [{ title: 'Tirumala Tirupati Devasthanams', url: 'https://www.tirumala.org/' }],
              reply: text,
            };
          }
        }
      } catch {
        // graceful fallback below
      }
    }

    return {
      intent: 'general',
      language,
      toolsUsed: [],
      citations: [
        { title: 'Tirumala Tirupati Devasthanams', url: 'https://www.tirumala.org/' },
        { title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' },
      ],
      reply:
        language === 'te'
          ? 'నేను మీ వ్యక్తిగత TTD సహాయకుడిని. దర్శనం/సేవ విడుదల తేదీలు, రిమైండర్లు మరియు బుకింగ్ తయారీలో సహాయపడగలను.'
          : language === 'ta'
            ? 'நான் உங்கள் தனிப்பட்ட TTD உதவியாளர். தரிசனம்/சேவை வெளியீட்டு தேதிகள், நினைவூட்டல்கள் மற்றும் முன்பதிவு தயாரிப்பில் உதவ முடியும்.'
            : 'I am your personal TTD Seva Companion. Ask me to check release schedules, remember your preferred sevas, prepare a booking, or explain TTD rules (in English, Telugu, or Tamil).',
    };
  }
}
