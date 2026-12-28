import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import * as cheerio from 'cheerio';
import { config } from '../config/env.js';
import { DataRepository } from '../db/repository.js';
import { ReleaseAnnouncement, WorkerHealth } from '../types/domain.js';
import { logger } from '../utils/logger.js';
import { buildIstTimestamp, nowIstIso } from '../utils/timezone.js';
import { releaseDateExtractor } from './ReleaseDateExtractor.js';
import { OFFICIAL_TTD_SOURCES, SourceVerificationManager } from './SourceVerificationManager.js';

export interface MonitorRunResult {
  newAnnouncements: ReleaseAnnouncement[];
  changedAnnouncements: ReleaseAnnouncement[];
  checkedSources: number;
  durationMs: number;
}

export class AnnouncementMonitor {
  private health: WorkerHealth = {
    status: 'idle',
    intervalMinutes: config.monitorIntervalMinutes,
    lastRunAt: null,
    nextRunAt: null,
    lastDurationMs: null,
    consecutiveFailures: 0,
    totalChecks: 0,
  };

  constructor(
    private readonly db: DatabaseSync,
    private readonly sourceManager: SourceVerificationManager,
    private readonly onReleaseEvent?: (event: { type: 'new' | 'changed'; release: ReleaseAnnouncement }) => void,
    private readonly repo?: DataRepository
  ) {
    this.seedBaselineTentativeSchedule();
  }

  getHealth(): WorkerHealth {
    return { ...this.health };
  }

  setNextRunAt(iso: string): void {
    this.health.nextRunAt = iso;
  }

