import type { IAuthService } from '@/services/interfaces';
import type { AuthSession, UserProfile } from '@/types/user';
import { loginSchema, registerSchema } from '@/schemas';
import { AppError } from '@/utils/errors';
import { sanitizeText } from '@/utils/sanitization';
import type { DemoStore } from './demoStore';

export function createDemoAuthService(store: DemoStore): IAuthService {
  return {
    async getSession() {
      return store.getCurrentSession();
    },
    onAuthStateChanged(callback) {
      callback(store.getCurrentSession());
      return store.subscribeAuth(callback);
    },
    async loginWithEmail(email, password) {
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid credentials.',
        );
      }
      const user = store
        .getState()
        .users.find((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
      if (!user || user.passwordHash !== parsed.data.password) {
        throw new AppError('UNAUTHORIZED', 'Invalid email or password.');
      }
      store.getState().currentUid = user.profile.uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async registerWithEmail(displayName, email, password) {
      const parsed = registerSchema.safeParse({ displayName, email, password });
      if (!parsed.success) {
        throw new AppError(
          'VALIDATION_ERROR',
          parsed.error.issues[0]?.message ?? 'Invalid registration data.',
        );
      }
      const exists = store
        .getState()
        .users.some((u) => u.email.toLowerCase() === parsed.data.email.toLowerCase());
      if (exists) {
        throw new AppError('CONFLICT', 'An account with this email already exists.');
      }
      const now = new Date().toISOString();
      const uid = `user_${Date.now().toString(36)}`;
      // Security: New registrations are ALWAYS assigned role 'user' (never self-assigned admin).
      const profile: UserProfile = {
        uid,
        displayName: sanitizeText(parsed.data.displayName),
        emailVerified: false,
        role: 'user',
        createdAt: now,
        updatedAt: now,
      };
      store.getState().users.push({
        email: parsed.data.email.toLowerCase(),
        passwordHash: parsed.data.password,
        profile,
      });
      store.getState().currentUid = uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async loginWithGoogle() {
      // Demo OAuth signs in as Maya Lin (verified standard user)
      const maya =
        store.getState().users.find((u) => u.profile.uid === 'user_maya') ??
        store.getState().users[0];
      if (!maya) {
        throw new AppError('SERVICE_UNAVAILABLE', 'No demo account available.');
      }
      store.getState().currentUid = maya.profile.uid;
      store.commit();
      store.emitAuth();
      return store.getCurrentSession() as AuthSession;
    },
    async logout() {
      store.getState().currentUid = null;
      store.commit();
      store.emitAuth();
    },
    async sendVerificationEmail() {
      const session = store.getCurrentSession();
      if (!session) throw new AppError('UNAUTHORIZED', 'Please sign in first.');
      const user = store.getState().users.find((u) => u.profile.uid === session.uid);
      if (user) {
        user.profile.emailVerified = true;
        user.profile.updatedAt = new Date().toISOString();
        store.commit();
        store.emitAuth();
      }
    },
    async sendPasswordReset(email) {
      if (!email.includes('@')) {
        throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
      }
      // Safe generic response (never leaks whether email exists)
    },
    async getProfile(uid) {
      const user = store.getState().users.find((u) => u.profile.uid === uid);
      return user ? { ...user.profile } : null;
    },
  };
}
