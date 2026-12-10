import type React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import type { UserRole } from '@/types/user';

export interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: readonly UserRole[];
}

export function ProtectedRoute({
  children,
  allowedRoles,
}: ProtectedRouteProps): React.ReactElement {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div role="status" aria-live="polite" className="py-12 text-center text-sm text-slate-600">
        Checking session permissions...
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/auth" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(session.role)) {
    return (
      <div
        role="alert"
        className="mx-auto max-w-lg rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-950"
      >
        <h1 className="text-lg font-bold">Access Restricted</h1>
        <p className="mt-2 text-sm">
          Your account role ({session.role}) does not have permission to access this area.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