  private seedBaselineTentativeSchedule(): void {
    const countRow = this.db.prepare(`SELECT COUNT(*) as cnt FROM release_announcements`).get() as { cnt: number };
    if (countRow.cnt > 0) return;

    const now = new Date();
    const istNow = nowIstIso();
    const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const yyyy = nextMonthDate.getFullYear();
    const mm = String(nextMonthDate.getMonth() + 1).padStart(2, '0');

    const targetMonthDate = new Date(now.getFullYear(), now.getMonth() + 3, 1);
    const targetMonthLabel = targetMonthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' });

    const tentativeSeeds = [
      {
        serviceId: 'edip-electronic-dip',
        serviceName: 'e-DIP Registration & Results',
        category: 'edip',
        title: `Estimated e-DIP Lucky Dip Registration for ${targetMonthLabel}`,
        rawText: `Tentative schedule based on historical TTD pattern: e-DIP registration for ${targetMonthLabel} Arjitha Sevas (Suprabhatam, Thomala, Archana, Ashtadala) is expected around ${yyyy}-${mm}-18 at 10:00 AM IST.`,
        releaseDate: `${yyyy}-${mm}-18`,
        releaseTime: '10:00',
        registrationDeadline: `${yyyy}-${mm}-20`,
        paymentDeadline: `${yyyy}-${mm}-22`,
      },
      {
        serviceId: 'kalyanotsavam',
        serviceName: 'Kalyanotsavam',
        category: 'arjitha_seva',
        title: `Estimated Arjitha Sevas Release for ${targetMonthLabel}`,
        rawText: `Tentative schedule: Kalyanotsavam, Unjal Seva, Arjitha Brahmotsavam, and Sahasra Deepalankara Seva quota for ${targetMonthLabel} is expected around ${yyyy}-${mm}-21 at 10:00 AM IST.`,
        releaseDate: `${yyyy}-${mm}-21`,
        releaseTime: '10:00',
      },
      {
        serviceId: 'anga-pradakshina',
        serviceName: 'Anga Pradakshina',
        category: 'darshan',
        title: `Estimated Anga Pradakshina Tokens for ${targetMonthLabel}`,
        rawText: `Tentative schedule: Anga Pradakshina tokens for ${targetMonthLabel} are expected around ${yyyy}-${mm}-23 at 10:00 AM IST.`,
        releaseDate: `${yyyy}-${mm}-23`,
        releaseTime: '10:00',
      },
      {
        serviceId: 'sed-300',
        serviceName: '₹300 Special Entry Darshan',
        category: 'darshan',
        title: `Estimated ₹300 Special Entry Darshan Release for ${targetMonthLabel}`,
        rawText: `Tentative schedule: ₹300 Special Entry Darshan quota for ${targetMonthLabel} is expected around ${yyyy}-${mm}-24 at 10:00 AM IST.`,
        releaseDate: `${yyyy}-${mm}-24`,
        releaseTime: '10:00',
      },
      {
        serviceId: 'tirumala-accommodation',
        serviceName: 'Tirumala Accommodation',
        category: 'accommodation',
        title: `Estimated Tirumala & Tirupati Accommodation for ${targetMonthLabel}`,
        rawText: `Tentative schedule: Tirumala and Tirupati room quota for ${targetMonthLabel} is expected around ${yyyy}-${mm}-24 at 3:00 PM IST.`,
        releaseDate: `${yyyy}-${mm}-24`,
        releaseTime: '15:00',
      },
      {
        serviceId: 'srivari-seva',
        serviceName: 'Srivari Seva',
        category: 'voluntary_seva',
        title: `Estimated Srivari Seva Voluntary Quota for ${targetMonthLabel}`,
        rawText: `Tentative schedule: Srivari Seva voluntary service applications for ${targetMonthLabel} are expected around ${yyyy}-${mm}-27 at 10:00 AM IST.`,
        releaseDate: `${yyyy}-${mm}-27`,
        releaseTime: '10:00',
      },
    ];

    for (const seed of tentativeSeeds) {
      const hash = this.computeHash(`${seed.serviceId}|${targetMonthLabel}|${seed.releaseDate}|${seed.releaseTime}|tentative`);
      this.insertAnnouncement({
        id: crypto.randomUUID(),
        serviceId: seed.serviceId,
        serviceName: seed.serviceName,
        category: seed.category as ReleaseAnnouncement['category'],
        title: seed.title,
        rawText: seed.rawText,
        language: 'en',
        bookingMonth: targetMonthLabel,
        releaseDate: seed.releaseDate,
        releaseTime: seed.releaseTime,
        releaseTimestampIst: buildIstTimestamp(seed.releaseDate, seed.releaseTime),
        registrationDeadline: seed.registrationDeadline || null,
        paymentDeadline: seed.paymentDeadline || null,
        officialBookingUrl: 'https://ttdevasthanams.ap.gov.in/',
        sourceUrl: 'https://news.tirumala.org/',
        sourceName: 'Historical Pattern (Tentative — Awaiting Official TTD Press Release)',
        publishedAt: null,
        lastCheckedAt: istNow,
        confirmationStatus: 'tentative',
        confidenceScore: 0.55,
        contentHash: hash,
        changeNote: 'Predicted from historical TTD monthly release cadence; not yet officially confirmed.',
        createdAt: istNow,
        updatedAt: istNow,
      });
    }
  }

