import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from './auth.js';

export function attachCorrelationId(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const cid = (typeof req.headers['x-correlation-id'] === 'string' && req.headers['x-correlation-id']) || crypto.randomUUID();
  req.correlationId = cid;
  res.setHeader('X-Correlation-Id', cid);
  next();
}

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const timestamps = (hits.get(key) || []).filter((t) => t > cutoff);

    if (timestamps.length >= options.maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please slow down.' });
      return;
    }

    timestamps.push(now);
    hits.set(key, timestamps);
    next();
  };
}
