import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import nodemailer from 'nodemailer';
import { config } from '../config/env.js';
import { DataRepository } from '../db/repository.js';
import {
  BookingProfile,
  NotificationActionStatus,
  NotificationItem,
  NotificationSettings,
  NotificationType,
  ReleaseAnnouncement,
} from '../types/domain.js';
import { logger } from '../utils/logger.js';
import { formatIstHuman, nowIstIso, subtractMinutesIst } from '../utils/timezone.js';

export type NotificationPriority = 'CRITICAL' | 'IMPORTANT' | 'INFORMATIONAL' | 'SYSTEM';

export function getNotificationPriority(type: NotificationType): NotificationPriority {
  if (type === 'release_live') return 'CRITICAL';
  if (type === 'one_day_before' || type === 'thirty_minutes_before' || type === 'schedule_changed') return 'IMPORTANT';
  if (type === 'announcement_detected') return 'INFORMATIONAL';
  return 'SYSTEM';
}

const DEFAULT_SETTINGS: NotificationSettings = {
  oneDayReminder: true,
  thirtyMinReminder: true,
  releaseLiveAlert: true,
  desktopEnabled: true,
  emailEnabled: Boolean(config.smtp.host && config.smtp.to),
  telegramEnabled: Boolean(config.telegram.botToken && config.telegram.chatId),
};

export type DesktopEventListener = (notification: NotificationItem) => void;

export class NotificationManager {
  private listeners = new Set<DesktopEventListener>();

  constructor(
    private readonly db: DatabaseSync,
    private readonly repo?: DataRepository
  ) {}

