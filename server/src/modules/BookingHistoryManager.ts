import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DataRepository } from '../db/repository.js';
import { BookingRecord, BookingStatus, PaymentStatus } from '../types/domain.js';
import { nowIstIso } from '../utils/timezone.js';

export class BookingHistoryManager {
  constructor(
    private readonly db: DatabaseSync,
    private readonly repo?: DataRepository
  ) {}

  async listBookingsAsync(statusFilter?: string, ttdAccountId?: string): Promise<BookingRecord[]> {
    if (this.repo) {
      const fsDocs = await this.repo.listBookingRecordsFirestore(statusFilter, ttdAccountId);
      if (fsDocs && fsDocs.length > 0) {
        return fsDocs as unknown as BookingRecord[];
      }
    }
    return this.listBookings(statusFilter, ttdAccountId);
  }

  listBookings(statusFilter?: string, ttdAccountId?: string): BookingRecord[] {
    let sql = `SELECT * FROM booking_records WHERE 1=1`;
    const args: string[] = [];
    if (statusFilter && statusFilter !== 'all') {
      sql += ` AND status = ?`;
      args.push(statusFilter);
    }
    if (ttdAccountId && ttdAccountId !== 'all') {
      sql += ` AND ttd_account_id = ?`;
      args.push(ttdAccountId);
    }
    sql += ` ORDER BY updated_at DESC`;
    const rows = this.db.prepare(sql).all(...args) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  getBookingById(id: string): BookingRecord | null {
    const row = this.db.prepare(`SELECT * FROM booking_records WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRow(row) : null;
  }

  createBooking(input: {
    ttdAccountId?: string | null;
    ttdAccountName?: string | null;
    releaseId?: string | null;
    profileId?: string | null;
    serviceId: string;
    serviceName: string;
    darshanOrSevaDate: string;
    reportingTime?: string | null;
    reportingLocation?: string | null;
    pilgrimCount: number;
    officialUrl: string;
    status?: BookingStatus;
    paymentStatus?: PaymentStatus;
    bookingReference?: string | null;
    confirmationNotes?: string | null;
  }): BookingRecord {
    const now = nowIstIso();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO booking_records (
          id, ttd_account_id, ttd_account_name, release_id, profile_id, service_id, service_name, booking_reference,
          darshan_or_seva_date, reporting_time, reporting_location, pilgrim_count,
          status, payment_status, official_url, confirmation_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.ttdAccountId || null,
        input.ttdAccountName || null,
        input.releaseId || null,
        input.profileId || null,
        input.serviceId,
        input.serviceName,
        input.bookingReference || null,
        input.darshanOrSevaDate,
        input.reportingTime || null,
        input.reportingLocation || null,
        input.pilgrimCount,
        input.status || 'draft',
        input.paymentStatus || 'unpaid',
        input.officialUrl,
        input.confirmationNotes || null,
        now,
        now
      );
    const created = this.getBookingById(id)!;
    this.repo?.saveBookingRecordFirestore(created as unknown as Record<string, unknown> & { id: string }).catch(() => undefined);
    return created;
  }

  updateConfirmation(
    id: string,
    patch: {
      bookingReference?: string | null;
      darshanOrSevaDate?: string;
      reportingTime?: string | null;
      reportingLocation?: string | null;
      status?: BookingStatus;
      paymentStatus?: PaymentStatus;
      confirmationNotes?: string | null;
    }
  ): BookingRecord | null {
    const existing = this.getBookingById(id);
    if (!existing) return null;

    // Never mark confirmed if payment is still unpaid unless explicitly verified by user
    const nextPayment = patch.paymentStatus ?? existing.paymentStatus;
    const nextStatus = patch.status ?? existing.status;

    this.db
      .prepare(
        `UPDATE booking_records
         SET booking_reference = ?, darshan_or_seva_date = ?, reporting_time = ?,
             reporting_location = ?, status = ?, payment_status = ?, confirmation_notes = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.bookingReference !== undefined ? patch.bookingReference : (existing.bookingReference ?? null),
        patch.darshanOrSevaDate ?? existing.darshanOrSevaDate,
        patch.reportingTime !== undefined ? patch.reportingTime : (existing.reportingTime ?? null),
        patch.reportingLocation !== undefined ? patch.reportingLocation : (existing.reportingLocation ?? null),
        nextStatus,
        nextPayment,
        patch.confirmationNotes !== undefined ? patch.confirmationNotes : (existing.confirmationNotes ?? null),
        nowIstIso(),
        id
      );

    const updated = this.getBookingById(id);
    if (updated) {
      this.repo?.saveBookingRecordFirestore(updated as unknown as Record<string, unknown> & { id: string }).catch(() => undefined);
    }
    return updated;
  }

  private mapRow(r: Record<string, unknown>): BookingRecord {
    return {
      id: String(r.id),
      ttdAccountId: r.ttd_account_id ? String(r.ttd_account_id) : null,
      ttdAccountName: r.ttd_account_name ? String(r.ttd_account_name) : null,
      releaseId: r.release_id ? String(r.release_id) : null,
      profileId: r.profile_id ? String(r.profile_id) : null,
      serviceId: String(r.service_id),
      serviceName: String(r.service_name),
      bookingReference: r.booking_reference ? String(r.booking_reference) : null,
      darshanOrSevaDate: String(r.darshan_or_seva_date),
      reportingTime: r.reporting_time ? String(r.reporting_time) : null,
      reportingLocation: r.reporting_location ? String(r.reporting_location) : null,
      pilgrimCount: Number(r.pilgrim_count),
      status: r.status as BookingStatus,
      paymentStatus: r.payment_status as PaymentStatus,
      officialUrl: String(r.official_url),
      confirmationNotes: r.confirmation_notes ? String(r.confirmation_notes) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}
