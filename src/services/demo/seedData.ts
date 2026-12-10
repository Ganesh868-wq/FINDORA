import type { ItemReport, PrivateReportSecrets } from '@/types/report';
import type { UserProfile } from '@/types/user';
import type { MatchCandidate } from '@/types/match';
import type {
  HandoverOtpStatus,
  OtpDeliveryChannel,
  OwnershipVerification,
  RecoveryCase,
  RecoveryMessage,
} from '@/types/verification';
import type { AppNotification, AuditLogEntry } from '@/types/notification';
import { fuzzLocationForPublic } from '@/utils/privacy';

export interface DemoUserRecord {
  profile: UserProfile;
  email: string;
  passwordHash: string;
}

export const DEMO_PASSWORD = 'FindoraDemo!1';

export const SEED_USERS: DemoUserRecord[] = [
  {
    email: 'maya.student@findora.demo',
    passwordHash: DEMO_PASSWORD,
    profile: {
      uid: 'user_maya',
      displayName: 'Maya Lin',
      emailVerified: true,
      role: 'user',
      organization: 'State University',
      createdAt: '2026-12-01T09:00:00.000Z',
      updatedAt: '2026-12-01T09:00:00.000Z',
    },
  },
  {
    email: 'alex.finder@findora.demo',
    passwordHash: DEMO_PASSWORD,
    profile: {
      uid: 'user_alex',
      displayName: 'Alex Rivera',
      emailVerified: true,
      role: 'user',
      organization: 'Metro Transit Desk',
      createdAt: '2026-12-01T09:05:00.000Z',
      updatedAt: '2026-12-01T09:05:00.000Z',
    },
  },
  {
    email: 'admin.coordinator@findora.demo',
    passwordHash: DEMO_PASSWORD,
    profile: {
      uid: 'user_admin',
      displayName: 'Jordan Patel (Coordinator)',
      emailVerified: true,
      role: 'admin',
      organization: 'FINDORA Safety & Campus Desk',
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
    },
  },
];

