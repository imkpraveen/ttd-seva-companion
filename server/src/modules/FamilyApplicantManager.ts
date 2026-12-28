import crypto from 'node:crypto';
import type { DataRepository } from '../db/repository.js';
import { logger } from '../utils/logger.js';
import { validateNoProhibitedSecrets } from './UserPreferenceManager.js';
import { nowIstIso } from '../utils/timezone.js';

export type ApplicantIdProofType = 'Aadhaar_Masked' | 'Passport' | 'VoterID' | 'PAN' | 'DrivingLicense';

export interface FamilyApplicantProfile {
  id: string;
  ownerId: string;
  ttdAccountId: string;
  accountRole: 'primary' | 'secondary';
  fullName: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  idProofType: ApplicantIdProofType;
  idProofLast4: string;
  contactPhone: string;
  contactEmail: string;
  isOwner: boolean;
  consentGiven: boolean;
  createdAt: string;
  updatedAt: string;
}

function applicantStorageKey(id: string): string {
  return `applicant_${id}`;
}

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export class FamilyApplicantManager {
  constructor(private readonly repo: DataRepository) {}

  async listApplicants(ownerId: string, ttdAccountId?: string): Promise<FamilyApplicantProfile[]> {
    const all = await this.repo.listBookingSessions<FamilyApplicantProfile>(ownerId, 100);
    return all
      .filter((item) => Boolean(item && 'idProofType' in item && 'fullName' in item))
      .filter((item) => !ttdAccountId || item.ttdAccountId === ttdAccountId);
  }

  async getApplicant(id: string, ownerId: string): Promise<FamilyApplicantProfile | null> {
    const item = await this.repo.getBookingSession<FamilyApplicantProfile>(applicantStorageKey(id));
    if (!item || item.ownerId !== ownerId || !('idProofType' in item)) return null;
    return item;
  }

  async upsertApplicant(input: {
    id?: string;
    ownerId: string;
    ttdAccountId: string;
    accountRole: 'primary' | 'secondary';
    fullName: string;
    age: number;
    gender: 'Male' | 'Female' | 'Other';
    idProofType: ApplicantIdProofType;
    idProofLast4: string;
    contactPhone: string;
    contactEmail: string;
    isOwner?: boolean;
    consentGiven: boolean;
  }): Promise<FamilyApplicantProfile> {
    if (!input.consentGiven) {
      throw new Error('Explicit user consent is required before saving applicant details.');
    }
    validateNoProhibitedSecrets(input);

    // Reject full 12-digit Aadhaar numbers explicitly
    const cleanId = input.idProofLast4.replace(/\s+/g, '');
    if (/^\d{12}$/.test(cleanId)) {
      throw new Error('Security Policy: Full 12-digit Aadhaar numbers are prohibited. Provide only the last 4 digits.');
    }

    const id = input.id || crypto.randomUUID();
    const existing = await this.getApplicant(id, input.ownerId);
    const now = nowIstIso();

    const profile: FamilyApplicantProfile = {
      id,
      ownerId: input.ownerId,
      ttdAccountId: input.ttdAccountId,
      accountRole: input.accountRole,
      fullName: input.fullName.trim(),
      age: Math.max(1, Math.min(120, Math.floor(input.age))),
      gender: input.gender,
      idProofType: input.idProofType,
      idProofLast4: cleanId.slice(-4),
      contactPhone: input.contactPhone.includes('*') ? input.contactPhone : maskPhone(input.contactPhone),
      contactEmail: input.contactEmail.trim(),
      isOwner: input.isOwner ?? input.accountRole === 'primary',
      consentGiven: true,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    await this.repo.saveBookingSession(
      applicantStorageKey(id),
      input.ownerId,
      input.ttdAccountId,
      'APPLICANT_PROFILE',
      profile,
      now
    );

    logger.info('Saved applicant profile', {
      ownerId: input.ownerId,
      applicantId: id,
      accountRole: input.accountRole,
      ttdAccountId: input.ttdAccountId,
    });
    return profile;
  }
}
