export type UserRole = 'user' | 'moderator' | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  emailVerified: boolean;
  role: UserRole;
  organization?: string;
  avatarUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: UserRole;
  avatarUrl?: string;
}
