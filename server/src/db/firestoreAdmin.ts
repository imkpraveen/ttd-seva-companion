import { App, getApps, initializeApp } from 'firebase-admin/app';
import { Auth, getAuth } from 'firebase-admin/auth';
import { Firestore, getFirestore } from 'firebase-admin/firestore';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config/env.js';
import { logger } from '../utils/logger.js';

let adminApp: App | null = null;
let firestoreDb: Firestore | null = null;
let adminAuth: Auth | null = null;

export function getFirebaseAdmin(): { app: App; auth: Auth; firestore: Firestore } | null {
  if (!config.firebaseProjectId) return null;
  try {
    if (!adminApp) {
      adminApp =
        getApps().length > 0
          ? getApps()[0]
          : initializeApp({ projectId: config.firebaseProjectId });
    }
    if (!adminAuth) {
      adminAuth = getAuth(adminApp);
    }
    if (!firestoreDb) {
      firestoreDb = getFirestore(adminApp, config.firestoreDatabaseId);
    }
    return { app: adminApp, auth: adminAuth, firestore: firestoreDb };
  } catch (err) {
    logger.warn('Firebase Admin initialization unavailable', {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export class DistributedLockManager {
  constructor(private readonly sqliteDb: DatabaseSync) {
    this.sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS monitor_locks (
        lock_id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
  }

  async acquire(lockId: string, ownerId: string, ttlSeconds: number = 300): Promise<boolean> {
    const nowMs = Date.now();
    const expiresAtMs = nowMs + ttlSeconds * 1000;

    if (config.useFirestore) {
      const fb = getFirebaseAdmin();
      if (fb) {
        try {
          const ref = fb.firestore.collection('monitor_locks').doc(lockId);
          return await fb.firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.data() as { ownerId?: string; expiresAtMs?: number } | undefined;
            if (snap.exists && data && (data.expiresAtMs ?? 0) > nowMs && data.ownerId !== ownerId) {
              return false;
            }
            tx.set(ref, { ownerId, expiresAtMs, updatedAt: new Date(nowMs).toISOString() });
            return true;
          });
        } catch (err) {
          logger.warn('Firestore lock fallback to SQLite', {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    const existing = this.sqliteDb
      .prepare(`SELECT owner_id, expires_at FROM monitor_locks WHERE lock_id = ?`)
      .get(lockId) as { owner_id: string; expires_at: number } | undefined;

    if (existing && existing.expires_at > nowMs && existing.owner_id !== ownerId) {
      return false;
    }

    this.sqliteDb
      .prepare(
        `INSERT INTO monitor_locks (lock_id, owner_id, expires_at) VALUES (?, ?, ?)
         ON CONFLICT(lock_id) DO UPDATE SET owner_id = excluded.owner_id, expires_at = excluded.expires_at`
      )
      .run(lockId, ownerId, expiresAtMs);
    return true;
  }

  async release(lockId: string, ownerId: string): Promise<void> {
    if (config.useFirestore) {
      const fb = getFirebaseAdmin();
      if (fb) {
        try {
          const ref = fb.firestore.collection('monitor_locks').doc(lockId);
          await fb.firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            if (snap.exists && snap.data()?.ownerId === ownerId) {
              tx.delete(ref);
            }
          });
        } catch {
          // ignore
        }
      }
    }
    this.sqliteDb
      .prepare(`DELETE FROM monitor_locks WHERE lock_id = ? AND owner_id = ?`)
      .run(lockId, ownerId);
  }
}