  async runCheck(): Promise<MonitorRunResult> {
    const start = Date.now();
    this.health.status = 'running';
    const newAnnouncements: ReleaseAnnouncement[] = [];
    const changedAnnouncements: ReleaseAnnouncement[] = [];
    let anyError = false;

    for (const source of OFFICIAL_TTD_SOURCES) {
      const checkedAt = nowIstIso();
      try {
        const { html, status } = await this.fetchWithRetry(source.sourceUrl, 3);
        const candidates = this.parseCandidatesFromHtml(html, source.sourceUrl);

        for (const candidate of candidates) {
          const extracted = await releaseDateExtractor.extract(
            candidate.title,
            candidate.body,
            source.sourceUrl,
            true
          );
          if (!extracted) continue;

          const result = this.upsertExtractedAnnouncement({
            title: candidate.title,
            rawText: candidate.body,
            sourceUrl: candidate.link || source.sourceUrl,
            sourceName: source.sourceName,
            publishedAt: candidate.publishedAt || checkedAt,
            extracted,
          });

          if (result.status === 'new') newAnnouncements.push(result.announcement);
          if (result.status === 'changed') changedAnnouncements.push(result.announcement);
        }

        this.sourceManager.recordCheck({
          sourceUrl: source.sourceUrl,
          sourceName: source.sourceName,
          lastCheckedAt: checkedAt,
          lastSuccessAt: checkedAt,
          status: 'healthy',
          lastHttpStatus: status,
          itemsFound: candidates.length,
          errorMessage: null,
        });
      } catch (err) {
        anyError = true;
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn(`Failed to check source ${source.sourceUrl}: ${msg}`);
        this.sourceManager.recordCheck({
          sourceUrl: source.sourceUrl,
          sourceName: source.sourceName,
          lastCheckedAt: checkedAt,
          status: 'degraded',
          itemsFound: 0,
          errorMessage: msg.slice(0, 240),
        });
      }
    }

    const durationMs = Date.now() - start;
    this.health.status = anyError && newAnnouncements.length === 0 ? 'error' : 'idle';
    this.health.lastRunAt = nowIstIso();
    this.health.lastDurationMs = durationMs;
    this.health.totalChecks += 1;
    this.health.consecutiveFailures = anyError ? this.health.consecutiveFailures + 1 : 0;

    return {
      newAnnouncements,
      changedAnnouncements,
      checkedSources: OFFICIAL_TTD_SOURCES.length,
      durationMs,
    };
  }

  async ingestAnnouncementText(input: {
    title: string;
    rawText: string;
    sourceUrl?: string;
    sourceName?: string;
    isOfficial?: boolean;
  }): Promise<{ status: 'new' | 'changed' | 'duplicate' | 'unclassified'; announcement?: ReleaseAnnouncement }> {
    const sourceUrl = input.sourceUrl || 'https://news.tirumala.org/';
    const sourceName = input.sourceName || 'TTD Official News Portal';
    const extracted = await releaseDateExtractor.extract(
      input.title,
      input.rawText,
      sourceUrl,
      input.isOfficial ?? true
    );
    if (!extracted) {
      return { status: 'unclassified' };
    }
    return this.upsertExtractedAnnouncement({
      title: input.title,
      rawText: input.rawText,
      sourceUrl,
      sourceName,
      publishedAt: nowIstIso(),
      extracted,
    });
  }

