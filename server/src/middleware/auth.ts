import { NextFunction, Request, Response } from 'express';
import { config } from '../config/env.js';
import { getFirebaseAdmin } from '../db/firestoreAdmin.js';
import { logger } from '../utils/logger.js';

export interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email?: string;
  };
  correlationId?: string;
}

export function isAuthorizedOwner(
  uid: string,
  email?: string,
  emailVerified?: boolean,
  ownerUid: string = config.ownerUid,
  ownerEmail: string = config.ownerEmail
): boolean {
  if (ownerUid) {
    return uid === ownerUid;
  }
  if (ownerEmail) {
    return Boolean(emailVerified && email && email.toLowerCase() === ownerEmail.toLowerCase());
  }
  return false;
}

export async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

  if (token) {
    const fb = getFirebaseAdmin();
    if (fb) {
      try {
        const decoded = await fb.auth.verifyIdToken(token);
        if (!isAuthorizedOwner(decoded.uid, decoded.email, decoded.email_verified)) {
          logger.warn('Unauthorized non-owner access attempt blocked', {
            correlationId: req.correlationId,
            path: req.path,
          });
          res.status(403).json({ error: 'Forbidden: this personal agent is restricted to its authorized owner.' });
          return;
        }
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
    req.user = { uid: config.ownerUid || 'local-dev-owner', email: config.ownerEmail };
    next();
    return;
  }

  res.status(401).json({ error: 'Authentication required. Please sign in with your authorized Google account.' });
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

  if (!config.isProduction) {
    next();
    return;
  }

  res.status(403).json({ error: 'Scheduler endpoint requires SCHEDULER_SECRET in production' });
}