export const SEED_REPORTS: ItemReport[] = [
  {
    id: 'rep_lost_headphones',
    isDemoFixture: true,
    ownerUid: 'user_maya',
    ownerDisplayName: 'Maya L.',
    kind: 'lost',
    status: 'matched',
    title: 'Sony WH-1000XM5 Matte Black Headphones',
    category: 'electronics',
    description:
      'Matte black over-ear wireless headphones in a dark gray fabric hard case. Left near the second-floor quiet study tables.',
    brand: 'Sony',
    primaryColor: 'black',
    secondaryColor: 'gray',
    distinctiveFeatures: ['Small mountain sticker inside case lid', 'USB-C cable in mesh pocket'],
    eventDate: '2026-12-08',
    location: fuzzLocationForPublic(
      37.4275,
      -122.1697,
      'Main Campus Library — 2nd Floor',
      'Library',
    ),
    contactPreference: 'in_app_chat',
    aiAnalysis: {
      analysisId: 'ai_seed_1',
      detectedCategory: 'electronics',
      detectedColors: ['black', 'gray'],
      detectedBrand: 'Sony',
      visualTags: ['black', 'headphones', 'over-ear', 'sony', 'hard-case'],
      shapeAndMaterial: 'Matte polycarbonate over-ear headphones with woven travel case',
      semanticKeywords: [
        'sony',
        'wh-1000xm5',
        'headphones',
        'wireless',
        'black',
        'case',
        'library',
      ],
      publicSummary: 'Matte black Sony over-ear wireless headphones in a gray fabric case.',
      suggestedVerificationPrompts: [
        'What sticker or mark is inside the headphone case?',
        'What items are inside the inner mesh pocket?',
      ],
      confidenceNote: 'Seed fixture analysis from structured report attributes.',
      analyzedAt: '2026-12-08T14:20:00.000Z',
      source: 'deterministic_fallback',
      cached: true,
    },
    createdAt: '2026-12-08T14:20:00.000Z',
    updatedAt: '2026-12-08T14:20:00.000Z',
  },
  {
    id: 'rep_found_headphones',
    isDemoFixture: true,
    ownerUid: 'user_alex',
    ownerDisplayName: 'Alex R.',
    kind: 'found',
    status: 'matched',
    title: 'Black Sony Wireless Over-Ear Headphones in Case',
    category: 'electronics',
    description:
      'Found a pair of black Sony noise-canceling headphones inside a gray zippered case on a reading desk near the science library.',
    brand: 'Sony',
    primaryColor: 'black',
    secondaryColor: 'gray',
    distinctiveFeatures: ['Zippered gray fabric case', 'Light scuff on right earcup'],
    eventDate: '2026-12-08',
    location: fuzzLocationForPublic(37.4282, -122.1704, 'Campus Science Library Wing', 'Library'),
    contactPreference: 'verified_campus_desk',
    handoverPreference: 'Main Library Front Security Desk during daytime hours (9 AM - 6 PM)',
    aiAnalysis: {
      analysisId: 'ai_seed_2',
      detectedCategory: 'electronics',
      detectedColors: ['black', 'gray'],
      detectedBrand: 'Sony',
      visualTags: ['black', 'headphones', 'over-ear', 'sony', 'hard-case'],
      shapeAndMaterial: 'Matte black over-ear headphones with gray zippered hard shell',
      semanticKeywords: ['sony', 'headphones', 'wireless', 'black', 'gray', 'library', 'case'],
      publicSummary: 'Black Sony over-ear wireless headphones found in gray zippered case.',
      suggestedVerificationPrompts: [
        'Describe the sticker inside the case lid.',
        'What cable or adapter is stored inside the pocket?',
      ],
      confidenceNote: 'Seed fixture analysis from structured report attributes.',
      analyzedAt: '2026-12-08T16:10:00.000Z',
      source: 'deterministic_fallback',
      cached: true,
    },
    createdAt: '2026-12-08T16:10:00.000Z',
    updatedAt: '2026-12-08T16:10:00.000Z',
  },
  {
    id: 'rep_lost_backpack',
    isDemoFixture: true,
    ownerUid: 'user_maya',
    ownerDisplayName: 'Maya L.',
    kind: 'lost',
    status: 'active',
    title: 'Navy Herschel Canvas Backpack',
    category: 'wallet_bag',
    description:
      'Navy blue canvas backpack with brown faux-leather straps. Contains a spiral notebook and reusable water bottle.',
    brand: 'Herschel',
    primaryColor: 'navy',
    secondaryColor: 'brown',
    distinctiveFeatures: ['Enamel compass pin on front pocket', 'Reflective bike clip'],
    eventDate: '2026-12-09',
    location: fuzzLocationForPublic(
      37.4419,
      -122.1645,
      'Transit Center Platform B',
      'Transit Station',
    ),
    contactPreference: 'in_app_chat',
    createdAt: '2026-12-09T10:15:00.000Z',
    updatedAt: '2026-12-09T10:15:00.000Z',
  },
  {
    id: 'rep_found_keys',
    isDemoFixture: true,
    ownerUid: 'user_alex',
    ownerDisplayName: 'Alex R.',
    kind: 'found',
    status: 'active',
    title: 'Set of Brass & Silver Keys on Blue Carabiner',
    category: 'keys',
    description:
      'Three house/locker keys attached to a matte blue aluminum carabiner with a small leather fob.',
    primaryColor: 'blue',
    secondaryColor: 'silver',
    distinctiveFeatures: ['3 keys on split ring', 'Blue carabiner'],
    eventDate: '2026-12-09',
    location: fuzzLocationForPublic(37.429, -122.172, 'Student Union Courtyard', 'Campus Plaza'),
    contactPreference: 'public_venue_desk',
    handoverPreference: 'Student Union Lost & Found Counter',
    createdAt: '2026-12-09T12:00:00.000Z',
    updatedAt: '2026-12-09T12:00:00.000Z',
  },
];

export const SEED_PRIVATE_SECRETS: PrivateReportSecrets[] = [
  {
    reportId: 'rep_found_headphones',
    ownerUid: 'user_alex',
    privateSerialOrMark: 'SN-XM5-8841',
    verificationPrompts: [
      {
        id: 'q_hp_1',
        question: 'What small sticker is attached inside the top lid of the headphone case?',
        expectedHintNormalized: 'mountain sticker',
      },
      {
        id: 'q_hp_2',
        question: 'What item is stored inside the inner mesh pocket of the case?',
        expectedHintNormalized: 'usb c cable',
      },
    ],
    updatedAt: '2026-12-08T16:10:00.000Z',
  },
  {
    reportId: 'rep_found_keys',
    ownerUid: 'user_alex',
    verificationPrompts: [
      {
        id: 'q_key_1',
        question: 'What initials or text are stamped on the leather fob?',
        expectedHintNormalized: 'k m',
      },
    ],
    updatedAt: '2026-12-09T12:00:00.000Z',
  },
];

export interface DemoHandoverOtpVaultRecord {
  caseId: string;
  finderUid: string;
  claimantUid: string;
  channel: OtpDeliveryChannel;
  maskedRecipient: string;
  salt: string;
  otpHashHex: string;
  requestedAt: string;
  expiresAtMs: number;
  resendAvailableAtMs: number;
  attemptsUsed: number;
  maxAttempts: number;
  usedAt: string | null;
  status: HandoverOtpStatus;
}

export interface DemoStoreState {
  users: DemoUserRecord[];
  reports: ItemReport[];
  secrets: PrivateReportSecrets[];
  matches: MatchCandidate[];
  verifications: OwnershipVerification[];
  recoveryCases: RecoveryCase[];
  handoverOtps: DemoHandoverOtpVaultRecord[];
  messages: RecoveryMessage[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
  currentUid: string | null;
}
