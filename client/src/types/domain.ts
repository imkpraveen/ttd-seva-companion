export type ServiceCategory =
  | 'darshan'
  | 'arjitha_seva'
  | 'voluntary_seva'
  | 'accommodation'
  | 'festival'
  | 'edip';

export type ConfirmationStatus = 'confirmed' | 'tentative' | 'changed' | 'needs_verification' | 'expired';

export interface TTDServiceItem {
  id: string;
  name: string;
  teluguName?: string;
  category: ServiceCategory;
  description: string;
  officialUrl: string;
  typicalReleasePattern: string;
  enabled: boolean;
  requiresEdip?: boolean;
}

export interface ReleaseAnnouncement {
  id: string;
  serviceId: string;
  serviceName: string;
  category: ServiceCategory;
  title: string;
  rawText: string;
  language: 'en' | 'te' | 'bilingual';
  bookingMonth: string;
  releaseDate: string | null;
  releaseTime: string | null;
  releaseTimestampIst: string | null;
  registrationDeadline?: string | null;
  paymentDeadline?: string | null;
  officialBookingUrl: string;
  sourceUrl: string;
  sourceName: string;
  publishedAt?: string | null;
  lastCheckedAt: string;
  confirmationStatus: ConfirmationStatus;
  confidenceScore: number;
  changeNote?: string | null;
}

export interface BookingProfile {
  id: string;
  profileName: string;
  isDefault: boolean;
  consentGiven: boolean;
  consentTimestamp?: string | null;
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

export interface NotificationItem {
  id: string;
  releaseId: string;
  profileId?: string | null;
  type: string;
  title: string;
  message: string;
  channels: ('desktop' | 'email' | 'telegram')[];
  actionStatus: 'pending' | 'confirmed' | 'remind_later' | 'skipped' | 'sent';
  scheduledFor: string;
  sentAt?: string | null;
}

export interface BookingRecord {
  id: string;
  releaseId?: string | null;
  profileId?: string | null;
  serviceId: string;
  serviceName: string;
  bookingReference?: string | null;
  darshanOrSevaDate: string;
  reportingTime?: string | null;
  reportingLocation?: string | null;
  pilgrimCount: number;
  status: 'draft' | 'in_progress' | 'awaiting_payment' | 'confirmed' | 'failed' | 'cancelled';
  paymentStatus: 'unpaid' | 'pending_verification' | 'paid' | 'failed';
  officialUrl: string;
  confirmationNotes?: string | null;
  updatedAt: string;
}

export interface SourceCheckStatus {
  sourceUrl: string;
  sourceName: string;
  lastCheckedAt: string;
  lastSuccessAt?: string | null;
  status: 'healthy' | 'degraded' | 'error';
  lastHttpStatus?: number | null;
  itemsFound: number;
  errorMessage?: string | null;
}

export interface NotificationSettings {
  oneDayReminder: boolean;
  thirtyMinReminder: boolean;
  releaseLiveAlert: boolean;
  desktopEnabled: boolean;
  emailEnabled: boolean;
  telegramEnabled: boolean;
}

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
  state: string;
  mode: 'playwright' | 'manual_guided';
  requiresManualAction: boolean;
  manualReason?: string;
  checklist: Array<{ step: string; completed: boolean; note: string }>;
}

export interface WorkerHealth {
  status: 'running' | 'idle' | 'error';
  intervalMinutes: number;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  lastDurationMs?: number | null;
  consecutiveFailures: number;
  totalChecks: number;
}
