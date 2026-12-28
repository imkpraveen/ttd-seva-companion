import { auth } from '../firebase';
import {
  BookingProfile,
  BookingRecord,
  GuidedBookingSession,
  NotificationItem,
  NotificationSettings,
  ReleaseAnnouncement,
  SourceCheckStatus,
  TTDServiceItem,
  WorkerHealth,
} from '../types/domain';

export interface KnowledgeArticle {
  id: string;
  category: string;
  title: string;
  summary: string;
  details: string[];
  officialCitation: { title: string; url: string };
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => null) : null;
  const resp = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!resp.ok) {
    const body = await resp.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${resp.status})`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  getHealth: () => request<{ ok: boolean; timezone: string; worker: WorkerHealth }>('/api/health'),
  getKnowledge: () => request<KnowledgeArticle[]>('/api/knowledge'),
  getServices: () => request<TTDServiceItem[]>('/api/services'),
  toggleService: (id: string, enabled: boolean) =>
    request<TTDServiceItem>(`/api/services/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),

  getReleases: (params?: { category?: string; status?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.status) qs.set('status', params.status);
    if (params?.search) qs.set('search', params.search);
    return request<ReleaseAnnouncement[]>(`/api/releases?${qs.toString()}`);
  },
  checkReleasesNow: () =>
    request<{ newAnnouncements: ReleaseAnnouncement[]; changedAnnouncements: ReleaseAnnouncement[]; worker: WorkerHealth }>(
      '/api/releases/check',
      { method: 'POST' }
    ),

  getSources: () => request<SourceCheckStatus[]>('/api/sources'),

  getProfiles: () => request<BookingProfile[]>('/api/profiles'),
  saveProfile: (profile: Partial<BookingProfile> & { profileName: string; consentGiven: boolean }) =>
    request<BookingProfile>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(profile),
    }),
  deleteProfile: (id: string) => request<{ deleted: boolean }>(`/api/profiles/${id}`, { method: 'DELETE' }),

  getNotifications: () => request<NotificationItem[]>('/api/notifications'),
  scheduleReminder: (releaseId: string) =>
    request<{ created: NotificationItem[] }>(`/api/notifications/schedule/${releaseId}`, { method: 'POST' }),
  actOnNotification: (id: string, action: 'confirm' | 'remind_later' | 'skip', snoozeMinutes?: number) =>
    request<NotificationItem>(`/api/notifications/${id}/action`, {
      method: 'POST',
      body: JSON.stringify({ action, snoozeMinutes }),
    }),
  getNotificationSettings: () => request<NotificationSettings>('/api/settings/notifications'),
  updateNotificationSettings: (patch: Partial<NotificationSettings>) =>
    request<NotificationSettings>('/api/settings/notifications', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  startGuidedBooking: (payload: {
    releaseId?: string;
    serviceId: string;
    serviceName: string;
    officialUrl?: string;
    preferredDate?: string;
    pilgrimCount?: number;
    launchBrowser?: boolean;
  }) =>
    request<{ session: GuidedBookingSession; booking: BookingRecord }>('/api/assistant/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  advanceGuidedStep: (
    sessionId: string,
    action: 'mark_auth_done' | 'mark_slot_selected' | 'approve_summary' | 'mark_payment_opened' | 'close'
  ) =>
    request<GuidedBookingSession>(`/api/assistant/${sessionId}/step`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  getBookings: (ttdAccountId?: string) => {
    const qs = ttdAccountId ? `?ttdAccountId=${encodeURIComponent(ttdAccountId)}` : '';
    return request<BookingRecord[]>(`/api/bookings${qs}`);
  },
  updateBooking: (id: string, patch: Partial<BookingRecord>) =>
    request<BookingRecord>(`/api/bookings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  getTTDAccounts: () => request<Array<{
    id: string;
    friendlyName: string;
    accountRole: 'primary' | 'secondary' | 'other';
    gmailAddress: string;
    maskedMobile: string;
    ttdAccountLabel: string;
    gmailOAuthConnected: boolean;
    consentGiven: boolean;
    preferredSevas: string[];
    preferredDarshanTypes: string[];
    pilgrimCount: number;
  }>>('/api/ttd-accounts'),
  saveTTDAccount: (payload: Record<string, unknown>) =>
    request('/api/ttd-accounts', { method: 'POST', body: JSON.stringify(payload) }),
  deleteTTDAccount: (id: string) =>
    request(`/api/ttd-accounts/${id}`, { method: 'DELETE' }),

  askAgent: (query: string) =>
    request<{
      reply: string;
      language: string;
      intent: string;
      toolsUsed?: string[];
      citations?: Array<{ title: string; url: string }>;
      suggestedAction?: {
        type: string;
        serviceId?: string;
        releaseId?: string;
        preferredDate?: string;
      };
    }>('/api/agent/query', {
      method: 'POST',
      body: JSON.stringify({ query }),
    }),
};
