import { z } from 'zod';
import { ITEM_CATEGORIES } from '@/config/constants';

const categoryValues = ITEM_CATEGORIES.map((c) => c.value) as [
  (typeof ITEM_CATEGORIES)[number]['value'],
  ...Array<(typeof ITEM_CATEGORIES)[number]['value']>,
];

export const itemCategorySchema = z.enum(categoryValues);

export const approximateLocationSchema = z.object({
  areaLabel: z
    .string()
    .trim()
    .min(3, 'Provide an approximate area or venue label (at least 3 characters).')
    .max(120, 'Area label must be 120 characters or fewer.'),
  venueType: z
    .string()
    .trim()
    .min(2, 'Specify a venue type (e.g., Library, Terminal, Campus).')
    .max(60, 'Venue type must be 60 characters or fewer.'),
  approxLat: z.number().min(-90).max(90),
  approxLng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(100_000).optional(),
  confirmedByUser: z.boolean().optional(),
  locationSource: z.enum(['preset', 'map_click', 'live_geolocation']).optional(),
});

export const privateVerificationQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(6, 'Verification question must be at least 6 characters.')
    .max(200, 'Question must be 200 characters or fewer.'),
  expectedAnswer: z
    .string()
    .trim()
    .min(2, 'Expected answer must be at least 2 characters.')
    .max(160, 'Expected answer must be 160 characters or fewer.'),
});

export const createReportSchema = z.object({
  kind: z.enum(['lost', 'found']),
  title: z
    .string()
    .trim()
    .min(4, 'Item title must be at least 4 characters.')
    .max(100, 'Item title must be 100 characters or fewer.'),
  category: itemCategorySchema,
  description: z
    .string()
    .trim()
    .min(15, 'Please provide at least 15 characters describing the item.')
    .max(1500, 'Description must be 1500 characters or fewer.'),
  brand: z.string().trim().max(60, 'Brand must be 60 characters or fewer.').optional(),
  primaryColor: z
    .string()
    .trim()
    .min(2, 'Primary color is required.')
    .max(40, 'Color name is too long.'),
  secondaryColor: z.string().trim().max(40, 'Color name is too long.').optional(),
  distinctiveFeatures: z
    .array(z.string().trim().min(2).max(100))
    .max(8, 'Up to 8 distinctive features allowed.'),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format.')
    .refine((val) => {
      const parsed = Date.parse(val);
      if (Number.isNaN(parsed)) return false;
      const tomorrow = Date.now() + 24 * 60 * 60 * 1000;
      return parsed <= tomorrow;
    }, 'Date cannot be in the future.'),
  location: approximateLocationSchema,
  imageUrl: z.string().max(2_500_000).optional(),
  imageAlt: z.string().trim().max(200).optional(),
  contactPreference: z.enum(['in_app_chat', 'verified_campus_desk', 'public_venue_desk']),
  handoverPreference: z.string().trim().max(240).optional(),
  privateVerification: z
    .object({
      privateSerialOrMark: z.string().trim().max(120).optional(),
      questions: z.array(privateVerificationQuestionSchema).max(4),
    })
    .optional(),
});

export const verificationSubmissionSchema = z.object({
  matchId: z.string().min(1),
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1),
        question: z.string().min(1),
        answer: z
          .string()
          .trim()
          .min(1, 'Please answer every verification question.')
          .max(300, 'Answer must be 300 characters or fewer.'),
      }),
    )
    .min(1, 'At least one verification answer is required.'),
  additionalProofNote: z
    .string()
    .trim()
    .max(600, 'Additional proof note must be 600 characters or fewer.'),
});

export const handoverPlanSchema = z.object({
  venueName: z
    .string()
    .trim()
    .min(3, 'Choose a public handover venue (at least 3 characters).')
    .max(120),
  publicAreaDescription: z
    .string()
    .trim()
    .min(5, 'Describe the staffed or public meeting area.')
    .max(240),
  scheduledAt: z.string().min(8, 'Select a valid handover date and time.'),
  safetyChecklistConfirmed: z.literal(true, {
    errorMap: () => ({ message: 'Please confirm the public safety handover checklist.' }),
  }),
});

export const handoverOtpVerifySchema = z.object({
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the exact 6-digit numeric OTP code.'),
});

export const recoveryMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(800, 'Message must be 800 characters or fewer.'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

export const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'Display name must be at least 2 characters.')
    .max(60, 'Display name must be 60 characters or fewer.'),
  email: z.string().trim().email('Enter a valid email address.'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .regex(/[A-Z]/, 'Include at least one uppercase letter.')
    .regex(/[0-9]/, 'Include at least one number.'),
});

export const aiAnalysisOutputSchema = z.object({
  detectedCategory: itemCategorySchema,
  detectedColors: z.array(z.string().trim().min(1).max(40)).min(1).max(5),
  detectedBrand: z.string().trim().max(60).optional(),
  visualTags: z.array(z.string().trim().min(1).max(50)).max(12),
  shapeAndMaterial: z.string().trim().max(180),
  semanticKeywords: z.array(z.string().trim().min(1).max(50)).max(15),
  publicSummary: z.string().trim().max(320),
  suggestedVerificationPrompts: z.array(z.string().trim().min(5).max(160)).max(4),
  confidenceNote: z.string().trim().max(200),
});
