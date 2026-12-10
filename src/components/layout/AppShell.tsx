import type React from 'react';
import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Compass,
  LogOut,
  Menu,
  PlusCircle,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServicesContext';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Card';
import { cn } from '@/utils/cn';

const NAV_LINKS = [
  { to: '/browse', label: 'Browse Reports', icon: Search },
  { to: '/report/lost', label: 'Report Lost', icon: Compass },
  { to: '/report/found', label: 'Report Found', icon: PlusCircle },
  { to: '/dashboard', label: 'My Cases', icon: UserCheck },
];

export function AppShell({ children }: { children: React.ReactNode }): React.ReactElement {
  const { session, logout } = useAuth();
  const { mode, notifications } = useServices();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!session) {
      setUnreadCount(0);
      return;
    }
    let active = true;
    void notifications
      .listForUser(session.uid)
      .then((list) => {
        if (active) setUnreadCount(list.filter((n) => !n.read).length);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [session, notifications]);

  const handleLogout = async (): Promise<void> => {
    await logout();
    void navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <a href="#main-content" className="sr-only sr-only-focusable">
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="flex items-center gap-2.5 rounded-lg px-1 py-1 text-slate-900 hover:opacity-90"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-700 text-white shadow-xs">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-base font-extrabold tracking-tight text-slate-950">
                  FINDORA
                </span>
                <span className="block text-[11px] font-medium text-slate-600">
                  AI Lost &amp; Found Detective
                </span>
              </span>
            </Link>

            <Badge
              tone={mode === 'firebase' ? 'emerald' : 'indigo'}
              className="hidden sm:inline-flex"
            >
              {mode === 'firebase' ? 'Firebase Live' : 'Demo Sandbox'}
            </Badge>
          </div>

          <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-indigo-50 text-indigo-800'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950',
                  )
                }
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </NavLink>
            ))}

            {session && (session.role === 'admin' || session.role === 'moderator') ? (
              <NavLink
                to="/admin"
                className={({ isActive }) =>
                  cn(
                    'inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-amber-50 text-amber-900'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950',
                  )
                }
              >
                Safety Desk
              </NavLink>
            ) : null}
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {session ? (
              <>
                <Link
                  to="/dashboard"
                  aria-label={`Open notifications and dashboard (${unreadCount} unread)`}
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 ? (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-indigo-700 px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  ) : null}
                </Link>
                <div className="text-right">
                  <p className="text-xs font-bold text-slate-900">{session.displayName}</p>
                  <p className="text-[11px] text-slate-600">{session.role}</p>
                </div>
                <Button variant="outline" size="sm" onClick={() => void handleLogout()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </>
            ) : (
              <Link to="/auth">
                <Button size="sm">Sign in</Button>
              </Link>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 md:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {mobileMenuOpen ? (
          <nav
            id="mobile-nav-panel"
            aria-label="Mobile navigation"
            className="border-t border-slate-200 bg-white px-4 py-3 md:hidden"
          >
            <div className="flex flex-col gap-1">
              {NAV_LINKS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold',
                      isActive
                        ? 'bg-indigo-50 text-indigo-800'
                        : 'text-slate-700 hover:bg-slate-100',
                    )
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </NavLink>
              ))}
              {session ? (
                <Button
                  variant="outline"
                  className="mt-2 justify-start"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void handleLogout();
                  }}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out ({session.displayName})
                </Button>
              ) : (
                <Link to="/auth" onClick={() => setMobileMenuOpen(false)} className="mt-2">
                  <Button className="w-full">Sign in</Button>
                </Link>
              )}
            </div>
          </nav>
        ) : null}
      </header>

      <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        {children}
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-600">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            <strong className="font-semibold text-slate-900">FINDORA</strong> — Lost Something? Let
            AI Bring It Back. Privacy-first recovery with approximate locations &amp; private
            ownership verification.
          </p>
          <p>Powered by Firebase, Google Gemini, Leaflet &amp; OpenStreetMap.</p>
        </div>
      </footer>
    </div>
  );
}
