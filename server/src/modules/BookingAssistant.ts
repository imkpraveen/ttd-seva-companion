import crypto from 'node:crypto';
import { chromium, Browser, Page } from 'playwright';
import { config } from '../config/env.js';
import { BookingProfile, BookingRecord } from '../types/domain.js';
import { logger } from '../utils/logger.js';
import { nowIstIso } from '../utils/timezone.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';

export type GuidedStepState =
  | 'prepared'
  | 'awaiting_user_auth'
  | 'selecting_date_slot'
  | 'awaiting_final_approval'
  | 'awaiting_manual_payment'
  | 'manual_fallback'
  | 'completed'
  | 'closed';

export interface GuidedBookingSession {
  sessionId: string;
  bookingRecordId: string;
  serviceId: string;
  serviceName: string;
  officialUrl: string;
  preferredDate: string;
  preferredTimeSlot: string;
  pilgrimCount: number;
  reportingLocation: string;
  state: GuidedStepState;
  mode: 'playwright' | 'manual_guided';
  requiresManualAction: boolean;
  manualReason?: string;
  checklist: Array<{ step: string; completed: boolean; note: string }>;
  createdAt: string;
  updatedAt: string;
}

export class BookingAssistant {
  private sessions = new Map<string, GuidedBookingSession>();
  private browsers = new Map<string, { browser: Browser; page: Page }>();

  constructor(private readonly history: BookingHistoryManager) {}

  listSessions(): GuidedBookingSession[] {
    return Array.from(this.sessions.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getSession(sessionId: string): GuidedBookingSession | null {
    return this.sessions.get(sessionId) || null;
  }

  async startGuidedSession(input: {
    releaseId?: string;
    serviceId: string;
    serviceName: string;
    officialUrl: string;
    profile?: BookingProfile | null;
    preferredDate?: string;
    launchBrowser?: boolean;
  }): Promise<{ session: GuidedBookingSession; booking: BookingRecord }> {
    const preferredDate = input.preferredDate || input.profile?.preferredDates?.[0] || 'Select on TTD portal';
    const preferredTimeSlot = input.profile?.preferredTimeSlots?.[0] || 'Morning (09:00 - 11:00 IST)';
    const pilgrimCount = input.profile?.pilgrimCount ?? 2;
    const reportingLocation = input.profile?.preferredReportingLocation || 'Tirumala / ATC';

    const booking = this.history.createBooking({
      releaseId: input.releaseId || null,
      profileId: input.profile?.id || null,
      serviceId: input.serviceId,
      serviceName: input.serviceName,
      darshanOrSevaDate: preferredDate,
      reportingTime: preferredTimeSlot,
      reportingLocation,
      pilgrimCount,
      officialUrl: input.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      status: 'in_progress',
      paymentStatus: 'unpaid',
    });

    const now = nowIstIso();
    const session: GuidedBookingSession = {
      sessionId: crypto.randomUUID(),
      bookingRecordId: booking.id,
      serviceId: input.serviceId,
      serviceName: input.serviceName,
      officialUrl: input.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      preferredDate,
      preferredTimeSlot,
      pilgrimCount,
      reportingLocation,
      state: 'awaiting_user_auth',
      mode: 'manual_guided',
      requiresManualAction: true,
      manualReason: 'Authenticate directly on the official TTD portal (OTP / CAPTCHA must always be completed by you).',
      checklist: [
        { step: '1. Open official TTD booking portal', completed: false, note: 'Navigate to ttdevasthanams.ap.gov.in' },
        { step: '2. Sign in directly with TTD (OTP / CAPTCHA)', completed: false, note: 'Never automated or bypassed' },
        { step: `3. Select ${input.serviceName} & date (${preferredDate})`, completed: false, note: `Target ${pilgrimCount} pilgrim(s)` },
        { step: '4. Review booking summary & approve submission', completed: false, note: 'Pauses for your explicit approval' },
        { step: '5. Complete payment & record booking reference', completed: false, note: 'Payment always stays under your control' },
      ],
      createdAt: now,
      updatedAt: now,
    };

    if (input.launchBrowser) {
      try {
        const browser = await chromium.launch({ headless: config.playwrightHeadless });
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(session.officialUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });

        // Check for anti-bot / CAPTCHA gates without ever attempting to bypass them
        const content = await page.content();
        const hasBotGate = /captcha|cloudflare|verify you are human/i.test(content);

        this.browsers.set(session.sessionId, { browser, page });
        session.mode = hasBotGate ? 'manual_guided' : 'playwright';
        session.checklist[0].completed = true;
        if (hasBotGate) {
          session.state = 'manual_fallback';
          session.manualReason =
            'TTD portal presented a CAPTCHA or verification check. Switched gracefully to guided manual workflow.';
        }
      } catch (err) {
        logger.warn('Playwright launch unavailable; using guided manual workflow', {
          error: err instanceof Error ? err.message : String(err),
        });
        session.mode = 'manual_guided';
        session.state = 'manual_fallback';
        session.manualReason =
          'Interactive browser automation is unavailable in this environment; open the official TTD URL directly in your browser and follow the guided steps.';
      }
    }

    this.sessions.set(session.sessionId, session);
    return { session, booking };
  }

  advanceStep(
    sessionId: string,
    action: 'mark_auth_done' | 'mark_slot_selected' | 'approve_summary' | 'mark_payment_opened' | 'close'
  ): GuidedBookingSession | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;

    if (action === 'mark_auth_done') {
      session.checklist[0].completed = true;
      session.checklist[1].completed = true;
      session.state = 'selecting_date_slot';
    } else if (action === 'mark_slot_selected') {
      session.checklist[2].completed = true;
      session.state = 'awaiting_final_approval';
    } else if (action === 'approve_summary') {
      session.checklist[3].completed = true;
      session.state = 'awaiting_manual_payment';
      this.history.updateConfirmation(session.bookingRecordId, {
        status: 'awaiting_payment',
        paymentStatus: 'pending_verification',
      });
    } else if (action === 'mark_payment_opened') {
      // Never assume confirmed merely because payment page was opened!
      session.state = 'awaiting_manual_payment';
      this.history.updateConfirmation(session.bookingRecordId, {
        status: 'awaiting_payment',
        paymentStatus: 'pending_verification',
        confirmationNotes: 'Payment page opened; awaiting explicit user payment verification and booking reference.',
      });
    } else if (action === 'close') {
      session.state = 'closed';
      const active = this.browsers.get(sessionId);
      if (active) {
        active.browser.close().catch(() => undefined);
        this.browsers.delete(sessionId);
      }
    }

    session.updatedAt = nowIstIso();
    return session;
  }
}
