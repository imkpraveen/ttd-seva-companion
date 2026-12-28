import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/env.js';
import { getFirebaseAdmin } from '../db/firestoreAdmin.js';
import { LocalEncryption, localEncryption } from '../utils/encryption.js';
import { logger } from '../utils/logger.js';
import { nowIstIso } from '../utils/timezone.js';
import { validateNoProhibitedSecrets } from './UserPreferenceManager.js';

export interface TTDAccount {
  id: string;
  ownerId: string;
  friendlyName: string;
  accountRole: 'primary' | 'secondary' | 'other';
  gmailAddress: string;
  maskedMobile: string;
  ttdAccountLabel: string;
  gmailOAuthConnected: boolean;
  gmailOAuthScopes: string[];
  consentGiven: boolean;
  consentTimestamp?: string | null;
  preferredSevas: string[];
  preferredDarshanTypes: string[];
  pilgrimCount: number;
  notificationChannels: ('desktop' | 'email' | 'telegram')[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountEmailEvent {
  id: string;
  ownerId: string;
  ttdAccountId: string;
  gmailAddress: string;
  subject: string;
  detectedType: 'booking_confirmation' | 'registration_reference' | 'edip_result' | 'other';
  bookingReference?: string | null;
  receivedAt: string;
  createdAt: string;
}

export function maskMobileNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export const GMAIL_MIN_SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'];

export class TTDAccountManager {
  constructor(
    private readonly db: DatabaseSync,
    private readonly encryption: LocalEncryption = localEncryption
  ) {}

  private getFirestore() {
    if (!config.useFirestore) return null;
    return getFirebaseAdmin()?.firestore || null;
  }

  async listAccounts(ownerId: string = 'local-dev-owner'): Promise<TTDAccount[]> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const snap = await fs.collection('ttdAccounts').where('ownerId', '==', ownerId).get();
        if (!snap.empty) {
          return snap.docs.map((d) => d.data() as TTDAccount);
        }
      } catch (err) {
        logger.warn('Firestore listAccounts fallback to SQLite', { error: String(err) });
      }
    }
    const rows = this.db
      .prepare(`SELECT * FROM ttd_accounts WHERE owner_id = ? ORDER BY account_role ASC, created_at ASC`)
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.hydrate(r));
  }

  async listAllAccounts(): Promise<TTDAccount[]> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const snap = await fs.collection('ttdAccounts').limit(20).get();
        if (!snap.empty) {
          return snap.docs.map((d) => d.data() as TTDAccount);
        }
      } catch (err) {
        logger.warn('Firestore listAllAccounts fallback to SQLite', { error: String(err) });
      }
    }
    const rows = this.db
      .prepare(`SELECT * FROM ttd_accounts ORDER BY account_role ASC, created_at ASC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.hydrate(r));
  }

  async getAccountById(id: string, ownerId: string = 'local-dev-owner'): Promise<TTDAccount | null> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const doc = await fs.collection('ttdAccounts').doc(id).get();
        if (doc.exists && doc.data()?.ownerId === ownerId) {
          return doc.data() as TTDAccount;
        }
      } catch {
        // fallback
      }
    }
    const row = this.db
      .prepare(`SELECT * FROM ttd_accounts WHERE id = ? AND owner_id = ?`)
      .get(id, ownerId) as Record<string, unknown> | undefined;
    return row ? this.hydrate(row) : null;
  }

  async upsertAccount(input: {
    id?: string;
    ownerId?: string;
    friendlyName: string;
    accountRole?: 'primary' | 'secondary' | 'other';
    gmailAddress: string;
    mobileNumber: string;
    ttdAccountLabel?: string;
    gmailOAuthConnected?: boolean;
    consentGiven: boolean;
    preferredSevas?: string[];
    preferredDarshanTypes?: string[];
    pilgrimCount?: number;
    notificationChannels?: ('desktop' | 'email' | 'telegram')[];
  }): Promise<TTDAccount> {
    if (!input.consentGiven) {
      throw new Error('Explicit user consent is required before configuring a personal TTD account.');
    }
    validateNoProhibitedSecrets(input);

    const ownerId = input.ownerId || 'local-dev-owner';
    const id = input.id || crypto.randomUUID();
    const existing = await this.getAccountById(id, ownerId);
    const now = nowIstIso();
    const maskedMobile = input.mobileNumber.includes('*')
      ? input.mobileNumber
      : maskMobileNumber(input.mobileNumber);

    const prefsPayload = {
      preferredSevas: input.preferredSevas || existing?.preferredSevas || [],
      preferredDarshanTypes: input.preferredDarshanTypes || existing?.preferredDarshanTypes || [],
      pilgrimCount: Math.max(1, Math.min(10, input.pilgrimCount ?? existing?.pilgrimCount ?? 2)),
      notificationChannels: input.notificationChannels || existing?.notificationChannels || ['desktop'],
    };

    const encrypted = this.encryption.encrypt(JSON.stringify(prefsPayload));
    const role = input.accountRole || existing?.accountRole || 'primary';
    const label = input.ttdAccountLabel || input.friendlyName;
    const oauthConnected = input.gmailOAuthConnected ?? existing?.gmailOAuthConnected ?? false;
    const scopes = oauthConnected ? GMAIL_MIN_SCOPES : [];

    if (existing) {
      this.db
        .prepare(
          `UPDATE ttd_accounts
           SET friendly_name = ?, account_role = ?, gmail_address = ?, masked_mobile = ?,
               ttd_account_label = ?, gmail_oauth_connected = ?, gmail_oauth_scopes = ?,
               consent_given = ?, consent_timestamp = ?, encrypted_profile_json = ?, updated_at = ?
           WHERE id = ? AND owner_id = ?`
        )
        .run(
          input.friendlyName,
          role,
          input.gmailAddress.trim().toLowerCase(),
          maskedMobile,
          label,
          oauthConnected ? 1 : 0,
          JSON.stringify(scopes),
          1,
          existing.consentTimestamp || now,
          encrypted,
          now,
          id,
          ownerId
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO ttd_accounts (
            id, owner_id, friendly_name, account_role, gmail_address, masked_mobile,
            ttd_account_label, gmail_oauth_connected, gmail_oauth_scopes, consent_given,
            consent_timestamp, encrypted_profile_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          ownerId,
          input.friendlyName,
          role,
          input.gmailAddress.trim().toLowerCase(),
          maskedMobile,
          label,
          oauthConnected ? 1 : 0,
          JSON.stringify(scopes),
          1,
          now,
          encrypted,
          now,
          now
        );
    }

    this.recordConsent(ownerId, id, existing ? 'account_updated' : 'account_created', 'ttd_account_preferences');
    const saved = (await this.getAccountById(id, ownerId))!;

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('ttdAccounts').doc(id).set(saved, { merge: true }).catch(() => undefined);
      await fs
        .collection('accountPreferences')
        .doc(id)
        .set({ ownerId, ttdAccountId: id, ...prefsPayload, updatedAt: now }, { merge: true })
        .catch(() => undefined);
    }

    logger.info('Personal TTD account saved', { ownerId, accountId: id, role });
    return saved;
  }

  async deleteAccount(id: string, ownerId: string = 'local-dev-owner'): Promise<boolean> {
    const res = this.db.prepare(`DELETE FROM ttd_accounts WHERE id = ? AND owner_id = ?`).run(id, ownerId);
    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('ttdAccounts').doc(id).delete().catch(() => undefined);
    }
    return res.changes > 0;
  }

  // Gmail integration: detects relevant TTD booking confirmations without ever storing passwords or logging OTPs
  async recordGmailBookingEvent(input: {
    ownerId?: string;
    ttdAccountId: string;
    subject: string;
    bodySnippet: string;
    receivedAt?: string;
  }): Promise<AccountEmailEvent> {
    const ownerId = input.ownerId || 'local-dev-owner';
    const account = await this.getAccountById(input.ttdAccountId, ownerId);
    if (!account) {
      throw new Error('TTD account not found or unauthorized.');
    }

    // Never log or store OTP values
    const sanitizedSubject = input.subject.replace(/\b\d{4,8}\b/g, '[OTP_REDACTED]');
    const refMatch = `${input.subject} ${input.bodySnippet}`.match(/\b(TTD[-A-Z0-9]{6,20})\b/i);
    const isConfirmation = /confirmed|e-?ticket|allotted|darshan\s*ticket/i.test(`${input.subject} ${input.bodySnippet}`);
    const isEdip = /e-?dip|lucky\s*dip/i.test(`${input.subject} ${input.bodySnippet}`);

    const event: AccountEmailEvent = {
      id: crypto.randomUUID(),
      ownerId,
      ttdAccountId: account.id,
      gmailAddress: account.gmailAddress,
      subject: sanitizedSubject.slice(0, 200),
      detectedType: isConfirmation
        ? 'booking_confirmation'
        : isEdip
          ? 'edip_result'
          : refMatch
            ? 'registration_reference'
            : 'other',
      bookingReference: refMatch ? refMatch[1].toUpperCase() : null,
      receivedAt: input.receivedAt || nowIstIso(),
      createdAt: nowIstIso(),
    };

    this.db
      .prepare(
        `INSERT INTO account_email_events (
          id, owner_id, ttd_account_id, gmail_address, subject, detected_type, booking_reference, received_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        event.id,
        event.ownerId,
        event.ttdAccountId,
        event.gmailAddress,
        event.subject,
        event.detectedType,
        event.bookingReference || null,
        event.receivedAt,
        event.createdAt
      );

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('accountEmailEvents').doc(event.id).set(event).catch(() => undefined);
    }

    return event;
  }

  listEmailEvents(ttdAccountId: string, ownerId: string = 'local-dev-owner'): AccountEmailEvent[] {
    const rows = this.db
      .prepare(`SELECT * FROM account_email_events WHERE ttd_account_id = ? AND owner_id = ? ORDER BY received_at DESC`)
      .all(ttdAccountId, ownerId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      ownerId: String(r.owner_id),
      ttdAccountId: String(r.ttd_account_id),
      gmailAddress: String(r.gmail_address),
      subject: String(r.subject),
      detectedType: r.detected_type as AccountEmailEvent['detectedType'],
      bookingReference: r.booking_reference ? String(r.booking_reference) : null,
      receivedAt: String(r.received_at),
      createdAt: String(r.created_at),
    }));
  }

  private recordConsent(ownerId: string, ttdAccountId: string, action: string, scope: string): void {
    const id = crypto.randomUUID();
    const now = nowIstIso();
    this.db
      .prepare(
        `INSERT INTO account_consent_records (id, owner_id, ttd_account_id, action, scope, granted, recorded_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      )
      .run(id, ownerId, ttdAccountId, action, scope, now);
  }

  private hydrate(r: Record<string, unknown>): TTDAccount {
    const decrypted = JSON.parse(this.encryption.decrypt(String(r.encrypted_profile_json))) as {
      preferredSevas: string[];
      preferredDarshanTypes: string[];
      pilgrimCount: number;
      notificationChannels: ('desktop' | 'email' | 'telegram')[];
    };
    return {
      id: String(r.id),
      ownerId: String(r.owner_id),
      friendlyName: String(r.friendly_name),
      accountRole: r.account_role as TTDAccount['accountRole'],
      gmailAddress: String(r.gmail_address),
      maskedMobile: String(r.masked_mobile),
      ttdAccountLabel: String(r.ttd_account_label),
      gmailOAuthConnected: Boolean(r.gmail_oauth_connected),
      gmailOAuthScopes: r.gmail_oauth_scopes ? JSON.parse(String(r.gmail_oauth_scopes)) : [],
      consentGiven: Boolean(r.consent_given),
      consentTimestamp: r.consent_timestamp ? String(r.consent_timestamp) : null,
      ...decrypted,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }
}
