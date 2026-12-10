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

function readEnvString(key: string): string {
  const envMap = import.meta.env as Record<string, unknown>;
  const val = envMap[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function getClientEnv(): ClientEnvConfig {
  const apiKey = readEnvString('VITE_FIREBASE_API_KEY');
  const projectId = readEnvString('VITE_FIREBASE_PROJECT_ID');
  const explicitFirebase = readEnvString('VITE_USE_FIREBASE').toLowerCase() === 'true';

  return {
    useFirebase: explicitFirebase && apiKey.length > 0 && projectId.length > 0,
    firebase: {
      apiKey,
      authDomain: readEnvString('VITE_FIREBASE_AUTH_DOMAIN'),
      projectId,
      storageBucket: readEnvString('VITE_FIREBASE_STORAGE_BUCKET'),
      messagingSenderId: readEnvString('VITE_FIREBASE_MESSAGING_SENDER_ID'),
      appId: readEnvString('VITE_FIREBASE_APP_ID'),
      recaptchaSiteKey: readEnvString('VITE_FIREBASE_RECAPTCHA_SITE_KEY'),
    },
  };
}
