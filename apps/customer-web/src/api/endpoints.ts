import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api, upload } from './client';
import type {
  ApplicationStatus,
  Contract,
  ContractStatus,
  DocType,
  DocumentItem,
  EkycView,
  LoanApplication,
  LoanRequestInput,
  Me,
  NotificationItem,
  OcrData,
  OnboardingView,
  LoanDraft,
  LoanDraftInput,
  OtpChallenge,
  OtpSettings,
  PaymentView,
  Profile,
  Quote,
  QuoteRequest,
  RegisterRequest,
  SettlementQuote,
  TokenResponse,
} from './types';

/* ---------- raw calls ---------- */
export const Api = {
  register: (b: RegisterRequest) => api<OtpChallenge>('POST', '/api/auth/register', b),
  otpSettings: () => api<OtpSettings>('GET', '/api/auth/otp-settings'),
  loanDrafts: () => api<LoanDraft[]>('GET', '/api/loans/drafts'),
  loanDraft: (product: string) => api<LoanDraft | null>('GET', `/api/loans/drafts/${product}`),
  saveLoanDraft: (product: string, body: LoanDraftInput) => api<LoanDraft>('PUT', `/api/loans/drafts/${product}`, body),
  discardLoanDraft: (product: string) => api<void>('DELETE', `/api/loans/drafts/${product}`),
  otpState: (id: string) => api<OtpChallenge>('GET', `/api/auth/otp/${id}`),
  verifyOtp: (challengeId: string, code: string) => api<{ customerId: string; onboardingStatus: string }>('POST', '/api/auth/otp/verify', { challengeId, code }),
  resendOtp: (challengeId: string) => api<OtpChallenge>('POST', '/api/auth/otp/resend', { challengeId }),
  // Password sign-in. Native mode reaches the real backend; mock mode is intercepted by MSW.
  token: (phone: string, password: string) => api<TokenResponse>('POST', '/api/auth/token', { phone, password }),

  me: () => api<Me>('GET', '/api/me'),
  /** A code for a signed-in customer whose number is not verified yet. */
  requestPhoneCode: () => api<OtpChallenge>('POST', '/api/me/phone-verification'),
  onboarding: () => api<OnboardingView>('GET', '/api/onboarding'),
  uploadIdCard: (front: File, back: File) => {
    const f = new FormData(); f.append('front', front); f.append('back', back);
    return api<EkycView>('POST', '/api/ekyc/id-card', f);
  },
  manualIdCard: (b: Omit<OcrData, 'gender'> & { gender?: OcrData['gender'] }) => api<EkycView>('POST', '/api/ekyc/id-card/manual', b),
  confirmIdCard: (b: { fullName: string; dateOfBirth: string }) => api<EkycView>('POST', '/api/ekyc/id-card/confirm', b),
  uploadSelfie: (selfie: File) => {
    const f = new FormData(); f.append('selfie', selfie);
    return api<EkycView>('POST', '/api/ekyc/selfie', f);
  },
  saveProfile: (p: Profile) => api<OnboardingView>('PUT', '/api/profile', p),
  uploadDocument: (type: DocType, file: File, opts: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {}) => {
    const f = new FormData(); f.append('type', type); f.append('file', file);
    return upload<DocumentItem>('/api/documents', f, opts);
  },
  deleteDocument: (id: string) => api<void>('DELETE', `/api/documents/${id}`),
  submitOnboarding: () => api<OnboardingView>('POST', '/api/onboarding/submit'),
  resubmitOnboarding: () => api<OnboardingView>('POST', '/api/onboarding/resubmit'),

  quote: (b: QuoteRequest, signal?: AbortSignal) => api<Quote>('POST', '/api/loans/quote', b, { signal }),
  loans: () => api<LoanApplication[]>('GET', '/api/loans'),
  loan: (id: string) => api<LoanApplication>('GET', `/api/loans/${id}`),
  requestLoan: (b: LoanRequestInput, idempotencyKey: string) => api<LoanApplication>('POST', '/api/loans', b, { idempotencyKey }),
  respondOffer: (id: string, accept: boolean) => api<LoanApplication>('POST', `/api/loans/${id}/offer-response`, { accept }),
  withdraw: (id: string) => api<LoanApplication>('POST', `/api/loans/${id}/withdraw`),

  contracts: () => api<Contract[]>('GET', '/api/contracts'),
  contract: (no: string) => api<Contract>('GET', `/api/contracts/${no}`),
  signOtp: (no: string) => api<OtpChallenge>('POST', `/api/contracts/${no}/sign/otp`),
  sign: (no: string, b: { challengeId: string; code: string; agree: boolean }) => api<Contract>('POST', `/api/contracts/${no}/sign`, b),
  settlementQuote: (no: string) => api<SettlementQuote>('GET', `/api/contracts/${no}/settlement-quote`),
  pay: (b: { contractNo: string; type: 'INSTALLMENT' | 'SETTLEMENT'; amount?: number }, idempotencyKey: string) =>
    api<PaymentView>('POST', '/api/payments', b, { idempotencyKey }),

  notifications: () => api<NotificationItem[]>('GET', '/api/notifications'),
  readAllNotifications: () => api<void>('POST', '/api/notifications/read-all'),
};

