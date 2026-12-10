import { getClientEnv } from '@/config/env';
import type { AppServices } from '@/services/interfaces';
import { createDemoServices } from '@/services/demo/demoServices';
import { createFirebaseServices } from '@/services/firebase/firebaseServices';

export function createAppServices(): AppServices {
  const env = getClientEnv();
  if (env.useFirebase) {
    return createFirebaseServices();
  }
  return createDemoServices({ persist: true });
}
