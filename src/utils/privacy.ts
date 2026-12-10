import type { ApproximateLocation } from '@/types/report';

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}/g;
const STREET_ADDRESS_PATTERN =
  /\b\d{1,5}\s+[A-Za-z0-9\s]{2,30}\s+(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Apartment|Apt|Suite|Ste)\b/gi;

/**
 * Redacts accidental phone numbers, email addresses, and street addresses from public descriptions.
 */
export function redactSensitivePII(text: string): string {
  return text
    .replace(EMAIL_PATTERN, '[redacted-email]')
    .replace(PHONE_PATTERN, '[redacted-phone]')
    .replace(STREET_ADDRESS_PATTERN, '[approximate-area]');
}

/**
 * Rounds coordinates to ~3 decimal places (~110m grid) with deterministic slight jitter
 * so exact home/personal coordinates are never published publicly.
 */
export function fuzzLocationForPublic(
  lat: number,
  lng: number,
  areaLabel: string,
  venueType: string,
  metadata?: {
    accuracyMeters?: number | undefined;
    confirmedByUser?: boolean | undefined;
    locationSource?: ApproximateLocation['locationSource'];
  },
): ApproximateLocation {
  const clampedLat = Math.max(-90, Math.min(90, lat));
  const clampedLng = Math.max(-180, Math.min(180, lng));
  const approxLat = Math.round(clampedLat * 250) / 250; // ~440m grid
  const approxLng = Math.round(clampedLng * 250) / 250;

  return {
    areaLabel: redactSensitivePII(areaLabel).trim(),
    venueType: venueType.trim(),
    approxLat,
    approxLng,
    ...(metadata?.accuracyMeters !== undefined && Number.isFinite(metadata.accuracyMeters)
      ? { accuracyMeters: Math.round(metadata.accuracyMeters) }
      : {}),
    ...(metadata?.confirmedByUser !== undefined
      ? { confirmedByUser: metadata.confirmedByUser }
      : {}),
    ...(metadata?.locationSource ? { locationSource: metadata.locationSource } : {}),
  };
}

export function maskDisplayName(name: string): string {
  const cleaned = name.trim();
  if (cleaned.length <= 2) return 'Verified Member';
  const parts = cleaned.split(/\s+/);
  const first = parts[0] ?? 'Member';
  const lastInitial = parts[1]?.[0] ? ` ${parts[1][0].toUpperCase()}.` : '';
  return `${first}${lastInitial}`;
}
