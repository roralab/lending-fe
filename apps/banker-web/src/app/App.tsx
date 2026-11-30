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
const KycQueuePage = lazy(() => import('../features/kyc/KycQueuePage'));
const KycCasePage = lazy(() => import('../features/kyc/KycCasePage'));
const CreditQueuePage = lazy(() => import('../features/credit/CreditQueuePage'));
const ApplicationPage = lazy(() => import('../features/credit/ApplicationPage'));
const AppraisalQueuePage = lazy(() => import('../features/appraisals/AppraisalQueuePage'));
const AppraisalPage = lazy(() => import('../features/appraisals/AppraisalPage'));
const Customer360Page = lazy(() => import('../features/customers/Customer360Page'));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // A refusal is an answer, not a failure worth retrying; a network blip is.
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: true,
      staleTime: 500,
    },
  },
});

const Loading = () => <div style={{ padding: 48, display: 'grid', placeItems: 'center' }}><Spinner /></div>;

const KYC = ['kyc_officer', 'admin'] as const;
const CREDIT = ['credit_officer', 'credit_manager', 'admin'] as const;
const APPRAISAL = ['appraiser', 'credit_officer', 'credit_manager', 'admin'] as const;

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
                <Route path="kyc" element={<RequireRole roles={[...KYC]}><KycQueuePage /></RequireRole>} />
                <Route path="kyc/:caseId" element={<RequireRole roles={[...KYC]}><KycCasePage /></RequireRole>} />
                <Route path="credit" element={<RequireRole roles={[...CREDIT]}><CreditQueuePage /></RequireRole>} />
                <Route path="credit/:applicationId" element={<RequireRole roles={[...CREDIT]}><ApplicationPage /></RequireRole>} />
                <Route path="appraisals" element={<RequireRole roles={[...APPRAISAL]}><AppraisalQueuePage /></RequireRole>} />
                <Route path="appraisals/:appraisalId" element={<RequireRole roles={[...APPRAISAL]}><AppraisalPage /></RequireRole>} />
                <Route path="customers/:customerId" element={<Customer360Page />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
