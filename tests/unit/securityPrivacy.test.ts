import { describe, expect, it } from 'vitest';
import { createReportSchema, verificationSubmissionSchema } from '@/schemas';
import { fuzzLocationForPublic, maskDisplayName, redactSensitivePII } from '@/utils/privacy';
import { sanitizeText, validateImageFile } from '@/utils/sanitization';
import { assertReportStatusTransition, canTransitionReportStatus } from '@/utils/reportStatus';
import { AppError, toSafeUserError } from '@/utils/errors';

describe('Validation, Privacy, Status Transitions & Error Handling', () => {
  it('validates report schemas and rejects future dates or short descriptions', () => {
    const valid = createReportSchema.safeParse({
      kind: 'lost',
      title: 'Blue Herschel Backpack',
      category: 'wallet_bag',
      description: 'Navy blue canvas backpack left near campus transit platform.',
      primaryColor: 'navy',
      distinctiveFeatures: ['compass pin'],
      eventDate: '2026-12-08',
      location: {
        areaLabel: 'Transit Center',
        venueType: 'Transit Station',
        approxLat: 37.4419,
        approxLng: -122.1645,
      },
      contactPreference: 'in_app_chat',
    });
    expect(valid.success).toBe(true);

    const invalid = createReportSchema.safeParse({
      kind: 'lost',
      title: 'Bag',
      category: 'wallet_bag',
      description: 'Too short',
      primaryColor: 'blue',
      distinctiveFeatures: [],
      eventDate: '2099-01-01',
      location: {
        areaLabel: 'AB',
        venueType: 'X',
        approxLat: 37.4,
        approxLng: -122.1,
      },
      contactPreference: 'in_app_chat',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates verification submission schema', () => {
    const parsed = verificationSubmissionSchema.safeParse({
      matchId: 'm_1',
      answers: [{ questionId: 'q_1', question: 'What sticker?', answer: 'mountain' }],
      additionalProofNote: 'Purchased in October',
    });
    expect(parsed.success).toBe(true);
  });

  it('redacts emails, phones, and street addresses and fuzzes coordinates', () => {
    const redacted = redactSensitivePII(
      'Call me at 555-234-5678 or email test@example.com at 123 Main Street.',
    );
    expect(redacted).not.toContain('555-234-5678');
    expect(redacted).not.toContain('test@example.com');
    expect(redacted).not.toContain('123 Main Street');

    const fuzzed = fuzzLocationForPublic(37.4275123, -122.169789, 'Campus Library', 'Library');
    expect(fuzzed.approxLat).not.toBe(37.4275123);
    expect(maskDisplayName('Maya Lin')).toBe('Maya L.');
  });

  it('sanitizes HTML tags and validates image mime/size constraints', () => {
    expect(sanitizeText('<script>alert(1)</script>Sony Headphones')).toBe(
      'alert(1)Sony Headphones',
    );

    expect(() =>
      validateImageFile({ type: 'image/png', size: 1024, name: 'photo.png' }),
    ).not.toThrow();

    expect(() =>
      validateImageFile({ type: 'application/pdf', size: 1024, name: 'doc.pdf' }),
    ).toThrowError(AppError);

    expect(() =>
      validateImageFile({ type: 'image/jpeg', size: 8 * 1024 * 1024, name: 'huge.jpg' }),
    ).toThrowError(AppError);
  });

  it('enforces valid report status transitions', () => {
    expect(canTransitionReportStatus('active', 'matched')).toBe(true);
    expect(canTransitionReportStatus('recovered', 'active')).toBe(false);
    expect(() => assertReportStatusTransition('recovered', 'active')).toThrow();
  });

  it('maps internal errors to safe user-facing AppError instances', () => {
    const mapped = toSafeUserError(new Error('permission-denied: internal stack trace'));
    expect(mapped.code).toBe('FORBIDDEN');
    expect(mapped.userMessage).not.toContain('stack trace');
  });
});
