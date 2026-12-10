import type React from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthSession } from '@/types/user';
import { useServices } from './ServicesContext';

interface AuthContextValue {
  session: AuthSession | null;
  loading: boolean;
  loginWithEmail: (email: string, password: string) => Promise<AuthSession>;
  registerWithEmail: (displayName: string, email: string, password: string) => Promise<AuthSession>;
  loginWithGoogle: () => Promise<AuthSession>;
  logout: () => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }): React.ReactElement {
  const { auth } = useServices();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((next) => {
      setSession(next);
      setLoading(false);
    });
    return unsubscribe;
  }, [auth]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const next = await auth.loginWithEmail(email, password);
      setSession(next);
      return next;
    },
    [auth],
  );

  const registerWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      const next = await auth.registerWithEmail(displayName, email, password);
      setSession(next);
      return next;
    },
    [auth],
  );

  const loginWithGoogle = useCallback(async () => {
    const next = await auth.loginWithGoogle();
    setSession(next);
    return next;
  }, [auth]);

  const logout = useCallback(async () => {
    await auth.logout();
    setSession(null);
  }, [auth]);

  const sendVerificationEmail = useCallback(async () => {
    await auth.sendVerificationEmail();
    const refreshed = await auth.getSession();
    setSession(refreshed);
  }, [auth]);

  const value = useMemo(
    () => ({
      session,
      loading,
      loginWithEmail,
      registerWithEmail,
      loginWithGoogle,
      logout,
      sendVerificationEmail,
    }),
    [
      session,
      loading,
      loginWithEmail,
      registerWithEmail,
      loginWithGoogle,
      logout,
      sendVerificationEmail,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}
