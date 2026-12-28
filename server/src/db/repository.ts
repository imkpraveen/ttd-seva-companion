import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/env.js';
import { getFirebaseAdmin } from './firestoreAdmin.js';
import { logger } from '../utils/logger.js';

export interface PersonalMemoryItem {
  id: string;
  ownerId: string;
  memoryKey: string;
  category: 'seva' | 'darshan' | 'dates' | 'pilgrims' | 'travel' | 'notifications' | 'general';
  value: unknown;
  consentGiven: boolean;
  updatedAt: string;
}

export interface AgentMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  language: 'en' | 'te' | 'ta';
  toolsUsed?: string[];
  citations?: Array<{ title: string; url: string }>;
  createdAt: string;
}

export interface SystemHealthMetrics {
  apiHealthy: boolean;
  databaseBackend: 'firestore' | 'sqlite';
  databaseHealthy: boolean;
  aiRequestsTotal: number;
  aiFailuresTotal: number;
  aiLastLatencyMs: number | null;
  monitorRunsTotal: number;
  monitorFailuresTotal: number;
  extractionFailuresTotal: number;
  notificationFailuresTotal: number;
  lastError: string | null;
  updatedAt: string;
}

export class DataRepository {
  constructor(private readonly db: DatabaseSync) {}

  private getFirestore() {
    if (!config.useFirestore) return null;
    return getFirebaseAdmin()?.firestore || null;
  }

