import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/env.js';

let dbInstance: DatabaseSync | null = null;

export function getDatabase(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const targetPath = customPath || config.dbPath;
  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  initializeSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS services (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      telugu_name TEXT,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      official_url TEXT NOT NULL,
      typical_release_pattern TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      requires_edip INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS release_announcements (
      id TEXT PRIMARY KEY,
      service_id TEXT NOT NULL,
      service_name TEXT NOT NULL,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      raw_text TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      booking_month TEXT NOT NULL,
      release_date TEXT NOT NULL,
      release_time TEXT NOT NULL,
      release_timestamp_ist TEXT NOT NULL,
      registration_deadline TEXT,
      payment_deadline TEXT,
      official_booking_url TEXT NOT NULL,
      source_url TEXT NOT NULL,
      source_name TEXT NOT NULL,
      published_at TEXT,
      last_checked_at TEXT NOT NULL,
      confirmation_status TEXT NOT NULL DEFAULT 'tentative',
      confidence_score REAL NOT NULL DEFAULT 0.7,
      content_hash TEXT NOT NULL,
      change_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_releases_hash ON release_announcements(content_hash);
    CREATE INDEX IF NOT EXISTS idx_releases_service ON release_announcements(service_id, booking_month);

    CREATE TABLE IF NOT EXISTS release_history (
      id TEXT PRIMARY KEY,
      release_id TEXT NOT NULL,
      previous_release_date TEXT,
      previous_release_time TEXT,
      new_release_date TEXT,
      new_release_time TEXT,
      change_summary TEXT NOT NULL,
      detected_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_profiles (
      id TEXT PRIMARY KEY,
      profile_name TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      consent_given INTEGER NOT NULL DEFAULT 0,
      consent_timestamp TEXT,
      encrypted_payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      release_id TEXT NOT NULL,
      profile_id TEXT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      channels_json TEXT NOT NULL,
      action_status TEXT NOT NULL DEFAULT 'pending',
      scheduled_for TEXT NOT NULL,
      sent_at TEXT,
      snooze_until TEXT,
      dedup_key TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_records (
      id TEXT PRIMARY KEY,
      ttd_account_id TEXT,
      ttd_account_name TEXT,
      release_id TEXT,
      profile_id TEXT,
      service_id TEXT NOT NULL,
      service_name TEXT NOT NULL,
      booking_reference TEXT,
      darshan_or_seva_date TEXT NOT NULL,
      reporting_time TEXT,
      reporting_location TEXT,
      pilgrim_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      official_url TEXT NOT NULL,
      confirmation_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS source_checks (
      source_url TEXT PRIMARY KEY,
      source_name TEXT NOT NULL,
      last_checked_at TEXT NOT NULL,
      last_success_at TEXT,
      status TEXT NOT NULL DEFAULT 'healthy',
      last_http_status INTEGER,
      items_found INTEGER NOT NULL DEFAULT 0,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS booking_sessions (
      session_id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      booking_record_id TEXT NOT NULL,
      state TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_memory (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      memory_key TEXT NOT NULL,
      category TEXT NOT NULL,
      value_json TEXT NOT NULL,
      consent_given INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      UNIQUE(owner_id, memory_key)
    );

    CREATE TABLE IF NOT EXISTS agent_conversations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      tools_json TEXT,
      citations_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_health (
      id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ttd_accounts (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      friendly_name TEXT NOT NULL,
      account_role TEXT NOT NULL DEFAULT 'primary',
      gmail_address TEXT NOT NULL,
      masked_mobile TEXT NOT NULL,
      ttd_account_label TEXT NOT NULL,
      gmail_oauth_connected INTEGER NOT NULL DEFAULT 0,
      gmail_oauth_scopes TEXT,
      consent_given INTEGER NOT NULL DEFAULT 0,
      consent_timestamp TEXT,
      encrypted_profile_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS account_email_events (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      ttd_account_id TEXT NOT NULL,
      gmail_address TEXT NOT NULL,
      subject TEXT NOT NULL,
      detected_type TEXT NOT NULL,
      booking_reference TEXT,
      received_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS account_consent_records (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      ttd_account_id TEXT NOT NULL,
      action TEXT NOT NULL,
      scope TEXT NOT NULL,
      granted INTEGER NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monitor_runs (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      status TEXT NOT NULL,
      checked_sources INTEGER NOT NULL,
      new_count INTEGER NOT NULL,
      changed_count INTEGER NOT NULL,
      duration_ms INTEGER NOT NULL,
      error_message TEXT,
      executed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_history (
      id TEXT PRIMARY KEY,
      notification_id TEXT NOT NULL,
      ttd_account_id TEXT,
      channel TEXT NOT NULL,
      priority TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      attempt INTEGER NOT NULL,
      provider_ack TEXT,
      error_message TEXT,
      recorded_at TEXT NOT NULL
    );
  `);
}
