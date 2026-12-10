import type { AuthSession, UserProfile } from '@/types/user';
import { runStagedMatchingPipeline } from '@/services/matching/matchingEngine';
import { AppError } from '@/utils/errors';
import { SEED_PRIVATE_SECRETS, SEED_REPORTS, SEED_USERS, type DemoStoreState } from './seedData';

const STORAGE_KEY = 'findora_demo_state_v1';

function buildInitialState(): DemoStoreState {
  const reports = SEED_REPORTS.map((r) => ({ ...r }));
  const initialMatches = reports[0]
    ? runStagedMatchingPipeline(reports[0], reports, { executionMode: 'demo_simulation' })
    : [];

  return {
    users: SEED_USERS.map((u) => ({ ...u, profile: { ...u.profile } })),
    reports,
    secrets: SEED_PRIVATE_SECRETS.map((s) => ({
      ...s,
      verificationPrompts: s.verificationPrompts.map((p) => ({ ...p })),
    })),
    matches: initialMatches,
    verifications: [],
    recoveryCases: [],
    handoverOtps: [],
    messages: [],
    notifications: [
      {
        id: 'notif_seed_1',
        recipientUid: 'user_maya',
        type: 'match_found',
        title: 'Potential match found for your headphones',
        message:
          'A found report near Campus Science Library Wing scored high on category, brand, and color.',
        linkTo: '/reports/rep_lost_headphones',
        read: false,
        createdAt: '2026-12-08T16:15:00.000Z',
      },
    ],
    auditLogs: [],
    currentUid: null,
  };
}

export class DemoStore {
  private state: DemoStoreState;
  private readonly authListeners = new Set<(session: AuthSession | null) => void>();
  private readonly persistEnabled: boolean;

  constructor(persist = true) {
    this.persistEnabled = persist;
    this.state = this.loadState();
  }

  private loadState(): DemoStoreState {
    if (!this.persistEnabled || typeof window === 'undefined') {
      return buildInitialState();
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildInitialState();
      const parsed = JSON.parse(raw) as Partial<DemoStoreState>;
      if (!Array.isArray(parsed.reports) || !Array.isArray(parsed.users)) {
        return buildInitialState();
      }
      return {
        ...buildInitialState(),
        ...parsed,
        handoverOtps: Array.isArray(parsed.handoverOtps) ? parsed.handoverOtps : [],
      };
    } catch {
      return buildInitialState();
    }
  }

  private saveState(): void {
    if (!this.persistEnabled || typeof window === 'undefined') {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage quota issues in demo mode
    }
  }

  getState(): DemoStoreState {
    return this.state;
  }

  commit(): void {
    this.saveState();
  }

  reset(): void {
    this.state = buildInitialState();
    this.saveState();
    this.emitAuth();
  }

  subscribeAuth(cb: (session: AuthSession | null) => void): () => void {
    this.authListeners.add(cb);
    return () => {
      this.authListeners.delete(cb);
    };
  }

  emitAuth(): void {
    const session = this.getCurrentSession();
    for (const listener of this.authListeners) {
      listener(session);
    }
  }

  getCurrentSession(): AuthSession | null {
    if (!this.state.currentUid) return null;
    const user = this.state.users.find((u) => u.profile.uid === this.state.currentUid);
    if (!user) return null;
    return {
      uid: user.profile.uid,
      email: user.email,
      displayName: user.profile.displayName,
      emailVerified: user.profile.emailVerified,
      role: user.profile.role,
      ...(user.profile.avatarUrl ? { avatarUrl: user.profile.avatarUrl } : {}),
    };
  }

  requireUser(actorUid: string): UserProfile {
    const record = this.state.users.find((u) => u.profile.uid === actorUid);
    if (!record) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required for this action.');
    }
    return record.profile;
  }
}
