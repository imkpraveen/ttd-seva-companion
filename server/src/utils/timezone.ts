const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function nowIstIso(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.toISOString().replace('Z', '+05:30');
}

export function toIstDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function toIstTimeString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

export function buildIstTimestamp(dateStr: string, timeStr: string): string {
  const cleanTime = /^\d{2}:\d{2}$/.test(timeStr) ? `${timeStr}:00` : '10:00:00';
  return `${dateStr}T${cleanTime}+05:30`;
}

export function formatIstHuman(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d) + ' IST';
}

export function subtractMinutesIst(isoStr: string, minutes: number): string {
  const d = new Date(isoStr);
  const target = new Date(d.getTime() - minutes * 60 * 1000);
  const ist = new Date(target.getTime() + IST_OFFSET_MS);
  return ist.toISOString().replace('Z', '+05:30');
}
