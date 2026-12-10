import type { ItemCategory } from '@/config/constants';

export type ReportKind = 'lost' | 'found';

export type ReportStatus =
  | 'active'
  | 'matched'
  | 'verification_pending'
  | 'recovered'
  | 'deactivated'
  | 'flagged';

export type ContactPreference = 'in_app_chat' | 'verified_campus_desk' | 'public_venue_desk';

export type LocationSource = 'preset' | 'map_click' | 'live_geolocation';

export interface ApproximateLocation {
  areaLabel: string;
  venueType: string;
  /** Fuzzed coordinates (~250m-500m precision) for public privacy */
  approxLat: number;
  approxLng: number;
  accuracyMeters?: number | undefined;
  confirmedByUser?: boolean | undefined;
  locationSource?: LocationSource | undefined;
}

export interface AIItemAnalysis {
  analysisId: string;
  imageHash?: string | undefined;
  detectedCategory: ItemCategory;
  detectedColors: string[];
  detectedBrand?: string | undefined;
  visualTags: string[];
  shapeAndMaterial: string;
  semanticKeywords: string[];
  /** Non-identifying summary safe to store on the report */
  publicSummary: string;
  /** Suggested verification prompts (never includes raw secrets) */
  suggestedVerificationPrompts: string[];
  confidenceNote: string;
  analyzedAt: string;
  source: 'gemini' | 'deterministic_fallback';
  cached: boolean;
}

export interface ItemReport {
  id: string;
  ownerUid: string;
  ownerDisplayName: string;
  kind: ReportKind;
  status: ReportStatus;
  title: string;
  category: ItemCategory;
  description: string;
  brand?: string;
  primaryColor: string;
  secondaryColor?: string;
  /** Visible details for found items or public summary; private verification secrets are stored separately */
  distinctiveFeatures: string[];
  eventDate: string; // ISO YYYY-MM-DD
  location: ApproximateLocation;
  imageUrl?: string;
  imageAlt?: string;
  contactPreference: ContactPreference;
  handoverPreference?: string;
  aiAnalysis?: AIItemAnalysis;
  isDemoFixture?: boolean | undefined;
  safetyFlagged?: boolean;
  safetyReason?: string;
  createdAt: string;
  updatedAt: string;
}

/** Stored in a private subcollection/vault readable only by report owner & server/admin */
export interface PrivateReportSecrets {
  reportId: string;
  ownerUid: string;
  privateSerialOrMark?: string;
  verificationPrompts: Array<{
    id: string;
    question: string;
    expectedHintNormalized: string;
  }>;
  updatedAt: string;
}

export interface CreateReportInput {
  kind: ReportKind;
  title: string;
  category: ItemCategory;
  description: string;
  brand?: string;
  primaryColor: string;
  secondaryColor?: string;
  distinctiveFeatures: string[];
  eventDate: string;
  location: ApproximateLocation;
  imageUrl?: string;
  imageAlt?: string;
  contactPreference: ContactPreference;
  handoverPreference?: string;
  privateVerification?: {
    privateSerialOrMark?: string;
    questions: Array<{
      question: string;
      expectedAnswer: string;
    }>;
  };
  aiAnalysis?: AIItemAnalysis;
}

export interface ReportFilter {
  kind?: ReportKind | 'all';
  category?: ItemCategory | 'all';
  status?: ReportStatus | 'all';
  searchQuery?: string;
  ownerUid?: string;
  page?: number;
  pageSize?: number;
}

export interface PaginatedReports {
  items: ItemReport[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}