/* ---------- query hooks ---------- */
export const qk = {
  me: ['me'] as const,
  onboarding: ['onboarding'] as const,
  loans: ['loans'] as const,
  loan: (id: string) => ['loans', id] as const,
  contracts: ['contracts'] as const,
  contract: (no: string) => ['contracts', no] as const,
  notifications: ['notifications'] as const,
  drafts: ['loan-drafts'] as const,
};

/**
 * How often a screen asks again. Three rules, in this order:
 *
 * 1. Waiting for an event from app B or C (`syncing`): every second, because the design's target
 *    is under two seconds and the `event-delay` fault stretches it to thirty.
 * 2. Waiting for a person — a banker's decision, operations paying the money out: every few
 *    seconds, since that takes as long as it takes.
 * 3. Nothing is pending: stop. An idle screen asks nothing at all and refetches when the window
 *    comes back into focus.
 *
 * `useMe` below is the one exception, and deliberately so: it keeps asking at a steady interval
 * even when nothing is pending. The three rules above are about waiting for one known thing to
 * finish, and `me` is not that. It carries `unreadNotifications` and `businessDate`, which the
 * header shows on every screen and which change without the customer doing anything — a banker
 * decides, or the Lab moves the date. Stopping the poll would leave the badge and the date
 * stale on an idle screen, which is the one place anybody would notice.
 */
const SYNCING_MS = 1000;
const WAITING_FOR_A_PERSON_MS = 4000;

/** An application still waiting on somebody. */
const APPLICATION_OPEN: ApplicationStatus[] = ['SUBMITTED', 'MANUAL_REVIEW', 'ESCALATED', 'COUNTER_OFFERED'];
/** A contract whose next move comes from the bank rather than from the customer. */
const CONTRACT_WAITING: ContractStatus[] = ['PENDING_DISBURSEMENT'];

export const useMe = (enabled = true) => useQuery({ queryKey: qk.me, queryFn: Api.me, enabled, refetchInterval: 15_000 });

export const useOnboarding = () =>
  useQuery({
    queryKey: qk.onboarding,
    queryFn: Api.onboarding,
    refetchInterval: (q) => {
      const view = q.state.data;
      if (!view) return false;
      if (view.syncing) return SYNCING_MS;
      return view.status === 'UNDER_REVIEW' ? WAITING_FOR_A_PERSON_MS : false;
    },
  });

export const useLoans = () =>
  useQuery({
    queryKey: qk.loans,
    queryFn: Api.loans,
    refetchInterval: (q) => {
      const list = q.state.data;
      if (!list?.length) return false;
      if (list.some((a) => a.syncing)) return SYNCING_MS;
      return list.some((a) => APPLICATION_OPEN.includes(a.status)) ? WAITING_FOR_A_PERSON_MS : false;
    },
  });

export const useLoan = (id: string) =>
  useQuery({
    queryKey: qk.loan(id),
    queryFn: () => Api.loan(id),
    refetchInterval: (q) => {
      const a = q.state.data;
      if (!a) return false;
      if (a.syncing) return SYNCING_MS;
      return APPLICATION_OPEN.includes(a.status) ? WAITING_FOR_A_PERSON_MS : false;
    },
  });

export const useLoanDrafts = () =>
  useQuery({
    queryKey: qk.drafts,
    queryFn: Api.loanDrafts,
  });

export const useContracts = () =>
  useQuery({
    queryKey: qk.contracts,
    queryFn: Api.contracts,
    refetchInterval: (q) => {
      const list = q.state.data;
      if (!list?.length) return false;
      if (list.some((k) => k.syncing)) return SYNCING_MS;
      return list.some((k) => CONTRACT_WAITING.includes(k.status)) ? WAITING_FOR_A_PERSON_MS : false;
    },
  });

export const useContract = (no: string) =>
  useQuery({
    queryKey: qk.contract(no),
    queryFn: () => Api.contract(no),
    refetchInterval: (q) => {
      const k = q.state.data;
      if (!k) return false;
      if (k.syncing) return SYNCING_MS;
      return CONTRACT_WAITING.includes(k.status) ? WAITING_FOR_A_PERSON_MS : false;
    },
  });
export const useNotifications = () => useQuery({ queryKey: qk.notifications, queryFn: Api.notifications });

/** Refetches everything when the mock API applies a background event, so the UI reacts immediately. */
export function useRefreshOnMockEvents(eventName: string) {
  const qc = useQueryClient();
  useEffect(() => {
    const h = () => qc.invalidateQueries();
    window.addEventListener(eventName, h);
    return () => window.removeEventListener(eventName, h);
  }, [qc, eventName]);
}
