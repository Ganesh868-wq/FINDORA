const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function daysBetweenIsoDates(dateA: string, dateB: string): number {
  const timeA = Date.parse(dateA);
  const timeB = Date.parse(dateB);
  if (Number.isNaN(timeA) || Number.isNaN(timeB)) {
    return 999;
  }
  return Math.round(Math.abs(timeA - timeB) / MS_PER_DAY);
}

export function calculateDateProximityScore(deltaDays: number, maxWindowDays = 45): number {
  if (deltaDays === 0) return 1;
  if (deltaDays >= maxWindowDays) return 0;
  return Math.max(0, Math.round((1 - deltaDays / maxWindowDays) * 100) / 100);
}

export function formatReadableDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return isoDateTime;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
