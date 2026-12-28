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

function emit(severity: 'INFO' | 'WARNING' | 'ERROR', message: string, meta?: Record<string, unknown>) {
  const entry = {
    severity,
    timestamp: new Date().toISOString(),
    message,
    ...(meta ? (redactSensitive(meta) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(entry);
  if (severity === 'ERROR') console.error(line);
  else if (severity === 'WARNING') console.warn(line);
  else console.log(line);
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>) {
    emit('INFO', message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    emit('WARNING', message, meta);
  },
  error(message: string, meta?: Record<string, unknown>) {
    emit('ERROR', message, meta);
  },
};