  // --- Booking Sessions (never memory-only!) ---
  async saveBookingSession(sessionId: string, ownerId: string, bookingRecordId: string, state: string, payload: unknown, updatedAt: string): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO booking_sessions (session_id, owner_id, booking_record_id, state, payload_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           state = excluded.state, payload_json = excluded.payload_json, updated_at = excluded.updated_at`
      )
      .run(sessionId, ownerId, bookingRecordId, state, JSON.stringify(payload), updatedAt);

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('bookingSessions').doc(sessionId).set(
        { ownerId, bookingRecordId, state, ...(payload as Record<string, unknown>), updatedAt },
        { merge: true }
      );
    }
  }

  async getBookingSession<T>(sessionId: string): Promise<T | null> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const snap = await fs.collection('bookingSessions').doc(sessionId).get();
        if (snap.exists) return snap.data() as T;
      } catch (err) {
        logger.warn('Firestore getBookingSession fallback to SQLite', { error: String(err) });
      }
    }
    const row = this.db
      .prepare(`SELECT payload_json FROM booking_sessions WHERE session_id = ?`)
      .get(sessionId) as { payload_json: string } | undefined;
    return row ? (JSON.parse(row.payload_json) as T) : null;
  }

  async listBookingSessions<T>(ownerId: string, limit: number = 25): Promise<T[]> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const snap = await fs
          .collection('bookingSessions')
          .where('ownerId', '==', ownerId)
          .orderBy('updatedAt', 'desc')
          .limit(limit)
          .get();
        return snap.docs.map((d) => d.data() as T);
      } catch (err) {
        logger.warn('Firestore listBookingSessions fallback to SQLite', { error: String(err) });
      }
    }
    const rows = this.db
      .prepare(`SELECT payload_json FROM booking_sessions WHERE owner_id = ? ORDER BY updated_at DESC LIMIT ?`)
      .all(ownerId, limit) as Array<{ payload_json: string }>;
    return rows.map((r) => JSON.parse(r.payload_json) as T);
  }

  // --- Personal Memory ---
  async upsertMemory(item: PersonalMemoryItem): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO agent_memory (id, owner_id, memory_key, category, value_json, consent_given, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, memory_key) DO UPDATE SET
           category = excluded.category, value_json = excluded.value_json, consent_given = excluded.consent_given, updated_at = excluded.updated_at`
      )
      .run(
        item.id,
        item.ownerId,
        item.memoryKey,
        item.category,
        JSON.stringify(item.value),
        item.consentGiven ? 1 : 0,
        item.updatedAt
      );

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('agentMemory').doc(`${item.ownerId}_${item.memoryKey}`).set(item, { merge: true });
    }
  }

  async listMemory(ownerId: string): Promise<PersonalMemoryItem[]> {
    const fs = this.getFirestore();
    if (fs) {
      try {
        const snap = await fs.collection('agentMemory').where('ownerId', '==', ownerId).get();
        return snap.docs.map((d) => d.data() as PersonalMemoryItem);
      } catch {
        // fallback
      }
    }
    const rows = this.db
      .prepare(`SELECT * FROM agent_memory WHERE owner_id = ? ORDER BY updated_at DESC`)
      .all(ownerId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      ownerId: String(r.owner_id),
      memoryKey: String(r.memory_key),
      category: r.category as PersonalMemoryItem['category'],
      value: JSON.parse(String(r.value_json)),
      consentGiven: Boolean(r.consent_given),
      updatedAt: String(r.updated_at),
    }));
  }

  async deleteMemory(ownerId: string, memoryKey: string): Promise<boolean> {
    const res = this.db
      .prepare(`DELETE FROM agent_memory WHERE owner_id = ? AND memory_key = ?`)
      .run(ownerId, memoryKey);

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('agentMemory').doc(`${ownerId}_${memoryKey}`).delete().catch(() => undefined);
    }
    return res.changes > 0;
  }

  // --- Agent Conversations ---
  async appendConversationMessage(msg: AgentMessageRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO agent_conversations (id, owner_id, role, content, language, tools_json, citations_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.id,
        msg.ownerId,
        msg.role,
        msg.content,
        msg.language,
        JSON.stringify(msg.toolsUsed || []),
        JSON.stringify(msg.citations || []),
        msg.createdAt
      );

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('agentConversations').doc(msg.id).set(msg).catch(() => undefined);
    }
  }

  async listConversationMessages(ownerId: string, limit: number = 30): Promise<AgentMessageRecord[]> {
    const rows = this.db
      .prepare(`SELECT * FROM agent_conversations WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(ownerId, limit) as Array<Record<string, unknown>>;
    return rows.reverse().map((r) => ({
      id: String(r.id),
      ownerId: String(r.owner_id),
      role: r.role as 'user' | 'assistant',
      content: String(r.content),
      language: r.language as 'en' | 'te' | 'ta',
      toolsUsed: r.tools_json ? JSON.parse(String(r.tools_json)) : [],
      citations: r.citations_json ? JSON.parse(String(r.citations_json)) : [],
      createdAt: String(r.created_at),
    }));
  }

  // --- System Health Telemetry ---
  async getSystemHealth(): Promise<SystemHealthMetrics> {
    const row = this.db
      .prepare(`SELECT payload_json FROM system_health WHERE id = 'singleton'`)
      .get() as { payload_json: string } | undefined;
    if (row) {
      return JSON.parse(row.payload_json) as SystemHealthMetrics;
    }
    return {
      apiHealthy: true,
      databaseBackend: config.useFirestore ? 'firestore' : 'sqlite',
      databaseHealthy: true,
      aiRequestsTotal: 0,
      aiFailuresTotal: 0,
      aiLastLatencyMs: null,
      monitorRunsTotal: 0,
      monitorFailuresTotal: 0,
      extractionFailuresTotal: 0,
      notificationFailuresTotal: 0,
      lastError: null,
      updatedAt: new Date().toISOString(),
    };
  }

  async updateSystemHealth(patch: Partial<SystemHealthMetrics>): Promise<SystemHealthMetrics> {
    const current = await this.getSystemHealth();
    const next: SystemHealthMetrics = {
      ...current,
      ...patch,
      databaseBackend: config.useFirestore ? 'firestore' : 'sqlite',
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `INSERT INTO system_health (id, payload_json, updated_at) VALUES ('singleton', ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = excluded.updated_at`
      )
      .run(JSON.stringify(next), next.updatedAt);

    const fs = this.getFirestore();
    if (fs) {
      await fs.collection('systemHealth').doc('singleton').set(next, { merge: true }).catch(() => undefined);
    }
    return next;
  }
}
