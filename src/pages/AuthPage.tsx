import type React from 'react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { useToast } from '@/contexts/ToastContext';
import { toSafeUserError } from '@/utils/errors';
import { DEMO_PASSWORD } from '@/services/demo/seedData';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FormField, Input } from '@/components/ui/FormControls';

export default function AuthPage(): React.ReactElement {
  const { loginWithEmail, registerWithEmail, loginWithGoogle } = useAuth();
  const { auth, mode } = useServices();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const redirectTo = (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const [tab, setTab] = useState<'login' | 'register' | 'reset'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.SyntheticEvent): Promise<void> => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (tab === 'login') {
        await loginWithEmail(email, password);
        notify({ title: 'Signed in to FINDORA', tone: 'success' });
        void navigate(redirectTo);
      } else if (tab === 'register') {
        await registerWithEmail(displayName, email, password);
        notify({
          title: 'Account created',
          description: 'Please verify your email from your dashboard.',
          tone: 'success',
        });
        void navigate(redirectTo);
      } else {
        await auth.sendPasswordReset(email);
        notify({
          title: 'Password recovery requested',
          description: 'If an account matches this email, recovery instructions were sent.',
          tone: 'info',
        });
        setTab('login');
      }
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      await loginWithGoogle();
      notify({ title: 'Signed in with Google', tone: 'success' });
      void navigate(redirectTo);
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoQuickSignIn = async (demoEmail: string): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      await loginWithEmail(demoEmail, DEMO_PASSWORD);
      notify({ title: 'Signed in to Demo Account', tone: 'success' });
      void navigate(redirectTo);
    } catch (err) {
      setError(toSafeUserError(err).userMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div className="text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-700 text-white">
          <ShieldCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <h1 className="mt-3 text-2xl font-extrabold text-slate-900">Sign in to FINDORA</h1>
        <p className="mt-1 text-sm text-slate-600">
          Secure authentication required for publishing reports, verification, and recovery chat.
        </p>
      </div>

      <Card className="space-y-5">
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1"
        >
          {(['login', 'register', 'reset'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setError(null);
              }}
              className={`min-h-10 rounded-lg text-xs font-bold capitalize transition-colors ${
                tab === key
                  ? 'bg-white text-indigo-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {key === 'reset' ? 'Reset' : key}
            </button>
          ))}
        </div>

        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-900"
          >
            {error}
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {tab === 'register' ? (
            <FormField id="auth-name" label="Full Name" required>
              {(aria) => (
                <Input
                  {...aria}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Maya Lin"
                />
              )}
            </FormField>
          ) : null}

          <FormField id="auth-email" label="Email Address" required>
            {(aria) => (
              <Input
                {...aria}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            )}
          </FormField>

          {tab !== 'reset' ? (
            <FormField
              id="auth-password"
              label="Password"
              hint={
                tab === 'register'
                  ? 'Min 8 characters, 1 uppercase letter, and 1 number.'
                  : undefined
              }
              required
            >
              {(aria) => (
                <Input
                  {...aria}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              )}
            </FormField>
          ) : null}

          <Button type="submit" className="w-full" loading={loading}>
            {tab === 'login'
              ? 'Sign in with Email'
              : tab === 'register'
                ? 'Create Account'
                : 'Send Recovery Link'}
          </Button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-200" />
          <span className="mx-3 text-xs font-semibold text-slate-500">OR</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <Button
          type="button"
          variant="outline"
          className="w-full"
          loading={loading}
          onClick={() => void handleGoogleSignIn()}
        >
          Continue with Google OAuth
        </Button>

        {mode === 'demo' ? (
          <div className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
            <p className="text-xs font-bold text-indigo-950">Demo Sandbox Quick Accounts</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleDemoQuickSignIn('maya.student@findora.demo')}
              >
                Maya (Owner)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleDemoQuickSignIn('alex.finder@findora.demo')}
              >
                Alex (Finder)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleDemoQuickSignIn('admin.coordinator@findora.demo')}
              >
                Coordinator
              </Button>
            </div>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
