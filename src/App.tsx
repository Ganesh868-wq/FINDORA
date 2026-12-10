import type React from 'react';
import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import { ServicesProvider } from '@/contexts/ServicesContext';
import { AuthProvider } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { AppShell } from '@/components/layout/AppShell';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import type { AppServices } from '@/services/interfaces';

const HomePage = lazy(() => import('@/pages/HomePage'));
const BrowseReportsPage = lazy(() => import('@/pages/BrowseReportsPage'));
const ReportLostPage = lazy(() => import('@/pages/ReportLostPage'));
const ReportFoundPage = lazy(() => import('@/pages/ReportFoundPage'));
const ReportDetailPage = lazy(() => import('@/pages/ReportDetailPage'));
const RecoveryCasePage = lazy(() => import('@/pages/RecoveryCasePage'));
const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const AdminModerationPage = lazy(() => import('@/pages/AdminModerationPage'));
const AuthPage = lazy(() => import('@/pages/AuthPage'));

export function AppRoutes(): React.ReactElement {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div
            role="status"
            aria-live="polite"
            className="py-16 text-center text-sm text-slate-600"
          >
            Loading FINDORA view...
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/browse" element={<BrowseReportsPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/reports/:id" element={<ReportDetailPage />} />
          <Route
            path="/report/lost"
            element={
              <ProtectedRoute>
                <ReportLostPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/report/found"
            element={
              <ProtectedRoute>
                <ReportFoundPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/recovery/:caseId"
            element={
              <ProtectedRoute>
                <RecoveryCasePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['admin', 'moderator']}>
                <AdminModerationPage />
              </ProtectedRoute>
            }
          />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

export function App({ services }: { services?: AppServices }): React.ReactElement {
  return (
    <MotionConfig reducedMotion="user">
      <ServicesProvider {...(services ? { services } : {})}>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </ServicesProvider>
    </MotionConfig>
  );
}

export default App;
