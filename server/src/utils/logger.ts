const SENSITIVE_KEYS = [
  'aadhaar',
  'aadhar',
  'password',
  'otp',
  'cvv',
  'card',
  'pin',
  'token',
  'secret',
  'email',
  'phone',
  'mobile',
  'chatid',
];

export function redactSensitive(obj: unknown): unknown {
  if (typeof obj === 'string') {
    return obj
      .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[REDACTED_ID]')
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[REDACTED_EMAIL]');
  }
  if (Array.isArray(obj)) {
    return obj.map(redactSensitive);
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE_KEYS.some((sk) => k.toLowerCase().includes(sk))) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v);
      }
    }
    return out;
  }
  return obj;
}

export const logger = {
  info(message: string, meta?: unknown) {
    const ts = new Date().toISOString();
    if (meta !== undefined) {
      console.log(`[${ts}] [INFO] ${message}`, JSON.stringify(redactSensitive(meta)));
    } else {
      console.log(`[${ts}] [INFO] ${message}`);
    }
  },
  warn(message: string, meta?: unknown) {
    const ts = new Date().toISOString();
    if (meta !== undefined) {
      console.warn(`[${ts}] [WARN] ${message}`, JSON.stringify(redactSensitive(meta)));
    } else {
      console.warn(`[${ts}] [WARN] ${message}`);
    }
  },
  error(message: string, meta?: unknown) {
    const ts = new Date().toISOString();
    if (meta !== undefined) {
      console.error(`[${ts}] [ERROR] ${message}`, JSON.stringify(redactSensitive(meta)));
    } else {
      console.error(`[${ts}] [ERROR] ${message}`);
    }
  },
};
