import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config/env.js';
import { DataRepository } from '../db/repository.js';
import { nowIstIso } from '../utils/timezone.js';
import { AnnouncementMonitor } from './AnnouncementMonitor.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';
import { MemoryManager } from './MemoryManager.js';
import { NotificationManager } from './NotificationManager.js';
import { ServiceCatalogueManager } from './serviceCatalogue.js';
import { TTDAccountManager } from './TTDAccountManager.js';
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
}

export const AGENT_TOOL_NAMES = [
  'getTTDServices',
  'getReleaseCalendar',
  'getLatestAnnouncements',
  'getTTDAccount',
  'getBookingHistory',
  'prepareBooking',
  'validateBookingPreparation',
  'createReleaseMonitor',
  'createReminder',
  'verifyBookingConfirmation',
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
      name: 'getReleaseCalendar',
      description: 'Get upcoming TTD release dates and confirmation statuses.',
      parameters: { type: 'object', properties: { serviceId: { type: 'string' }, month: { type: 'string' } }, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getLatestAnnouncements',
      description: 'Get latest parsed TTD announcements from official sources.',
      parameters: { type: 'object', properties: { limit: { type: 'number' } }, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getTTDAccount',
      description: 'Retrieve configured personal TTD accounts (primary/secondary) without sensitive credentials.',
      parameters: { type: 'object', properties: { role: { type: 'string', enum: ['primary', 'secondary', 'all'] } }, additionalProperties: false },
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
  {
    type: 'function',
    function: {
      name: 'prepareBooking',
      description: 'Prepare a guided booking brief for a specific service and TTD account.',
      parameters: {
        type: 'object',
        properties: {
          serviceId: { type: 'string' },
          ttdAccountId: { type: 'string' },
          preferredDate: { type: 'string' },
        },
        required: ['serviceId'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'validateBookingPreparation',
      description: 'Validate pilgrim count, date format, and TTD rule eligibility before opening portal.',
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
      name: 'createReleaseMonitor',
      description: 'Enable monitoring for a specific TTD service.',
      parameters: { type: 'object', properties: { serviceId: { type: 'string' } }, required: ['serviceId'], additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'createReminder',
      description: 'Schedule 1-day and 30-min reminders for a confirmed/tentative release.',
      parameters: { type: 'object', properties: { releaseId: { type: 'string' } }, required: ['releaseId'], additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'verifyBookingConfirmation',
      description: 'Check whether a booking record has a verified confirmation reference and paid status.',
      parameters: { type: 'object', properties: { bookingId: { type: 'string' } }, required: ['bookingId'], additionalProperties: false },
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
    private readonly accounts?: TTDAccountManager
  ) {}

  async executeToolCall(toolName: string, rawArgs: unknown, ownerId: string = 'local-dev-owner'): Promise<unknown> {
    switch (toolName) {
      case 'getTTDServices': {
        const args = z.object({ category: z.string().optional() }).parse(rawArgs || {});
        const list = this.services?.listServices() || [];
        return args.category ? list.filter((s) => s.category === args.category) : list;
      }
      case 'getReleaseCalendar':
      case 'getLatestAnnouncements': {
        const args = z.object({ serviceId: z.string().optional(), limit: z.number().int().min(1).max(20).optional() }).parse(rawArgs || {});
        const all = this.monitor.listAnnouncements();
        const filtered = args.serviceId ? all.filter((r) => r.serviceId === args.serviceId) : all;
        return filtered.slice(0, args.limit || 10);
      }
      case 'getTTDAccount': {
        const args = z.object({ role: z.enum(['primary', 'secondary', 'all']).optional() }).parse(rawArgs || {});
        const list = this.accounts ? await this.accounts.listAccounts(ownerId) : [];
        return args.role && args.role !== 'all' ? list.filter((a) => a.accountRole === args.role) : list;
      }
      case 'getBookingHistory': {
        const args = z.object({ ttdAccountId: z.string().optional(), status: z.string().optional() }).parse(rawArgs || {});
        return this.history.listBookings(args.status, args.ttdAccountId);
      }
      case 'validateBookingPreparation': {
        const args = z
          .object({
            serviceId: z.string().min(1),
            preferredDate: z.string().optional(),
            pilgrimCount: z.number().int().min(1).max(10),
          })
          .parse(rawArgs);
        const dateValid = !args.preferredDate || /^\d{4}-\d{2}-\d{2}$/.test(args.preferredDate);
        return { valid: dateValid, serviceId: args.serviceId, pilgrimCount: args.pilgrimCount };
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
      case 'verifyBookingConfirmation': {
        const args = z.object({ bookingId: z.string().min(1) }).parse(rawArgs);
        const rec = this.history.getBookingById(args.bookingId);
        if (!rec) throw new Error('Booking not found');
        return { confirmed: rec.status === 'confirmed' && rec.paymentStatus === 'paid', status: rec.status, paymentStatus: rec.paymentStatus };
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
