import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DataRepository } from '../db/repository.js';
import { BookingProfile } from '../types/domain.js';
import { LocalEncryption, localEncryption } from '../utils/encryption.js';
import { nowIstIso } from '../utils/timezone.js';

const FORBIDDEN_PATTERNS = [
  { name: 'Aadhaar-like 12-digit number', regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/ },
  { name: 'Payment card number', regex: /\b(?:\d[ -]*?){13,16}\b/ },
  { name: 'Password/PIN/OTP keyword with value', regex: /(?:password|otp|cvv|pin)\s*[:=]\s*\S+/i },
];

export function validateNoProhibitedSecrets(input: unknown): void {
  const serialized = JSON.stringify(input);
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.regex.test(serialized)) {
      throw new Error(
        `Security Policy Violation: Prohibited sensitive data detected (${rule.name}). Never store Aadhaar numbers, OTPs, passwords, or payment card details.`
      );
    }
  }
}

interface EncryptedProfileData {
  preferredDarshanTypes: string[];
  preferredSevas: string[];
  preferredMonths: string[];
  preferredDates: string[];
  preferredTimeSlots: string[];
  pilgrimCount: number;
  preferredReportingLocation: string;
  accommodationPreference: string;
  contactEmail?: string;
  telegramChatId?: string;
  notes?: string;
}

export class UserPreferenceManager {
  constructor(
    private readonly db: DatabaseSync,
    private readonly encryption: LocalEncryption = localEncryption,
    private readonly repo?: DataRepository
  ) {}

  async listProfilesAsync(): Promise<BookingProfile[]> {
    if (this.repo) {
      const fsDocs = await this.repo.listDevoteeProfilesFirestore();
      if (fsDocs && fsDocs.length > 0) {
        return fsDocs.map((d) => ({
          ...(JSON.parse(this.encryption.decrypt(String(d.encryptedPayload))) as EncryptedProfileData),
          id: String(d.id),
          profileName: String(d.profileName),
          isDefault: Boolean(d.isDefault),
          consentGiven: Boolean(d.consentGiven),
          consentTimestamp: d.consentTimestamp ? String(d.consentTimestamp) : null,
          createdAt: String(d.createdAt),
          updatedAt: String(d.updatedAt),
        }));
      }
    }
    return this.listProfiles();
  }

  listProfiles(): BookingProfile[] {
    const rows = this.db
      .prepare(`SELECT * FROM booking_profiles ORDER BY is_default DESC, updated_at DESC`)
      .all() as Record<string, unknown>[];

    return rows.map((row) => this.hydrateRow(row));
  }

  getDefaultProfile(): BookingProfile | null {
    const row = this.db
      .prepare(`SELECT * FROM booking_profiles ORDER BY is_default DESC, updated_at DESC LIMIT 1`)
      .get() as Record<string, unknown> | undefined;

    return row ? this.hydrateRow(row) : null;
  }

  getProfileById(id: string): BookingProfile | null {
    const row = this.db
      .prepare(`SELECT * FROM booking_profiles WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;

    return row ? this.hydrateRow(row) : null;
  }

  upsertProfile(
    input: Omit<BookingProfile, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): BookingProfile {
    if (!input.consentGiven) {
      throw new Error('Explicit user consent is required before storing or using personal booking preferences.');
    }

    validateNoProhibitedSecrets(input);

    const now = nowIstIso();
    const id = input.id || crypto.randomUUID();
    const existing = this.getProfileById(id);

    const payload: EncryptedProfileData = {
      preferredDarshanTypes: input.preferredDarshanTypes || [],
      preferredSevas: input.preferredSevas || [],
      preferredMonths: input.preferredMonths || [],
      preferredDates: input.preferredDates || [],
      preferredTimeSlots: input.preferredTimeSlots || [],
      pilgrimCount: Math.max(1, Math.min(10, input.pilgrimCount || 2)),
      preferredReportingLocation: input.preferredReportingLocation || 'Tirumala / ATC',
      accommodationPreference: input.accommodationPreference || 'None',
      contactEmail: input.contactEmail,
      telegramChatId: input.telegramChatId,
      notes: input.notes,
    };

    const encryptedPayload = this.encryption.encrypt(JSON.stringify(payload));

    if (input.isDefault) {
      this.db.prepare(`UPDATE booking_profiles SET is_default = 0`).run();
    }

    if (existing) {
      this.db
        .prepare(
          `UPDATE booking_profiles
           SET profile_name = ?, is_default = ?, consent_given = ?, consent_timestamp = ?, encrypted_payload = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.profileName,
          input.isDefault ? 1 : 0,
          input.consentGiven ? 1 : 0,
          input.consentTimestamp || existing.consentTimestamp || now,
          encryptedPayload,
          now,
          id
        );
    } else {
      this.db
        .prepare(
          `INSERT INTO booking_profiles (
            id, profile_name, is_default, consent_given, consent_timestamp, encrypted_payload, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.profileName,
          input.isDefault ? 1 : 0,
          input.consentGiven ? 1 : 0,
          input.consentTimestamp || now,
          encryptedPayload,
          now,
          now
        );
    }

    const saved = this.getProfileById(id)!;
    this.repo
      ?.saveDevoteeProfileFirestore({
        id: saved.id,
        profileName: saved.profileName,
        isDefault: saved.isDefault,
        consentGiven: saved.consentGiven,
        consentTimestamp: saved.consentTimestamp,
        encryptedPayload,
        createdAt: saved.createdAt,
        updatedAt: saved.updatedAt,
      })
      .catch(() => undefined);
    return saved;
  }

  deleteProfile(id: string): boolean {
    const res = this.db.prepare(`DELETE FROM booking_profiles WHERE id = ?`).run(id);
    this.repo?.deleteDevoteeProfileFirestore(id).catch(() => undefined);
    return res.changes > 0;
  }

  private hydrateRow(row: Record<string, unknown>): BookingProfile {
    const decrypted = JSON.parse(
      this.encryption.decrypt(String(row.encrypted_payload))
    ) as EncryptedProfileData;

    return {
      id: String(row.id),
      profileName: String(row.profile_name),
      isDefault: Boolean(row.is_default),
      consentGiven: Boolean(row.consent_given),
      consentTimestamp: row.consent_timestamp ? String(row.consent_timestamp) : null,
      ...decrypted,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
