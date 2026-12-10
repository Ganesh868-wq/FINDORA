export type ItemCategory =
  | 'electronics'
  | 'wallet_bag'
  | 'keys'
  | 'documents_id'
  | 'jewelry_watch'
  | 'clothing'
  | 'accessories'
  | 'books_stationery'
  | 'sports_gear'
  | 'other';

export interface CategoryMeta {
  value: ItemCategory;
  label: string;
  compatibleWith: readonly ItemCategory[];
}

export const ITEM_CATEGORIES: readonly CategoryMeta[] = [
  {
    value: 'electronics',
    label: 'Electronics & Devices',
    compatibleWith: ['electronics', 'accessories'],
  },
  {
    value: 'wallet_bag',
    label: 'Wallets, Bags & Backpacks',
    compatibleWith: ['wallet_bag', 'accessories', 'other'],
  },
  { value: 'keys', label: 'Keys & Keychains', compatibleWith: ['keys', 'accessories'] },
  {
    value: 'documents_id',
    label: 'IDs, Cards & Documents',
    compatibleWith: ['documents_id', 'wallet_bag'],
  },
  {
    value: 'jewelry_watch',
    label: 'Jewelry & Watches',
    compatibleWith: ['jewelry_watch', 'accessories'],
  },
  { value: 'clothing', label: 'Clothing & Footwear', compatibleWith: ['clothing', 'accessories'] },
  {
    value: 'accessories',
    label: 'Glasses, Umbrellas & Accessories',
    compatibleWith: ['accessories', 'electronics', 'jewelry_watch'],
  },
  {
    value: 'books_stationery',
    label: 'Books, Notebooks & Stationery',
    compatibleWith: ['books_stationery', 'other'],
  },
  { value: 'sports_gear', label: 'Sports & Campus Gear', compatibleWith: ['sports_gear', 'other'] },
  {
    value: 'other',
    label: 'Other Personal Items',
    compatibleWith: ['other', 'wallet_bag', 'books_stationery', 'sports_gear'],
  },
] as const;

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_REPORTS_PER_PAGE = 12;
export const DEFAULT_MATCH_RADIUS_KM = 35;
export const DEFAULT_MATCH_DATE_WINDOW_DAYS = 45;
export const VERIFICATION_PASS_THRESHOLD = 0.65;

export const HANDOVER_OTP_LENGTH = 6;
export const HANDOVER_OTP_EXPIRY_MS = 5 * 60 * 1000;
export const HANDOVER_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const HANDOVER_OTP_MAX_ATTEMPTS = 5;

export const MATCH_WEIGHTS = {
  category: 0.2,
  semantic: 0.32,
  attributes: 0.2,
  visual: 0.13,
  location: 0.08,
  date: 0.07,
} as const;

export const CONFIDENCE_BANDS = {
  highMin: 75,
  mediumMin: 55,
  minCandidateThreshold: 32,
} as const;

export const CONTRADICTION_PENALTIES = {
  brandConflictPoints: 12,
  colorConflictPoints: 8,
} as const;
