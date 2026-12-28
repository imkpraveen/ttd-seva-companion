import { AnnouncementMonitor } from './AnnouncementMonitor.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';
import { NotificationManager } from './NotificationManager.js';
import { ttdServiceClassifier } from './TTDServiceClassifier.js';
import { UserPreferenceManager } from './UserPreferenceManager.js';

export interface AgentResponse {
  reply: string;
  intent:
    | 'find_release'
    | 'set_reminder'
    | 'check_month_status'
    | 'prepare_booking'
    | 'list_upcoming'
    | 'check_booking_status'
    | 'general';
  suggestedAction?: {
    type: 'open_booking_assistant' | 'create_reminder' | 'view_calendar' | 'view_history';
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

  async handleQuery(query: string): Promise<AgentResponse> {
    const q = query.trim();
    const lower = q.toLowerCase();
    const defaultProfile = this.preferences.getDefaultProfile();
    const allReleases = this.monitor.listAnnouncements();

    // 1. Booking confirmation check: "Did my booking get confirmed?"
    if (/did my booking|booking.*confirm|payment status|my bookings/i.test(lower)) {
      const records = this.history.listBookings();
      if (records.length === 0) {
        return {
          intent: 'check_booking_status',
          reply: 'You have no recorded bookings yet. Once you complete a booking through the Guided Booking Assistant, you can record and verify its confirmation and payment status here.',
          suggestedAction: { type: 'view_history' },
        };
      }
      const latest = records[0];
      return {
        intent: 'check_booking_status',
        reply: `Latest booking: **${latest.serviceName}** for **${latest.darshanOrSevaDate}** — Status: **${latest.status}** (Payment: **${latest.paymentStatus}**)${latest.bookingReference ? `, Reference: \`${latest.bookingReference}\`` : ''}.`,
        suggestedAction: { type: 'view_history' },
      };
    }

    // 2. Show all upcoming TTD booking releases
    if (/all upcoming|show.*upcoming|list.*releases|upcoming.*releases/i.test(lower)) {
      const upcoming = allReleases.slice(0, 6);
      const lines = upcoming.map(
        (r) =>
          `• **${r.serviceName}** (${r.bookingMonth}) — ${r.releaseDate} at ${r.releaseTime} IST [${r.confirmationStatus === 'confirmed' ? 'Confirmed' : 'Tentative'}]`
      );
      return {
        intent: 'list_upcoming',
        reply:
          upcoming.length > 0
            ? `Here are the upcoming TTD release windows:\n\n${lines.join('\n')}`
            : 'No upcoming releases tracked yet. Run a source check to refresh official TTD announcements.',
        matchedReleases: upcoming,
        suggestedAction: { type: 'view_calendar' },
      };
    }

    // 3. Prepare for booking: "Prepare for ₹300 Special Entry Darshan on February 15"
    if (/prepare\s+for|book|start\s+booking/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      const dateMatch = q.match(/(?:on\s+)?([A-Za-z]+\s+\d{1,2}|\d{4}-\d{2}-\d{2})/i);
      const targetDate = dateMatch?.[1] || defaultProfile?.preferredDates?.[0] || 'your preferred date';
      const pilgrims = defaultProfile?.pilgrimCount ?? 2;
      const serviceName = classified?.serviceName || '₹300 Special Entry Darshan';
      const release = allReleases.find((r) => r.serviceId === classified?.serviceId) || allReleases[0];

      return {
        intent: 'prepare_booking',
        reply: `Prepared booking brief for **${serviceName}** on **${targetDate}** for **${pilgrims} pilgrim(s)**${defaultProfile ? ` (using profile "${defaultProfile.profileName}")` : ''}.\n\nClick **Launch Booking Assistant** to open the official TTD portal, authenticate directly, and review your summary before final submission.`,
        suggestedAction: {
          type: 'open_booking_assistant',
          serviceId: classified?.serviceId || 'sed-300',
          releaseId: release?.id,
          preferredDate: targetDate,
        },
      };
    }

    // 4. Remind / Notify requests
    if (/remind\s+me|notify\s+me/i.test(lower)) {
      const classified = ttdServiceClassifier.classify(q);
      const target = classified
        ? allReleases.find((r) => r.serviceId === classified.serviceId)
        : allReleases[0];

      if (target) {
        const created = this.notifications.scheduleRemindersForRelease(target, defaultProfile);
        return {
          intent: 'set_reminder',
          reply: `Reminders scheduled for **${target.serviceName}** (${target.releaseDate} at ${target.releaseTime} IST — ${target.confirmationStatus}). ${created.length > 0 ? `Created ${created.length} new reminder(s) (1 day before, 30 min before, and release live).` : 'Reminders were already active (no duplicates created).'}`,
          matchedReleases: [target],
        };
      }
    }

    // 5. Check whether specific month/service has been released
    const classified = ttdServiceClassifier.classify(q);
    if (classified) {
      const matches = allReleases.filter((r) => r.serviceId === classified.serviceId);
      if (matches.length > 0) {
        const top = matches[0];
        const statusNote =
          top.confirmationStatus === 'confirmed'
            ? 'Officially confirmed by TTD'
            : 'Tentative (predicted from historical pattern; not yet officially confirmed)';
        return {
          intent: 'find_release',
          reply: `**${top.serviceName}** (${top.bookingMonth}):\n• Release: **${top.releaseDate} at ${top.releaseTime} IST**\n• Status: **${statusNote}**\n• Source: ${top.sourceName}`,
          matchedReleases: matches,
          suggestedAction: {
            type: 'open_booking_assistant',
            serviceId: top.serviceId,
            releaseId: top.id,
          },
        };
      }
    }

    // 6. Month check fallback
    const monthMatch = q.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i);
    if (monthMatch) {
      const m = monthMatch[1].toLowerCase();
      const matches = allReleases.filter((r) => r.bookingMonth.toLowerCase().includes(m));
      if (matches.length > 0) {
        const lines = matches.map(
          (r) => `• **${r.serviceName}**: ${r.releaseDate} ${r.releaseTime} IST (${r.confirmationStatus})`
        );
        return {
          intent: 'check_month_status',
          reply: `Release status for **${monthMatch[1]}**:\n\n${lines.join('\n')}`,
          matchedReleases: matches,
        };
      }
      return {
        intent: 'check_month_status',
        reply: `No confirmed or tentative announcements found yet for **${monthMatch[1]}**. The monitor checks official TTD portals every ${this.monitor.getHealth().intervalMinutes} minutes.`,
      };
    }

    return {
      intent: 'general',
      reply: `I can help you track TTD Darshan & Seva releases, schedule 1-day and 30-minute reminders, prepare booking profiles, and guide you on the official TTD portal. Try asking:\n• "Find the next Srivari Seva release."\n• "Show all upcoming TTD booking releases."\n• "Prepare for ₹300 Special Entry Darshan on February 15."`,
    };
  }
}
