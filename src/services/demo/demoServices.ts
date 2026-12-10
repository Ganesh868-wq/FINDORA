import type { AppServices } from '@/services/interfaces';
import { DeterministicAIService } from '@/services/ai/deterministicAIService';
import { createDemoAuthService } from './demoAuthService';
import { createDemoMatchRepository } from './demoMatchRepository';
import {
  createDemoAuditRepository,
  createDemoNotificationService,
  createDemoStorageService,
} from './demoMiscServices';
import { createDemoRecoveryRepository } from './demoRecoveryRepository';
import { createDemoReportRepository } from './demoReportRepository';
import { DemoStore } from './demoStore';
import { createDemoVerificationRepository } from './demoVerificationRepository';
import { DEMO_PASSWORD } from './seedData';

export function createDemoServices(
  options: { persist?: boolean; nowProvider?: () => number } = {},
): AppServices & {
  resetDemoState: () => void;
} {
  const store = new DemoStore(options.persist ?? true);
  const nowMsFn = options.nowProvider ?? (() => Date.now());
  const ai = new DeterministicAIService();

  const audit = createDemoAuditRepository(store);
  const notifications = createDemoNotificationService(store);
  const auth = createDemoAuthService(store);
  const storage = createDemoStorageService(store);
  const matches = createDemoMatchRepository(store);
  const reports = createDemoReportRepository({ store, ai, notifications, audit });
  const verifications = createDemoVerificationRepository({ store, notifications, audit });
  const recovery = createDemoRecoveryRepository({ store, notifications, audit, nowMsFn });

  return {
    mode: 'demo',
    auth,
    reports,
    matches,
    verifications,
    recovery,
    notifications,
    storage,
    ai,
    audit,
    resetDemoState: () => store.reset(),
  };
}

export { DEMO_PASSWORD };
