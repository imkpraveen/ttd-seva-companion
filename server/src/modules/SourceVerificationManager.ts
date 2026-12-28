import { DatabaseSync } from 'node:sqlite';
import { DataRepository } from '../db/repository.js';
import { SourceCheckStatus } from '../types/domain.js';
import { nowIstIso } from '../utils/timezone.js';

export const OFFICIAL_TTD_SOURCES = [
  {
    sourceUrl: 'https://news.tirumala.org/',
    sourceName: 'TTD Official News Portal',
  },
  {
    sourceUrl: 'https://www.tirumala.org/',
    sourceName: 'Tirumala Tirupati Devasthanams Portal',
  },
  {
    sourceUrl: 'https://ttdevasthanams.ap.gov.in/',
    sourceName: 'TTD Official Online Booking Portal',
  },
];

export class SourceVerificationManager {
  constructor(
    private readonly db: DatabaseSync,
    private readonly repo?: DataRepository
  ) {
    this.seedSources();
  }

  private seedSources(): void {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO source_checks (
        source_url, source_name, last_checked_at, status, items_found
      ) VALUES (?, ?, ?, 'healthy', 0)
    `);
    const now = nowIstIso();
    for (const src of OFFICIAL_TTD_SOURCES) {
      stmt.run(src.sourceUrl, src.sourceName, now);
    }
  }

  recordCheck(status: SourceCheckStatus): void {
    this.db
      .prepare(
        `INSERT INTO source_checks (
          source_url, source_name, last_checked_at, last_success_at, status, last_http_status, items_found, error_message
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(source_url) DO UPDATE SET
          last_checked_at = excluded.last_checked_at,
          last_success_at = COALESCE(excluded.last_success_at, source_checks.last_success_at),
          status = excluded.status,
          last_http_status = excluded.last_http_status,
          items_found = excluded.items_found,
          error_message = excluded.error_message`
      )
      .run(
        status.sourceUrl,
        status.sourceName,
        status.lastCheckedAt,
        status.lastSuccessAt || null,
        status.status,
        status.lastHttpStatus ?? null,
        status.itemsFound,
        status.errorMessage || null
      );

    this.repo?.saveSourceCheckFirestore(status as unknown as Record<string, unknown> & { sourceUrl: string }).catch(() => undefined);
  }

  async listSourcesAsync(): Promise<SourceCheckStatus[]> {
    if (this.repo) {
      const fsDocs = await this.repo.listSourceChecksFirestore();
      if (fsDocs && fsDocs.length > 0) {
        return fsDocs as unknown as SourceCheckStatus[];
      }
    }
    return this.listSources();
  }

  listSources(): SourceCheckStatus[] {
    const rows = this.db.prepare(`SELECT * FROM source_checks ORDER BY source_name`).all() as Record<string, unknown>[];
    return rows.map((r) => ({
      sourceUrl: String(r.source_url),
      sourceName: String(r.source_name),
      lastCheckedAt: String(r.last_checked_at),
      lastSuccessAt: r.last_success_at ? String(r.last_success_at) : null,
      status: r.status as SourceCheckStatus['status'],
      lastHttpStatus: r.last_http_status !== null ? Number(r.last_http_status) : null,
      itemsFound: Number(r.items_found),
      errorMessage: r.error_message ? String(r.error_message) : null,
    }));
  }
}