  subscribe(listener: DesktopEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getSettingsAsync(): Promise<NotificationSettings> {
    if (this.repo) {
      const fsSettings = await this.repo.getNotificationSettingsFirestore();
      if (fsSettings) {
        return { ...DEFAULT_SETTINGS, ...(fsSettings as Partial<NotificationSettings>) };
      }
    }
    return this.getSettings();
  }

  getSettings(): NotificationSettings {
    const row = this.db
      .prepare(`SELECT value_json FROM app_settings WHERE key = 'notification_settings'`)
      .get() as { value_json: string } | undefined;

    if (!row) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(row.value_json) as Partial<NotificationSettings>) };
  }

  updateSettings(patch: Partial<NotificationSettings>): NotificationSettings {
    const merged = { ...this.getSettings(), ...patch };
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES ('notification_settings', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(merged), nowIstIso());
    this.repo?.saveNotificationSettingsFirestore(merged as unknown as Record<string, unknown>).catch(() => undefined);
    return merged;
  }

  scheduleRemindersForRelease(
    release: ReleaseAnnouncement,
    profile?: BookingProfile | null
  ): NotificationItem[] {
    if (!release.releaseTimestampIst || !release.releaseDate || !release.releaseTime) {
      return [];
    }
    const settings = this.getSettings();
    const created: NotificationItem[] = [];
    const channels: NotificationItem['channels'] = [];
    if (settings.desktopEnabled) channels.push('desktop');
    if (settings.emailEnabled) channels.push('email');
    if (settings.telegramEnabled) channels.push('telegram');
    if (channels.length === 0) channels.push('desktop');

    const prefDate = profile?.preferredDates?.[0] || release.bookingMonth;
    const pilgrims = profile?.pilgrimCount ?? 2;
    const statusLabel =
      release.confirmationStatus === 'confirmed' ? 'Officially Confirmed' : 'Expected (Tentative)';

    if (settings.oneDayReminder) {
      const scheduledFor = subtractMinutesIst(release.releaseTimestampIst, 24 * 60);
      const item = this.createIfNew({
        releaseId: release.id,
        profileId: profile?.id || null,
        type: 'one_day_before',
        title: `TTD Booking Reminder – ${release.serviceName}`,
        message: [
          `Tomorrow at ${release.releaseTime} IST, ${release.serviceName} (${statusLabel}) applications are scheduled to open.`,
          `Preferred date: ${prefDate} | Pilgrims: ${pilgrims} | Service: ${release.serviceName}`,
          `Would you like to prepare for booking?`,
        ].join('\n'),
        channels,
        scheduledFor,
        dedupKey: `${release.id}:one_day_before:${release.releaseDate}`,
      });
      if (item) created.push(item);
    }

    if (settings.thirtyMinReminder) {
      const scheduledFor = subtractMinutesIst(release.releaseTimestampIst, 30);
      const item = this.createIfNew({
        releaseId: release.id,
        profileId: profile?.id || null,
        type: 'thirty_minutes_before',
        title: `30 Minutes Left – ${release.serviceName}`,
        message: `${release.serviceName} booking opens in 30 minutes (${release.releaseTime} IST). Open TTD portal and sign in early.`,
        channels,
        scheduledFor,
        dedupKey: `${release.id}:thirty_minutes_before:${release.releaseDate}`,
      });
      if (item) created.push(item);
    }

    if (settings.releaseLiveAlert) {
      const item = this.createIfNew({
        releaseId: release.id,
        profileId: profile?.id || null,
        type: 'release_live',
        title: `Release Window Open – ${release.serviceName}`,
        message: `${release.serviceName} release time (${formatIstHuman(release.releaseTimestampIst)}) has arrived. Click Confirm to launch the guided booking assistant.`,
        channels,
        scheduledFor: release.releaseTimestampIst,
        dedupKey: `${release.id}:release_live:${release.releaseDate}`,
      });
      if (item) created.push(item);
    }

    return created;
  }

  async notifyImmediate(
    release: ReleaseAnnouncement,
    type: NotificationType,
    title: string,
    message: string,
    profile?: BookingProfile | null
  ): Promise<NotificationItem | null> {
    const settings = this.getSettings();
    const channels: NotificationItem['channels'] = [];
    if (settings.desktopEnabled) channels.push('desktop');
    if (settings.emailEnabled) channels.push('email');
    if (settings.telegramEnabled) channels.push('telegram');
    if (channels.length === 0) channels.push('desktop');

    const item = this.createIfNew({
      releaseId: release.id,
      profileId: profile?.id || null,
      type,
      title,
      message,
      channels,
      scheduledFor: nowIstIso(),
      dedupKey: `${release.id}:${type}:${release.contentHash}`,
    });

    if (item) {
      await this.dispatch(item, profile);
    }
    return item;
  }

  async processDueNotifications(profile?: BookingProfile | null): Promise<NotificationItem[]> {
    const now = new Date().toISOString();
    const rows = this.db
      .prepare(
        `SELECT * FROM notifications
         WHERE sent_at IS NULL
           AND action_status != 'skipped'
           AND scheduled_for <= ?
           AND (snooze_until IS NULL OR snooze_until <= ?)
         ORDER BY scheduled_for ASC`
      )
      .all(now, now) as Record<string, unknown>[];

    const dispatched: NotificationItem[] = [];
    for (const row of rows) {
      const item = this.mapRow(row);
      await this.dispatch(item, profile);
      dispatched.push(item);
    }
    return dispatched;
  }

  async listNotificationsAsync(limit: number = 50): Promise<NotificationItem[]> {
    if (this.repo) {
      const fsDocs = await this.repo.listNotificationsFirestore(limit);
      if (fsDocs && fsDocs.length > 0) {
        return fsDocs as unknown as NotificationItem[];
      }
    }
    return this.listNotifications(limit);
  }

  listNotifications(limit: number = 50): NotificationItem[] {
    const rows = this.db
      .prepare(`SELECT * FROM notifications ORDER BY scheduled_for DESC, created_at DESC LIMIT ?`)
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  handleAction(id: string, action: 'confirm' | 'remind_later' | 'skip', snoozeMinutes: number = 60): NotificationItem | null {
    const statusMap: Record<typeof action, NotificationActionStatus> = {
      confirm: 'confirmed',
      remind_later: 'remind_later',
      skip: 'skipped',
    };
    const snoozeUntil =
      action === 'remind_later'
        ? new Date(Date.now() + snoozeMinutes * 60 * 1000).toISOString()
        : null;

    this.db
      .prepare(`UPDATE notifications SET action_status = ?, snooze_until = ? WHERE id = ?`)
      .run(statusMap[action], snoozeUntil, id);

    const row = this.db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    const updated = row ? this.mapRow(row) : null;
    if (updated) {
      this.repo?.saveNotificationFirestore(updated as unknown as Record<string, unknown> & { id: string }).catch(() => undefined);
    }
    return updated;
  }

  private createIfNew(input: {
    releaseId: string;
    profileId: string | null;
    type: NotificationType;
    title: string;
    message: string;
    channels: NotificationItem['channels'];
    scheduledFor: string;
    dedupKey: string;
  }): NotificationItem | null {
    const existing = this.db
      .prepare(`SELECT id FROM notifications WHERE dedup_key = ?`)
      .get(input.dedupKey);
    if (existing) return null;

    const now = nowIstIso();
    const id = crypto.randomUUID();

    this.db
      .prepare(
        `INSERT INTO notifications (
          id, release_id, profile_id, type, title, message, channels_json, action_status, scheduled_for, dedup_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
      )
      .run(
        id,
        input.releaseId,
        input.profileId,
        input.type,
        input.title,
        input.message,
        JSON.stringify(input.channels),
        input.scheduledFor,
        input.dedupKey,
        now
      );

    const created = this.mapRow(
      this.db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(id) as Record<string, unknown>
    );
    this.repo?.saveNotificationFirestore(created as unknown as Record<string, unknown> & { id: string }).catch(() => undefined);
    return created;
  }

  private async dispatch(item: NotificationItem, profile?: BookingProfile | null): Promise<boolean> {
    const priority = getNotificationPriority(item.type);
    let anyAck = false;

    if (item.channels.includes('desktop') && this.listeners.size > 0) {
      let delivered = 0;
      for (const listener of this.listeners) {
        try {
          listener(item);
          delivered += 1;
        } catch {
          // Ignore broken SSE client
        }
      }
      if (delivered > 0) {
        anyAck = true;
        await this.repo?.recordNotificationAttempt({
          id: crypto.randomUUID(),
          notificationId: item.id,
          channel: 'desktop',
          priority,
          deliveryStatus: 'sent',
          attempt: 1,
          providerAck: `sse_clients:${delivered}`,
          recordedAt: nowIstIso(),
        });
      }
    }

    if (item.channels.includes('email')) {
      const ack = await this.sendEmail(item, profile?.contactEmail || config.smtp.to);
      if (ack) anyAck = true;
    }

    if (item.channels.includes('telegram')) {
      const ack = await this.sendTelegram(item, profile?.telegramChatId || config.telegram.chatId);
      if (ack) anyAck = true;
    }

    if (anyAck) {
      const sentAt = nowIstIso();
      this.db.prepare(`UPDATE notifications SET sent_at = ? WHERE id = ?`).run(sentAt, item.id);
      item.sentAt = sentAt;
    }
    return anyAck;
  }

  private async sendEmail(item: NotificationItem, to?: string): Promise<boolean> {
    if (!config.smtp.host || !to) return false;
    const priority = getNotificationPriority(item.type);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const transporter = nodemailer.createTransport({
          host: config.smtp.host,
          port: config.smtp.port,
          secure: config.smtp.secure,
          auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
        });
        const info = await transporter.sendMail({
          from: config.smtp.from,
          to,
          subject: item.title,
          text: item.message,
        });
        const ack = Array.isArray(info.accepted) && info.accepted.length > 0;
        await this.repo?.recordNotificationAttempt({
          id: crypto.randomUUID(),
          notificationId: item.id,
          channel: 'email',
          priority,
          deliveryStatus: ack ? 'sent' : 'failed',
          attempt,
          providerAck: info.messageId || null,
          recordedAt: nowIstIso(),
        });
        if (ack) return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.repo?.recordNotificationAttempt({
          id: crypto.randomUUID(),
          notificationId: item.id,
          channel: 'email',
          priority,
          deliveryStatus: 'failed',
          attempt,
          errorMessage: msg,
          recordedAt: nowIstIso(),
        });
        logger.warn('Email notification attempt failed', { attempt, error: msg });
      }
    }
    return false;
  }

  private async sendTelegram(item: NotificationItem, chatId?: string): Promise<boolean> {
    if (!config.telegram.botToken || !chatId) return false;
    const priority = getNotificationPriority(item.type);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const url = `https://api.telegram.org/bot${config.telegram.botToken}/sendMessage`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: `*${item.title}*\n\n${item.message}`,
            parse_mode: 'Markdown',
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; result?: { message_id?: number } };
        const ack = Boolean(resp.ok && data.ok);
        await this.repo?.recordNotificationAttempt({
          id: crypto.randomUUID(),
          notificationId: item.id,
          channel: 'telegram',
          priority,
          deliveryStatus: ack ? 'sent' : 'failed',
          attempt,
          providerAck: data.result?.message_id ? `tg_msg:${data.result.message_id}` : null,
          errorMessage: ack ? null : `HTTP ${resp.status}`,
          recordedAt: nowIstIso(),
        });
        if (ack) return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await this.repo?.recordNotificationAttempt({
          id: crypto.randomUUID(),
          notificationId: item.id,
          channel: 'telegram',
          priority,
          deliveryStatus: 'failed',
          attempt,
          errorMessage: msg,
          recordedAt: nowIstIso(),
        });
        logger.warn('Telegram notification attempt failed', { attempt, error: msg });
      }
    }
    return false;
  }

  private async sendSms(item: NotificationItem, toPhone?: string): Promise<boolean> {
    const webhookUrl = process.env.SMS_WEBHOOK_URL?.trim();
    const targetPhone = toPhone || process.env.ALERT_SMS_TO?.trim();
    if (!webhookUrl || !targetPhone) return false;

    const priority = getNotificationPriority(item.type);
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: targetPhone, message: `[TTD Seva Companion] ${item.title}: ${item.message}` }),
      });
      await this.repo?.recordNotificationAttempt({
        id: crypto.randomUUID(),
        notificationId: item.id,
        channel: 'sms',
        priority,
        deliveryStatus: resp.ok ? 'sent' : 'failed',
        attempt: 1,
        providerAck: resp.ok ? `sms_webhook:${resp.status}` : null,
        errorMessage: resp.ok ? null : `HTTP ${resp.status}`,
        recordedAt: nowIstIso(),
      });
      return resp.ok;
    } catch (err) {
      await this.repo?.recordNotificationAttempt({
        id: crypto.randomUUID(),
        notificationId: item.id,
        channel: 'sms',
        priority,
        deliveryStatus: 'failed',
        attempt: 1,
        errorMessage: err instanceof Error ? err.message : String(err),
        recordedAt: nowIstIso(),
      });
      return false;
    }
  }

  async testChannelDelivery(
    channel: 'in_app' | 'email' | 'sms' | 'telegram',
    target?: string
  ): Promise<{ channel: string; configured: boolean; delivered: boolean; detail: string }> {
    const sample: NotificationItem = {
      id: `test-${crypto.randomUUID()}`,
      releaseId: 'channel-test',
      profileId: null,
      type: 'announcement_detected',
      title: 'TTD Seva Companion Test Alert',
      message: 'Verification test notification.',
      channels: [channel === 'in_app' ? 'desktop' : (channel as 'email' | 'telegram')],
      actionStatus: 'pending',
      scheduledFor: nowIstIso(),
      sentAt: null,
      snoozeUntil: null,
      dedupKey: `test-${Date.now()}`,
      createdAt: nowIstIso(),
    };

    if (channel === 'in_app') {
      let deliveredCount = 0;
      for (const listener of this.listeners) {
        try {
          listener(sample);
          deliveredCount += 1;
        } catch {
          // ignore broken listener
        }
      }
      return {
        channel: 'in_app',
        configured: true,
        delivered: deliveredCount > 0,
        detail: deliveredCount > 0 ? `Delivered to ${deliveredCount} active SSE listener(s).` : 'In-app channel ready, but no active SSE browser listener connected right now.',
      };
    }

    if (channel === 'email') {
      const to = target || config.smtp.to;
      if (!config.smtp.host || !to) {
        return { channel: 'email', configured: false, delivered: false, detail: 'SMTP_HOST or ALERT_EMAIL_TO not configured.' };
      }
      const ok = await this.sendEmail(sample, to);
      return { channel: 'email', configured: true, delivered: ok, detail: ok ? 'SMTP accepted message.' : 'SMTP delivery failed.' };
    }

    if (channel === 'telegram') {
      const chatId = target || config.telegram.chatId;
      if (!config.telegram.botToken || !chatId) {
        return { channel: 'telegram', configured: false, delivered: false, detail: 'TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not configured.' };
      }
      const ok = await this.sendTelegram(sample, chatId);
      return { channel: 'telegram', configured: true, delivered: ok, detail: ok ? 'Telegram API acknowledged delivery.' : 'Telegram delivery failed.' };
    }

    const phone = target || process.env.ALERT_SMS_TO?.trim();
    if (!process.env.SMS_WEBHOOK_URL?.trim() || !phone) {
      return { channel: 'sms', configured: false, delivered: false, detail: 'SMS_WEBHOOK_URL or ALERT_SMS_TO not configured.' };
    }
    const ok = await this.sendSms(sample, phone);
    return { channel: 'sms', configured: true, delivered: ok, detail: ok ? 'SMS webhook acknowledged delivery.' : 'SMS delivery failed.' };
  }

  private mapRow(r: Record<string, unknown>): NotificationItem {
    return {
      id: String(r.id),
      releaseId: String(r.release_id),
      profileId: r.profile_id ? String(r.profile_id) : null,
      type: r.type as NotificationType,
      title: String(r.title),
      message: String(r.message),
      channels: JSON.parse(String(r.channels_json)),
      actionStatus: r.action_status as NotificationActionStatus,
      scheduledFor: String(r.scheduled_for),
      sentAt: r.sent_at ? String(r.sent_at) : null,
      snoozeUntil: r.snooze_until ? String(r.snooze_until) : null,
      dedupKey: String(r.dedup_key),
      createdAt: String(r.created_at),
    };
  }
}
