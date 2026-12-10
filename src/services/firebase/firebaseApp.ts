import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
import { getFunctions, type Functions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getClientEnv } from '@/config/env';

export interface FirebaseBundle {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  functions: Functions;
}

let cachedBundle: FirebaseBundle | null = null;

export function getFirebaseBundle(): FirebaseBundle {
  if (cachedBundle) return cachedBundle;
  const env = getClientEnv();
  if (!env.useFirebase) {
    throw new Error('Firebase is disabled in current environment configuration.');
  }

  const existing = getApps()[0];
  const app =
    existing ??
    initializeApp({
      apiKey: env.firebase.apiKey,
      authDomain: env.firebase.authDomain,
      projectId: env.firebase.projectId,
      ...(env.firebase.storageBucket ? { storageBucket: env.firebase.storageBucket } : {}),
      messagingSenderId: env.firebase.messagingSenderId,
      appId: env.firebase.appId,
    });

  if (typeof window !== 'undefined' && env.firebase.recaptchaSiteKey.length > 0) {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(env.firebase.recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }

  cachedBundle = {
    app,
    auth: getAuth(app),
    db: getFirestore(app),
    functions: getFunctions(app),
  };

  return cachedBundle;
}
