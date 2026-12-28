import { AnnouncementMonitor } from './AnnouncementMonitor.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';
import { NotificationManager } from './NotificationManager.js';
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
  intent:
    | 'find_release'
    | 'set_reminder'
    | 'check_month_status'
    | 'prepare_booking'
    | 'list_upcoming'
    | 'check_booking_status'
    | 'knowledge_query'
    | 'general';
  toolsUsed: string[];
  citations: Citation[];
  suggestedAction?: {
    type: 'open_booking_assistant' | 'create_reminder' | 'view_calendar' | 'view_history' | 'view_knowledge';
    serviceId?: string;
    releaseId?: string;
    preferredDate?: string;
  };
  matchedReleases?: unknown[];
}

export class AgentService {
  constructor(
    private readonly monitor: AnnouncementMonitor,
    private readonly preferences: UserPreferenceManager,
    private readonly notifications: NotificationManager,
    private readonly history: BookingHistoryManager
  ) {}

  detectLanguage(text: string): 'en' | 'te' | 'ta' {
    if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
    if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
    return 'en';
  }

  async handleQuery(query: string): Promise<AgentResponse> {
    const q = query.trim();
    const lower = q.toLowerCase();
    const language = this.detectLanguage(q);
    const defaultProfile = this.preferences.getDefaultProfile();
    const allReleases = this.monitor.listAnnouncements();

    // Tool 1: Booking confirmation status
    if (/did my booking|booking.*confirm|payment status|my bookings|బుకింగ్|பதிவு/i.test(lower)) {
      const records = this.history.listBookings();
      const citations = [{ title: 'TTD Online Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }];
      if (records.length === 0) {
        return {
          intent: 'check_booking_status',
          language,
          toolsUsed: ['getBookingStatus'],
          citations,
          reply:
            language === 'te'
              ? 'ఇప్పటివరకు నమోదైన బుకింగ్‌లు లేవు. బుకింగ్ ప్రిపరేషన్ ద్వారా టికెట్ రిఫరెన్స్ నమోదు చేయండి.'
              : language === 'ta'
                ? 'இதுவரை பதிவு செய்யப்பட்ட டிக்கெட்டுகள் இல்லை. முன்பதிவு வழிகாட்டி மூலம் விவரங்களைப் பதிவு செய்யவும்.'
                : 'No recorded bookings yet. Once you complete a booking on the official TTD portal, record your reference and payment confirmation in Booking History.',
          suggestedAction: { type: 'view_history' },
        };
      }
      const latest = records[0];
      return {
        intent: 'check_booking_status',
        language,
        toolsUsed: ['getBookingStatus'],
        citations,
        reply: `Latest booking: **${latest.serviceName}** for **${latest.darshanOrSevaDate}** — Status: **${latest.status}** (Payment: **${latest.paymentStatus}**)${latest.bookingReference ? `, Reference: \`${latest.bookingReference}\`` : ''}.`,
        suggestedAction: { type: 'view_history' },
      };
    }

    // Tool 2: Upcoming releases
    if (/all upcoming|show.*upcoming|list.*releases|upcoming.*releases|రాబోయే|வரவிருக்கும்/i.test(lower)) {
      const upcoming = allReleases.slice(0, 6);
      const citations = [
        { title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' },
        { title: 'TTD Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' },
      ];
      const lines = upcoming.map(
        (r) =>
          `• **${r.serviceName}** (${r.bookingMonth}) — ${r.releaseDate ? `${r.releaseDate} at ${r.releaseTime || 'TBD'} IST` : 'Date pending verification'} [${r.confirmationStatus}]`
      );
      return {
        intent: 'list_upcoming',
        language,
        toolsUsed: ['searchReleases'],
        citations,
        reply:
          upcoming.length > 0
            ? `Upcoming TTD release windows:\n\n${lines.join('\n')}\n\nNote: Entries marked "tentative" are historical estimates and NOT official TTD confirmations.`
            : 'No official release announcements are currently available. Run a source check to refresh official TTD portals.',
        matchedReleases: upcoming,
        suggestedAction: { type: 'view_calendar' },
      };
    }

    // Tool 3: Prepare booking
    if (/prepare\s+for|start\s+booking|booking\s+prep|బుక్|முன்பதிவு/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      const dateMatch = q.match(/(?:on\s+)?([A-Za-z]+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i);
      const targetDate = dateMatch?.[1] || defaultProfile?.preferredDates?.[0] || 'Select on TTD portal';
      const pilgrims = defaultProfile?.pilgrimCount ?? 2;
      const serviceName = classified?.serviceName || '₹300 Special Entry Darshan';
      const release = allReleases.find((r) => r.serviceId === classified?.serviceId) || allReleases[0];

      return {
        intent: 'prepare_booking',
        language,
        toolsUsed: ['prepareBooking', 'getUserProfile'],
        citations: [{ title: 'TTD Official Booking Portal', url: 'https://ttdevasthanams.ap.gov.in/' }],
        reply: `Prepared booking brief for **${serviceName}** on **${targetDate}** for **${pilgrims} pilgrim(s)**${defaultProfile ? ` (profile: "${defaultProfile.profileName}")` : ''}.\n\nYou will authenticate directly with TTD (OTP/CAPTCHA) and approve final submission & payment yourself.`,
        suggestedAction: {
          type: 'open_booking_assistant',
          serviceId: classified?.serviceId || 'sed-300',
          releaseId: release?.id,
          preferredDate: targetDate,
        },
      };
    }

    // Tool 4: Schedule reminder
    if (/remind\s+me|notify\s+me|గుర్తు|நினைவூட்டு/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      const target = classified
        ? allReleases.find((r) => r.serviceId === classified.serviceId)
        : allReleases[0];

      if (target) {
        if (!target.releaseTimestampIst) {
          return {
            intent: 'set_reminder',
            language,
            toolsUsed: ['searchReleases'],
            citations: [{ title: target.sourceName, url: target.sourceUrl }],
            reply: `Official release date/time for **${target.serviceName}** is not yet confirmed or requires verification. We do not invent dates—please verify the announcement before scheduling timed alerts.`,
            matchedReleases: [target],
          };
        }
        const created = this.notifications.scheduleRemindersForRelease(target, defaultProfile);
        return {
          intent: 'set_reminder',
          language,
          toolsUsed: ['searchReleases', 'scheduleReminder'],
          citations: [{ title: target.sourceName, url: target.sourceUrl }],
          reply: `Reminders scheduled for **${target.serviceName}** (${target.releaseDate} at ${target.releaseTime} IST — ${target.confirmationStatus}). ${created.length > 0 ? `Created ${created.length} reminder(s).` : 'Reminders were already active (no duplicates).'}`,
          matchedReleases: [target],
        };
      }
    }

    // Tool 5: Knowledge Centre / Rules / Travel Planning
    const kbMatches = TTD_KNOWLEDGE_BASE.filter((art) =>
      art.keywords.some((kw) => lower.includes(kw.toLowerCase()))
    );
    if (kbMatches.length > 0 && !/release|quota|ticket.*released|విడుదల|வெளியீடு/i.test(lower)) {
      const top = kbMatches[0];
      return {
        intent: 'knowledge_query',
        language,
        toolsUsed: ['getPilgrimageGuide'],
        citations: [top.officialCitation],
        reply: `**${top.title}**\n${top.summary}\n\n${top.details.map((d) => `• ${d}`).join('\n')}`,
        suggestedAction: { type: 'view_knowledge' },
      };
    }

    // Tool 6: Specific service release lookup
    const classified = ttdServiceClassifier.classify(q);
    if (classified) {
      const matches = allReleases.filter((r) => r.serviceId === classified.serviceId);
      if (matches.length > 0) {
        const top = matches[0];
        const statusNote =
          top.confirmationStatus === 'confirmed'
            ? 'Officially confirmed by TTD'
            : top.confirmationStatus === 'needs_verification'
              ? 'Ambiguous announcement — requires human verification'
              : 'Tentative historical estimate — NOT officially confirmed';
        return {
          intent: 'find_release',
          language,
          toolsUsed: ['searchReleases'],
          citations: [{ title: top.sourceName, url: top.sourceUrl }],
          reply: `**${top.serviceName}** (${top.bookingMonth}):\n• Release: **${top.releaseDate ? `${top.releaseDate} at ${top.releaseTime || 'TBD'} IST` : 'Official date unavailable'}**\n• Status: **${statusNote}**\n• Source: ${top.sourceName}`,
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
        toolsUsed: ['searchReleases'],
        citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
        reply: `Official release information for **${classified.serviceName}** is currently unavailable. Please check the official TTD news portal or trigger a source refresh.`,
      };
    }

    // Tool 7: Month lookup
    const monthMatch = q.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i);
    if (monthMatch) {
      const m = monthMatch[1].toLowerCase();
      const matches = allReleases.filter((r) => r.bookingMonth.toLowerCase().includes(m));
      if (matches.length > 0) {
        const lines = matches.map(
          (r) => `• **${r.serviceName}**: ${r.releaseDate || 'TBD'} ${r.releaseTime || ''} IST (${r.confirmationStatus})`
        );
        return {
          intent: 'check_month_status',
          language,
          toolsUsed: ['searchReleases'],
          citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
          reply: `Release status for **${monthMatch[1]}**:\n\n${lines.join('\n')}`,
          matchedReleases: matches,
        };
      }
      return {
        intent: 'check_month_status',
        language,
        toolsUsed: ['searchReleases'],
        citations: [{ title: 'TTD Official News Portal', url: 'https://news.tirumala.org/' }],
        reply: `No official TTD confirmation is available yet for **${monthMatch[1]}**.`,
      };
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
          ? 'నేను TTD దర్శనం, సేవా విడుదల తేదీలు, రిమైండర్లు, వసతి మరియు ప్రయాణ మార్గదర్శకంలో సహాయపడగలను.'
          : language === 'ta'
            ? 'TTD தரிசனம், சேவை வெளியீட்டு தேதிகள், நினைவூட்டல்கள் மற்றும் பயணத் திட்டமிடலில் நான் உதவ முடியும்.'
            : 'I can help with TTD Darshan & Seva release tracking, reminders, booking preparation, dress code/rules, and Tirumala travel planning (in English, Telugu, or Tamil).',
    };
  }
}
