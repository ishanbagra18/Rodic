import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AppStateProvider } from './lib/appState';
import { AuthProvider, useAuth } from './lib/auth';
import { AdminPage } from './pages/AdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { EngineerQueuePage } from './pages/EngineerQueuePage';
import { LoginPage } from './pages/LoginPage';
import { NewRfiPage } from './pages/NewRfiPage';
import { PlanUploadPage } from './pages/PlanUploadPage';
import { RfiDetailPage } from './pages/RfiDetailPage';
import { RfiListPage } from './pages/RfiListPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-canvas text-[13px] text-ink-muted">
        Loading workspace...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Layout>{children}</Layout>;
}

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'PM' || user.role === 'ADMIN') return <Navigate to="/dashboard" replace />;
  return <Navigate to="/rfis" replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AppStateProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/" element={<HomeRedirect />} />
              <Route
                path="/rfis"
                element={
                  <ProtectedRoute>
                    <RfiListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/queue"
                element={
                  <ProtectedRoute>
                    <EngineerQueuePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/rfis/new"
                element={
                  <ProtectedRoute>
                    <NewRfiPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/rfis/:id"
                element={
                  <ProtectedRoute>
                    <RfiDetailPage />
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
                path="/plans"
                element={
                  <ProtectedRoute>
                    <PlanUploadPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin"
                element={
                  <ProtectedRoute>
                    <AdminPage />
                  </ProtectedRoute>
                }
              />
            </Routes>
          </BrowserRouter>
        </AppStateProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
