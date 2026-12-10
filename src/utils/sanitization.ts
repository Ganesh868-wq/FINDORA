import { ALLOWED_IMAGE_MIME_TYPES, MAX_IMAGE_SIZE_BYTES } from '@/config/constants';
import { AppError } from './errors';

const HTML_TAG_REGEX = /<[^>]*>?/gm;

function stripControlChars(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : (value[i] ?? '');
  }
  return out;
}

/**
 * Strips potentially unsafe HTML tags and control characters from user-supplied text.
 */
export function sanitizeText(input: string): string {
  return stripControlChars(input.replace(HTML_TAG_REGEX, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeStringArray(values: readonly string[]): string[] {
  return values
    .map((item) => sanitizeText(item))
    .filter((item) => item.length > 0);
}

export function validateImageFile(file: { type: string; size: number; name: string }): void {
  const isAllowedType = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type);
  if (!isAllowedType) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Unsupported image format. Please upload a JPEG, PNG, or WebP image.',
    );
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Image file size must be greater than 0 and under 5 MB.',
    );
  }
}

export function normalizeForComparison(value: string): string {
  return sanitizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