  private upsertExtractedAnnouncement(params: {
    title: string;
    rawText: string;
    sourceUrl: string;
    sourceName: string;
    publishedAt: string | null;
    extracted: NonNullable<Awaited<ReturnType<typeof releaseDateExtractor.extract>>>;
  }): { status: 'new' | 'changed' | 'duplicate'; announcement: ReleaseAnnouncement } {
    const now = nowIstIso();
    const { extracted } = params;
    const hash = this.computeHash(
      `${extracted.serviceId}|${extracted.bookingMonth}|${extracted.releaseDate}|${extracted.releaseTime}|${extracted.confirmationStatus}`
    );

    const dup = this.db
      .prepare(`SELECT * FROM release_announcements WHERE content_hash = ? LIMIT 1`)
      .get(hash) as Record<string, unknown> | undefined;

    if (dup) {
      this.db
        .prepare(`UPDATE release_announcements SET last_checked_at = ? WHERE id = ?`)
        .run(now, String(dup.id));
      return { status: 'duplicate', announcement: this.mapRow(dup) };
    }

    // Check if an existing entry exists for same serviceId + bookingMonth with different schedule
    const existing = this.db
      .prepare(
        `SELECT * FROM release_announcements WHERE service_id = ? AND booking_month = ? ORDER BY updated_at DESC LIMIT 1`
      )
      .get(extracted.serviceId, extracted.bookingMonth) as Record<string, unknown> | undefined;

    if (existing) {
      const prevDate = String(existing.release_date);
      const prevTime = String(existing.release_time);
      const scheduleChanged = prevDate !== extracted.releaseDate || prevTime !== extracted.releaseTime;
      const promotedToConfirmed =
        String(existing.confirmation_status) === 'tentative' && extracted.confirmationStatus === 'confirmed';

      const changeNote = scheduleChanged
        ? `Schedule updated from ${prevDate} ${prevTime} IST to ${extracted.releaseDate} ${extracted.releaseTime} IST.`
        : promotedToConfirmed
          ? `Confirmed via official TTD announcement.`
          : `Announcement text updated.`;

      const newStatus = scheduleChanged && promotedToConfirmed ? 'confirmed' : scheduleChanged ? 'changed' : extracted.confirmationStatus;

      this.db
        .prepare(
          `INSERT INTO release_history (
            id, release_id, previous_release_date, previous_release_time, new_release_date, new_release_time, change_summary, detected_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          String(existing.id),
          prevDate,
          prevTime,
          extracted.releaseDate,
          extracted.releaseTime,
          changeNote,
          now
        );

      this.db
        .prepare(
          `UPDATE release_announcements
           SET title = ?, raw_text = ?, language = ?, release_date = ?, release_time = ?, release_timestamp_ist = ?,
               registration_deadline = ?, payment_deadline = ?, official_booking_url = ?, source_url = ?, source_name = ?,
               published_at = ?, last_checked_at = ?, confirmation_status = ?, confidence_score = ?, content_hash = ?,
               change_note = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          params.title,
          params.rawText,
          extracted.language,
          extracted.releaseDate,
          extracted.releaseTime,
          extracted.releaseTimestampIst,
          extracted.registrationDeadline || null,
          extracted.paymentDeadline || null,
          extracted.officialBookingUrl,
          params.sourceUrl,
          params.sourceName,
          params.publishedAt,
          now,
          newStatus,
          extracted.confidenceScore,
          hash,
          changeNote,
          now,
          String(existing.id)
        );

      const updated = this.getAnnouncementById(String(existing.id))!;
      this.onReleaseEvent?.({ type: 'changed', release: updated });
      return { status: 'changed', announcement: updated };
    }

    const created: ReleaseAnnouncement = {
      id: crypto.randomUUID(),
      serviceId: extracted.serviceId,
      serviceName: extracted.serviceName,
      category: extracted.category as ReleaseAnnouncement['category'],
      title: params.title,
      rawText: params.rawText,
      language: extracted.language,
      bookingMonth: extracted.bookingMonth,
      releaseDate: extracted.releaseDate,
      releaseTime: extracted.releaseTime,
      releaseTimestampIst: extracted.releaseTimestampIst,
      registrationDeadline: extracted.registrationDeadline || null,
      paymentDeadline: extracted.paymentDeadline || null,
      officialBookingUrl: extracted.officialBookingUrl,
      sourceUrl: params.sourceUrl,
      sourceName: params.sourceName,
      publishedAt: params.publishedAt,
      lastCheckedAt: now,
      confirmationStatus: extracted.confirmationStatus,
      confidenceScore: extracted.confidenceScore,
      contentHash: hash,
      changeNote: null,
      createdAt: now,
      updatedAt: now,
    };

    this.insertAnnouncement(created);
    this.onReleaseEvent?.({ type: 'new', release: created });
    return { status: 'new', announcement: created };
  }

