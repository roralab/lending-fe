import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Suspense, lazy } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Spinner } from '@lendflow/ui';
import { ApiError } from '../api/client';
import { AuthProvider } from '../auth/AuthProvider';
import { AppShell, PublicShell } from './Layout';
import { RequireAuth, RequireRole } from './RequireRole';
import { NotFoundPage } from './NotFoundPage';

const SignInPage = lazy(() => import('../features/auth/SignInPage'));
const HomePage = lazy(() => import('../features/home/HomePage'));
const DisbursementQueuePage = lazy(() => import('../features/disbursements/DisbursementQueuePage'));
const ContractsPage = lazy(() => import('../features/contracts/ContractsPage'));
const ContractPage = lazy(() => import('../features/contracts/ContractPage'));
const PledgesPage = lazy(() => import('../features/collateral/PledgesPage'));
const EodPage = lazy(() => import('../features/eod/EodPage'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
      staleTime: 500,
    },
  },
});

const Loading = () => <div style={{ padding: 48, display: 'grid', placeItems: 'center' }}><Spinner /></div>;
const OPS = ['ops_maker', 'ops_checker', 'admin'] as const;

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route element={<PublicShell />}>
                <Route path="sign-in" element={<SignInPage />} />
              </Route>
              <Route path="/" element={<RequireAuth><AppShell /></RequireAuth>}>
                <Route index element={<HomePage />} />
                <Route path="disbursements" element={<RequireRole roles={[...OPS]}><DisbursementQueuePage /></RequireRole>} />
                <Route path="contracts" element={<RequireRole roles={[...OPS]}><ContractsPage /></RequireRole>} />
                <Route path="contracts/:contractNo" element={<RequireRole roles={[...OPS]}><ContractPage /></RequireRole>} />
                <Route path="collateral" element={<RequireRole roles={[...OPS]}><PledgesPage /></RequireRole>} />
                <Route path="end-of-day" element={<RequireRole roles={[...OPS]}><EodPage /></RequireRole>} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
