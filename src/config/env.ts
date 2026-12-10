export interface ClientEnvConfig {
  useFirebase: boolean;
  firebase: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket: string;
    messagingSenderId: string;
    appId: string;
    recaptchaSiteKey: string;
  };
}

function cleanEnv(val: string | undefined): string {
  return typeof val === 'string' ? val.trim() : '';
}

export function getClientEnv(): ClientEnvConfig {
  const apiKey = cleanEnv(import.meta.env.VITE_FIREBASE_API_KEY);
  const projectId = cleanEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID);
  const explicitFirebase = cleanEnv(import.meta.env.VITE_USE_FIREBASE).toLowerCase() === 'true';

  return {
    useFirebase: explicitFirebase && apiKey.length > 0 && projectId.length > 0,
    firebase: {
      apiKey,
      authDomain: cleanEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
      projectId,
      storageBucket: cleanEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
      messagingSenderId: cleanEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
      appId: cleanEnv(import.meta.env.VITE_FIREBASE_APP_ID),
      recaptchaSiteKey: cleanEnv(import.meta.env.VITE_FIREBASE_RECAPTCHA_SITE_KEY),
    },
  };
}
