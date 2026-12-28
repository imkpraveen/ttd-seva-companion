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

  getWorkflows: () => request<AgenticWorkflow[]>('/api/workflows'),
  createWorkflow: (payload: {
    serviceId: string;
    bookingMonth?: string;
    preferredDate?: string;
    pilgrimCount?: number;
    ttdAccountId?: string;
  }) =>
    request<AgenticWorkflow>('/api/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  stepWorkflow: (workflowId: string, payload: Record<string, unknown>) =>
    request<unknown>(`/api/workflows/${workflowId}/step`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getBrowserSession: (sessionId: string) =>
    request<CloudBrowserSessionInfo>(`/api/browser-sessions/${sessionId}`),
  getBrowserLiveView: (sessionId: string) =>
    request<{ sessionId: string; accountRole: string; liveViewUrl: string; expiresAt: string }>(
      `/api/browser-sessions/${sessionId}/live-view`
    ),
  reconnectBrowserSession: (sessionId: string) =>
    request<CloudBrowserSessionInfo>(`/api/browser-sessions/${sessionId}/reconnect`, {
      method: 'POST',
    }),

  getApplicants: (ttdAccountId?: string) => {
    const qs = ttdAccountId ? `?ttdAccountId=${encodeURIComponent(ttdAccountId)}` : '';
    return request<FamilyApplicantItem[]>(`/api/applicants${qs}`);
  },
  saveApplicant: (payload: Record<string, unknown>) =>
    request<FamilyApplicantItem>('/api/applicants', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAgentTasks: () => request<AgentTaskItem[]>('/api/agent/tasks'),
  advanceAgentTask: (taskId: string, payload: Record<string, unknown>) =>
    request<AgentTaskItem>(`/api/agent/tasks/${taskId}/advance`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  testNotificationChannel: (channel: 'in_app' | 'email' | 'sms' | 'telegram', target?: string) =>
    request<{ channel: string; configured: boolean; delivered: boolean; detail: string }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({ channel, target }),
    }),
};

export interface FamilyApplicantItem {
  id: string;
  ttdAccountId: string;
  accountRole: 'primary' | 'secondary';
  fullName: string;
  age: number;
  gender: 'Male' | 'Female' | 'Other';
  idProofType: string;
  idProofLast4: string;
  contactPhone: string;
  contactEmail: string;
  isOwner: boolean;
}

export interface AgentTaskItem {
  taskId: string;
  serviceId: string;
  serviceName: string;
  cycleKey: string;
  bookingMonth: string;
  ttdAccountId: string;
  ttdAccountName: string;
  accountRole: 'primary' | 'secondary';
  applicantNames: string[];
  selectionPreference: string;
  state: string;
  browserMode: 'MANUAL_HANDOFF';
  officialPortalUrl: string;
  nextAction: string;
  pendingHumanActions: string[];
  approvalRequired: boolean;
  approvalGranted: boolean;
  acknowledgementRef: string | null;
  lotteryResult: string;
  paymentDeadline: string | null;
  bookingReference: string | null;
  timeline: Array<{ from: string | null; to: string; reason: string; at: string }>;
  updatedAt: string;
}

export interface AgenticWorkflow {
  workflowId: string;
  ownerId: string;
  serviceId: string;
  serviceName: string;
  bookingMonth: string;
  preferredDate: string;
  pilgrimCount: number;
  ttdAccountId: string | null;
  ttdAccountName: string | null;
  browserSessionId: string | null;
  state: string;
  officialAmountInr: number | null;
  userApprovedSubmission: boolean;
  bookingReference: string | null;
  confirmationEvidence: string | null;
  history: Array<{ from: string; to: string; timestamp: string; reason: string }>;
  updatedAt: string;
}

export interface CloudBrowserSessionInfo {
  id: string;
  accountRole: string;
  mode: string;
  providerName: string | null;
  liveViewAvailable: boolean;
  status: string;
  pauseReason: string | null;
  pauseMessage: string | null;
  currentUrl: string;
  expiresAt: string;
  lastScreenshotBase64: string | null;
  lastDomSnapshot: {
    title: string;
    statusCode: number | null;
    detectedPrompt: string | null;
    availableDates: string[];
    bookingReference: string | null;
    displayedAmountInr: number | null;
    textExcerpt: string;
  } | null;
}

