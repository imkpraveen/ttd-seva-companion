import { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';
import { getFirebaseAdmin } from '../db/firestoreAdmin.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
  };
}

export async function optionalFirebaseAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const fb = getFirebaseAdmin();
    if (fb && token) {
      try {
        const decoded = await fb.auth.verifyIdToken(token);
        req.user = { uid: decoded.uid, email: decoded.email };
      } catch {
        // Invalid token ignored in optional middleware
      }
    }
  }
  next();
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const fb = getFirebaseAdmin();
    if (fb && token) {
      try {
        const decoded = await fb.auth.verifyIdToken(token);
        req.user = { uid: decoded.uid, email: decoded.email };
        next();
        return;
      } catch {
        res.status(401).json({ error: 'Invalid or expired authentication token' });
        return;
      }
    }
  }

  if (config.allowLocalDevAuthBypass) {
    req.user = { uid: 'local-dev-user' };
    next();
    return;
  }

  res.status(401).json({ error: 'Authentication required. Please sign in with Google.' });
}

export function requireSchedulerAuth(req: Request, res: Response, next: NextFunction): void {
  const provided = req.headers['x-scheduler-secret'];
  if (config.schedulerSecret) {
    if (provided !== config.schedulerSecret) {
      res.status(403).json({ error: 'Forbidden: invalid scheduler secret' });
      return;
    }
    next();
    return;
  }

  // In local dev without SCHEDULER_SECRET set, allow localhost calls only
  if (!config.isProduction) {
    next();
    return;
  }

  res.status(403).json({ error: 'Scheduler endpoint requires SCHEDULER_SECRET in production' });
}