  listAnnouncements(filter?: { category?: string; status?: string; search?: string }): ReleaseAnnouncement[] {
    let sql = `SELECT * FROM release_announcements WHERE 1=1`;
    const args: (string | number)[] = [];

    if (filter?.category && filter.category !== 'all') {
      sql += ` AND category = ?`;
      args.push(filter.category);
    }
    if (filter?.status && filter.status !== 'all') {
      sql += ` AND confirmation_status = ?`;
      args.push(filter.status);
    }
    if (filter?.search) {
      sql += ` AND (service_name LIKE ? OR title LIKE ? OR booking_month LIKE ? OR raw_text LIKE ?)`;
      const q = `%${filter.search}%`;
      args.push(q, q, q, q);
    }

    sql += ` ORDER BY release_date ASC, release_time ASC`;
    const rows = this.db.prepare(sql).all(...args) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  getAnnouncementById(id: string): ReleaseAnnouncement | null {
    const row = this.db.prepare(`SELECT * FROM release_announcements WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapRow(row) : null;
  }

  verifyAnnouncement(
    id: string,
    patch: { releaseDate: string; releaseTime: string; bookingMonth?: string; confirmationStatus?: 'confirmed' | 'tentative' }
  ): ReleaseAnnouncement | null {
    const existing = this.getAnnouncementById(id);
    if (!existing) return null;
    const now = nowIstIso();
    const ts = buildIstTimestamp(patch.releaseDate, patch.releaseTime);
    const status = patch.confirmationStatus || 'confirmed';
    const bookingMonth = patch.bookingMonth || existing.bookingMonth;
    const hash = this.computeHash(`${existing.serviceId}|${bookingMonth}|${patch.releaseDate}|${patch.releaseTime}|${status}`);

    this.db
      .prepare(
        `UPDATE release_announcements
         SET release_date = ?, release_time = ?, release_timestamp_ist = ?, booking_month = ?,
             confirmation_status = ?, confidence_score = 1.0, content_hash = ?,
             change_note = 'Verified by human reviewer.', updated_at = ?
         WHERE id = ?`
      )
      .run(patch.releaseDate, patch.releaseTime, ts, bookingMonth, status, hash, now, id);

    return this.getAnnouncementById(id);
  }

  getReleaseHistory(releaseId?: string): Record<string, unknown>[] {
    if (releaseId) {
      return this.db
        .prepare(`SELECT * FROM release_history WHERE release_id = ? ORDER BY detected_at DESC`)
        .all(releaseId) as Record<string, unknown>[];
    }
    return this.db.prepare(`SELECT * FROM release_history ORDER BY detected_at DESC LIMIT 50`).all() as Record<
      string,
      unknown
    >[];
  }

  async listAnnouncementsAsync(filter?: { category?: string; status?: string; search?: string }): Promise<ReleaseAnnouncement[]> {
    if (this.repo) {
      const fsDocs = await this.repo.listAnnouncementsFirestore();
      if (fsDocs && fsDocs.length > 0) {
        let items = fsDocs as unknown as ReleaseAnnouncement[];
        if (filter?.category && filter.category !== 'all') items = items.filter((r) => r.category === filter.category);
        if (filter?.status && filter.status !== 'all') items = items.filter((r) => r.confirmationStatus === filter.status);
        if (filter?.search) {
          const q = filter.search.toLowerCase();
          items = items.filter(
            (r) =>
              r.serviceName.toLowerCase().includes(q) ||
              r.title.toLowerCase().includes(q) ||
              r.bookingMonth.toLowerCase().includes(q)
          );
        }
        return items.sort((a, b) => String(a.releaseDate || '').localeCompare(String(b.releaseDate || '')));
      }
    }
    return this.listAnnouncements(filter);
  }

  private insertAnnouncement(a: ReleaseAnnouncement): void {
    this.db
      .prepare(
        `INSERT INTO release_announcements (
          id, service_id, service_name, category, title, raw_text, language, booking_month,
          release_date, release_time, release_timestamp_ist, registration_deadline, payment_deadline,
          official_booking_url, source_url, source_name, published_at, last_checked_at,
          confirmation_status, confidence_score, content_hash, change_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        a.id,
        a.serviceId,
        a.serviceName,
        a.category,
        a.title,
        a.rawText,
        a.language,
        a.bookingMonth,
        a.releaseDate || '',
        a.releaseTime || '',
        a.releaseTimestampIst || '',
        a.registrationDeadline || null,
        a.paymentDeadline || null,
        a.officialBookingUrl,
        a.sourceUrl,
        a.sourceName,
        a.publishedAt || null,
        a.lastCheckedAt,
        a.confirmationStatus,
        a.confidenceScore,
        a.contentHash,
        a.changeNote || null,
        a.createdAt,
        a.updatedAt
      );
    this.repo?.saveAnnouncementFirestore(a as unknown as Record<string, unknown> & { id: string }).catch(() => undefined);
  }

  private mapRow(r: Record<string, unknown>): ReleaseAnnouncement {
    const rd = r.release_date ? String(r.release_date) : '';
    const rt = r.release_time ? String(r.release_time) : '';
    const rts = r.release_timestamp_ist ? String(r.release_timestamp_ist) : '';
    return {
      id: String(r.id),
      serviceId: String(r.service_id),
      serviceName: String(r.service_name),
      category: r.category as ReleaseAnnouncement['category'],
      title: String(r.title),
      rawText: String(r.raw_text),
      language: r.language as ReleaseAnnouncement['language'],
      bookingMonth: String(r.booking_month),
      releaseDate: rd || null,
      releaseTime: rt || null,
      releaseTimestampIst: rts || null,
      registrationDeadline: r.registration_deadline ? String(r.registration_deadline) : null,
      paymentDeadline: r.payment_deadline ? String(r.payment_deadline) : null,
      officialBookingUrl: String(r.official_booking_url),
      sourceUrl: String(r.source_url),
      sourceName: String(r.source_name),
      publishedAt: r.published_at ? String(r.published_at) : null,
      lastCheckedAt: String(r.last_checked_at),
      confirmationStatus: r.confirmation_status as ReleaseAnnouncement['confirmationStatus'],
      confidenceScore: Number(r.confidence_score),
      contentHash: String(r.content_hash),
      changeNote: r.change_note ? String(r.change_note) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  private computeHash(input: string): string {
    return crypto.createHash('sha256').update(input).digest('hex');
  }

  private async fetchWithRetry(url: string, retries: number): Promise<{ html: string; status: number }> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), config.monitorTimeoutMs);
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'TTD-Seva-Companion/1.0 (Personal Assistant; polite-interval)',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
        });
        clearTimeout(timer);
        if (resp.status === 403 || resp.status === 429) {
          const noRetryErr = new Error(`HTTP ${resp.status} from ${url} (no-retry policy)`);
          (noRetryErr as Error & { noRetry?: boolean }).noRetry = true;
          throw noRetryErr;
        }
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} from ${url}`);
        }
        const html = await resp.text();
        return { html, status: resp.status };
      } catch (err) {
        lastErr = err;
        if ((err as { noRetry?: boolean })?.noRetry) {
          throw err;
        }
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 600 * attempt));
        }
      }
    }
    throw lastErr;
  }

  private parseCandidatesFromHtml(
    html: string,
    baseUrl: string
  ): Array<{ title: string; body: string; link?: string; publishedAt?: string }> {
    const $ = cheerio.load(html);
    const pagePublishedAt =
      $('meta[property="article:published_time"]').attr('content') ||
      $('meta[name="publish-date"]').attr('content') ||
      undefined;
    const items: Array<{ title: string; body: string; link?: string; publishedAt?: string }> = [];

    $('article, .post, .news-item, .press-release, li').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length < 25 || text.length > 2000) return;
      if (!/darshan|seva|quota|e-?dip|accommodation|srivari|దర్శనం|సేవ|తిరుమల/i.test(text)) return;

      const heading = $(el).find('h1, h2, h3, h4, a').first().text().replace(/\s+/g, ' ').trim();
      const href = $(el).find('a').first().attr('href');
      const timeAttr =
        $(el).find('time').first().attr('datetime') ||
        $(el).find('.entry-date, .post-date, time').first().text().trim() ||
        pagePublishedAt;
      let link: string | undefined;
      if (href) {
        try {
          link = new URL(href, baseUrl).toString();
        } catch {
          link = undefined;
        }
      }
      items.push({
        title: heading || text.slice(0, 90),
        body: text,
        link,
        publishedAt: timeAttr || undefined,
      });
    });

    return items.slice(0, 25);
  }
}
