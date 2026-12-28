export type ServiceCategory =
  | 'darshan'
  | 'arjitha_seva'
  | 'voluntary_seva'
  | 'accommodation'
  | 'festival'
  | 'edip';

export type ConfirmationStatus = 'confirmed' | 'tentative' | 'changed' | 'expired';

export type NotificationType =
  | 'one_day_before'
  | 'thirty_minutes_before'
  | 'release_live'
  | 'announcement_detected'
  | 'schedule_changed';

export type NotificationActionStatus = 'pending' | 'confirmed' | 'remind_later' | 'skipped' | 'sent';

export type BookingStatus = 'draft' | 'in_progress' | 'awaiting_payment' | 'confirmed' | 'failed' | 'cancelled';

export type PaymentStatus = 'unpaid' | 'pending_verification' | 'paid' | 'failed';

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
  bookingMonth: string; // e.g., "2027-01" or "January 2027"
  releaseDate: string; // YYYY-MM-DD in Asia/Kolkata
  releaseTime: string; // HH:mm in Asia/Kolkata
  releaseTimestampIst: string; // ISO string with +05:30
  registrationDeadline?: string | null;
  paymentDeadline?: string | null;
  officialBookingUrl: string;
  sourceUrl: string;
  sourceName: string;
  publishedAt?: string | null;
  lastCheckedAt: string;
  confirmationStatus: ConfirmationStatus;
  confidenceScore: number;
  contentHash: string;
  changeNote?: string | null;
  createdAt: string;
  updatedAt: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  releaseId: string;
  profileId?: string | null;
  type: NotificationType;
  title: string;
  message: string;
  channels: ('desktop' | 'email' | 'telegram')[];
  actionStatus: NotificationActionStatus;
  scheduledFor: string;
  sentAt?: string | null;
  snoozeUntil?: string | null;
  dedupKey: string;
  createdAt: string;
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
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  officialUrl: string;
  confirmationNotes?: string | null;
  createdAt: string;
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
  quietHoursStart?: string;
  quietHoursEnd?: string;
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
