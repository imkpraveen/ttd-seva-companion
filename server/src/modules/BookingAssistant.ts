import crypto from 'node:crypto';
import { config } from '../config/env.js';
import { DataRepository } from '../db/repository.js';
import { BookingProfile, BookingRecord } from '../types/domain.js';
import { logger } from '../utils/logger.js';
import { nowIstIso } from '../utils/timezone.js';
import { BookingHistoryManager } from './BookingHistoryManager.js';

export type GuidedStepState =
  | 'DRAFT'
  | 'PREPARING'
  | 'READY'
  | 'AWAITING_USER'
  | 'IN_PROGRESS'
  | 'CONFIRMED'
  | 'FAILED'
  | 'CANCELLED';

export interface GuidedBookingSession {
  sessionId: string;
  ownerId: string;
  ttdAccountId?: string | null;
  ttdAccountName?: string | null;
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
  private browsers = new Map<string, { browser: { close: () => Promise<void> } }>();

  constructor(
    private readonly history: BookingHistoryManager,
    private readonly repo?: DataRepository
  ) {}

  async listSessions(ownerId: string = 'local-dev-owner'): Promise<GuidedBookingSession[]> {
    if (!this.repo) return [];
    return this.repo.listBookingSessions<GuidedBookingSession>(ownerId);
  }

  async getSession(sessionId: string): Promise<GuidedBookingSession | null> {
    if (!this.repo) return null;
    return this.repo.getBookingSession<GuidedBookingSession>(sessionId);
  }

  async startGuidedSession(input: {
    ownerId?: string;
    ttdAccountId?: string | null;
    ttdAccountName?: string | null;
    releaseId?: string;
    serviceId: string;
    serviceName: string;
    officialUrl: string;
    profile?: BookingProfile | null;
    preferredDate?: string;
    pilgrimCount?: number;
    launchBrowser?: boolean;
  }): Promise<{ session: GuidedBookingSession; booking: BookingRecord }> {
    const ownerId = input.ownerId || 'local-dev-owner';
    const preferredDate = input.preferredDate || input.profile?.preferredDates?.[0] || 'Select on TTD portal';
    const preferredTimeSlot = input.profile?.preferredTimeSlots?.[0] || 'Morning (09:00 - 11:00 IST)';
    const pilgrimCount = Math.max(1, Math.min(10, input.pilgrimCount ?? input.profile?.pilgrimCount ?? 2));
    const reportingLocation = input.profile?.preferredReportingLocation || 'Tirumala / ATC';

    const booking = this.history.createBooking({
      ttdAccountId: input.ttdAccountId || null,
      ttdAccountName: input.ttdAccountName || null,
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
      ownerId,
      ttdAccountId: input.ttdAccountId || null,
      ttdAccountName: input.ttdAccountName || null,
      bookingRecordId: booking.id,
      serviceId: input.serviceId,
      serviceName: input.serviceName,
      officialUrl: input.officialUrl || 'https://ttdevasthanams.ap.gov.in/',
      preferredDate,
      preferredTimeSlot,
      pilgrimCount,
      reportingLocation,
      state: 'AWAITING_USER',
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
        const { chromium } = await import('playwright');
        const browser = await chromium.launch({ headless: config.playwrightHeadless });
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(session.officialUrl, { waitUntil: 'domcontentloaded', timeout: 15000 });

        const content = await page.content();
        const hasBotGate = /captcha|cloudflare|verify you are human/i.test(content);

        this.browsers.set(session.sessionId, { browser });
        session.mode = hasBotGate ? 'manual_guided' : 'playwright';
        session.checklist[0].completed = true;
        if (hasBotGate) {
          session.state = 'AWAITING_USER';
          session.manualReason =
            'TTD portal presented a CAPTCHA or verification check. Switched gracefully to guided manual workflow.';
        }
      } catch (err) {
        logger.warn('Playwright launch unavailable; using guided manual workflow', {
          error: err instanceof Error ? err.message : String(err),
        });
        session.mode = 'manual_guided';
        session.state = 'READY';
        session.manualReason =
          'Interactive browser automation is unavailable in cloud mode; open the official TTD URL in your browser and follow the guided steps.';
      }
    }

    if (this.repo) {
      await this.repo.saveBookingSession(
        session.sessionId,
        ownerId,
        booking.id,
        session.state,
        session,
        now
      );
    }

    return { session, booking };
  }

  async advanceStep(
    sessionId: string,
    action: 'mark_auth_done' | 'mark_slot_selected' | 'approve_summary' | 'mark_payment_opened' | 'confirm' | 'fail' | 'close'
  ): Promise<GuidedBookingSession | null> {
    const session = await this.getSession(sessionId);
    if (!session) return null;

    if (action === 'mark_auth_done') {
      session.checklist[0].completed = true;
      session.checklist[1].completed = true;
      session.state = 'IN_PROGRESS';
    } else if (action === 'mark_slot_selected') {
      session.checklist[2].completed = true;
      session.state = 'AWAITING_USER';
    } else if (action === 'approve_summary') {
      session.checklist[3].completed = true;
      session.state = 'AWAITING_USER';
      this.history.updateConfirmation(session.bookingRecordId, {
        status: 'awaiting_payment',
        paymentStatus: 'pending_verification',
      });
    } else if (action === 'mark_payment_opened') {
      // Never assume confirmed merely because payment page was opened!
      session.state = 'AWAITING_USER';
      this.history.updateConfirmation(session.bookingRecordId, {
        status: 'awaiting_payment',
        paymentStatus: 'pending_verification',
        confirmationNotes: 'Payment page opened; awaiting explicit user payment verification and booking reference.',
      });
    } else if (action === 'confirm') {
      session.checklist[4].completed = true;
      session.state = 'CONFIRMED';
    } else if (action === 'fail') {
      session.state = 'FAILED';
    } else if (action === 'close') {
      if (session.state !== 'CONFIRMED' && session.state !== 'FAILED') {
        session.state = 'CANCELLED';
      }
      const active = this.browsers.get(sessionId);
      if (active) {
        active.browser.close().catch(() => undefined);
        this.browsers.delete(sessionId);
      }
    }

    session.updatedAt = nowIstIso();
    if (this.repo) {
      await this.repo.saveBookingSession(
        session.sessionId,
        session.ownerId,
        session.bookingRecordId,
        session.state,
        session,
        session.updatedAt
      );
    }
    return session;
  }
}
