import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { CitizenDashboardPage } from './pages/CitizenDashboardPage';
import { ReportIssuePage } from './pages/ReportIssuePage';
import { AIAnalysisPage } from './pages/AIAnalysisPage';
import { GISMapPage } from './pages/GISMapPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { MaintenancePortalPage } from './pages/MaintenancePortalPage';
import { CitizenTrackingPage } from './pages/CitizenTrackingPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import type { UserRole } from './types/drainwatch';

const queryClient = new QueryClient();

function RequireRole({ roles, children }: { roles: UserRole[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#070D1A] text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace />;
  if (!roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route path="/dashboard" element={<CitizenDashboardPage />} />
                <Route path="/report" element={<ReportIssuePage />} />
                <Route path="/analysis" element={<AIAnalysisPage />} />
                <Route path="/analysis/:id" element={<AIAnalysisPage />} />
                <Route path="/map" element={<GISMapPage />} />
                <Route path="/tracking" element={<CitizenTrackingPage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route
                  path="/maintenance"
                  element={
                    <RequireRole roles={['staff', 'admin']}>
                      <MaintenancePortalPage />
                    </RequireRole>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <RequireRole roles={['admin']}>
                      <AdminDashboardPage />
                    </RequireRole>
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <OfflineIndicator />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
