import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Spinner } from '@lendflow/ui';
import { AuthProvider } from '../auth/AuthProvider';
import { useRefreshOnMockEvents } from '../api/endpoints';
import { ApiError } from '../api/client';
import { AppShell, PublicShell } from './Layout';
import { RequireAuth } from './RequireAuth';
import { NotFoundPage } from './NotFoundPage';

const LandingPage = lazy(() => import('../features/landing/LandingPage'));
const RegisterPage = lazy(() => import('../features/auth/RegisterPage'));
const VerifyOtpPage = lazy(() => import('../features/auth/VerifyOtpPage'));
const SignInPage = lazy(() => import('../features/auth/SignInPage'));
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'));
const OnboardingRoutes = lazy(() => import('../features/onboarding/OnboardingRoutes'));
const RequestsPage = lazy(() => import('../features/requests/RequestsPage'));
const LoansPage = lazy(() => import('../features/loans/LoansPage'));
const ApplyPage = lazy(() => import('../features/loans/ApplyPage'));
const ApplicationPage = lazy(() => import('../features/loans/ApplicationPage'));
const ContractPage = lazy(() => import('../features/contracts/ContractPage'));
const NotificationsPage = lazy(() => import('../features/notifications/NotificationsPage'));
const ProfilePage = lazy(() => import('../features/profile/ProfilePage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
      staleTime: 500,
    },
  },
});

function MockEventBridge() {
  useRefreshOnMockEvents('lendflow:mock-changed');
  return null;
}

const Loading = () => <div style={{ padding: 48, display: 'grid', placeItems: 'center' }}><Spinner /></div>;

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MockEventBridge />
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route element={<PublicShell />}>
                <Route index element={<LandingPage />} />
                <Route path="register" element={<RegisterPage />} />
                <Route path="register/verify" element={<VerifyOtpPage />} />
                <Route path="sign-in" element={<SignInPage />} />
              </Route>
              <Route path="app" element={<RequireAuth><AppShell /></RequireAuth>}>
                <Route index element={<DashboardPage />} />
                <Route path="requests" element={<RequestsPage />} />
                <Route path="onboarding/*" element={<OnboardingRoutes />} />
                <Route path="loans" element={<LoansPage />} />
                <Route path="loans/apply" element={<ApplyPage />} />
                <Route path="loans/applications/:id" element={<ApplicationPage />} />
                <Route path="contracts/:no" element={<ContractPage />} />
                <Route path="notifications" element={<NotificationsPage />} />
                <Route path="profile" element={<ProfilePage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
              <Route path="home" element={<Navigate to="/" replace />} />
              <Route element={<PublicShell />}>
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
