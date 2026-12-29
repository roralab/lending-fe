/**
 * DTOs of the customer API (app A). These mirror the contract the Java service must implement.
 * Money: integer VND. Rate: percent per year (16.0 = 16% p.a.). Dates: ISO "YYYY-MM-DD"; timestamps: ISO-8601.
 */

export type OnboardingStatus =
  | 'REGISTERED'
  | 'PHONE_VERIFIED'
  | 'EKYC_LOCKED'
  | 'EKYC_PASSED'
  | 'UNDER_REVIEW'
  | 'INFO_REQUESTED'
  | 'VERIFIED'
  | 'REJECTED';

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; details?: Record<string, unknown> };
}

export interface Me {
  customerId: string;
  phone: string;
  email: string;
  fullName: string | null;
  onboardingStatus: OnboardingStatus;
  businessDate: string;
  unreadNotifications: number;
}

export interface RegisterRequest { phone: string; email: string; password: string; acceptTerms: boolean }
export interface OtpChallenge {
  challengeId: string;
  maskedPhone: string;
  expiresInSeconds: number;
  resendAvailableInSeconds: number;
  resendsLeft: number;
  /** The code to use, when this environment has been told to use a known one. */
  code: string | null;
  /** True when no code is asked for: the step verifies itself. */
  autoVerify: boolean;
}

/** How this environment handles the registration code (`OTP_MODE` on customer-api). */
export interface OtpSettings {
  mode: 'random' | 'fixed' | 'off';
  code: string | null;
  autoVerify: boolean;
}

export interface TokenResponse { accessToken: string; expiresIn: number; tokenType: 'Bearer' }

export interface OcrData {
  fullName: string;
  idNumber: string;
  dateOfBirth: string;
  gender: 'MALE' | 'FEMALE';
  expiryDate: string;
  address: string;
}

export interface EkycView {
  idCard: null | { ocr: OcrData; manualData: boolean; confirmed: boolean; frontFileName: string; backFileName: string };
  selfie: null | { faceScore: number; passed: boolean };
  ocrFailures: number;
  canEnterManually: boolean;
  faceAttemptsLeftToday: number;
  lockedUntil: string | null;
  reviewFlags: string[];
}

export type EmploymentType = 'SALARIED' | 'SELF_EMPLOYED' | 'OTHER';
export interface Profile {
  employmentType: EmploymentType;
  occupation: string;
  employerName: string;
  monthlyIncome: number;
  existingMonthlyDebt: number;
  currentAddressSameAsId: boolean;
  currentAddress: string;
}

export type OnboardingDocType = 'INCOME_PROOF' | 'EMPLOYMENT_CONTRACT' | 'RESIDENCE_CONFIRMATION';
export type CollateralDocType =
  | 'LAND_USE_CERTIFICATE'
  | 'PROPERTY_PHOTOS'
  | 'VEHICLE_REGISTRATION'
  | 'VEHICLE_PHOTOS'
  | 'VEHICLE_INSURANCE'
  | 'SPOUSE_CONSENT';
export type DocType = OnboardingDocType | CollateralDocType;

export interface DocumentItem {
  id: string;
  type: DocType;
  fileName: string;
  size: number;
  contentType: string;
  uploadedAt: string;
  /** Uploaded after the latest information request from the bank. */
  afterInfoRequest: boolean;
  /** What the malware scan made of it. Only a CLEAN file is ever stored. */
  scanStatus: 'PENDING' | 'CLEAN' | 'INFECTED';
  /** What a banker said about this one file; null until one has looked at it. */
  review: DocumentReview | null;
}

export interface DocumentReview {
  verdict: 'ACCEPTED' | 'REJECTED';
  reasonCode: string | null;
  /** Already in the customer's words: the API owns this wording, not the app. */
  reason: string;
  note: string | null;
  reviewedAt: string | null;
}

export interface OnboardingView {
  status: OnboardingStatus;
  ekyc: EkycView;
  profile: Profile | null;
  documents: DocumentItem[];
  requiredDocTypes: OnboardingDocType[];
  infoRequest: null | { docTypes: OnboardingDocType[]; note: string; requestedAt: string; round: number };
  rejection: null | { reasonCode: string; message: string };
  submittedAt: string | null;
  verifiedAt: string | null;
  syncing: boolean;
}

export type Product = 'PL' | 'SA' | 'SL';
export type ApplicationStatus =
  | 'SUBMITTED'
  | 'MANUAL_REVIEW'
  | 'ESCALATED'
  | 'APPROVED'
  | 'REJECTED'
  | 'COUNTER_OFFERED'
  | 'WITHDRAWN'
  | 'CANCELLED';

export type CollateralType = 'PROPERTY' | 'CAR';
export type CollateralStatus = 'DECLARED' | 'UNDER_APPRAISAL' | 'APPRAISED' | 'REJECTED' | 'EXPIRED' | 'PLEDGED' | 'RELEASED';

export interface CollateralInput {
  type: CollateralType;
  description: string;
  estimatedValue: number;
  ownership: 'SOLE' | 'JOINT_SPOUSE';
  /** Manufacturing year, cars only. */
  manufactureYear?: number;
  documentIds: string[];
}

export interface CollateralView {
  id: string;
  type: CollateralType;
  description: string;
  estimatedValue: number;
  ownership: 'SOLE' | 'JOINT_SPOUSE';
  manufactureYear?: number;
  status: CollateralStatus;
  documents: DocumentItem[];
  appraisal: null | { value: number; maxLtv: number; maxAmount: number; validUntil: string; appraisedAt: string; note: string };
  rejectionReason: string | null;
  pledge: null | { registrationNo: string; registeredAt: string };
  releasedAt: string | null;
}

export interface QuoteRequest { product: Product; amount: number; termMonths: number; collateralType?: CollateralType }
export interface Quote {
  rate: number;
  emi: number;
  totalInterest: number;
  totalPayable: number;
  fee: number;
  netAmount: number;
  indicativeGrade: string | null;
}

/** A loan the customer began and has not sent. Nothing in it is validated. */
export interface LoanDraft {
  product: Product;
  amount: number | null;
  termMonths: number | null;
  purpose: string | null;
  step: string | null;
  collateral: null | {
    type: string | null;
    description: string | null;
    estimatedValue: number | null;
    manufactureYear: number | null;
    ownership: string | null;
    documentIds: string[] | null;
    documents: DocumentItem[];
  };
  startedAt: string;
  updatedAt: string;
  /** The day it stops being kept, so the screen can say so. */
  keptUntil: string;
}

export type LoanDraftInput = Pick<LoanDraft, 'amount' | 'termMonths' | 'purpose' | 'step'> & {
  collateral: Omit<NonNullable<LoanDraft['collateral']>, 'documents'> | null;
};

export interface LoanRequestInput {
  product: Product;
  amount: number;
  termMonths: number;
  purpose: string;
  collateral?: CollateralInput;
}

export interface Assessment {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'E';
  dti: number;
  outcome: 'AUTO_APPROVED' | 'MANUAL_REVIEW' | 'AUTO_REJECTED';
  reasonCodes: string[];
}

export interface LoanApplication {
  id: string;
  product: Product;
  amount: number;
  termMonths: number;
  purpose: string;
  status: ApplicationStatus;
  createdAt: string;
  updatedAt: string;
  quote: Quote;
  assessment: Assessment | null;
  decision: null | { amount: number; termMonths: number; rate: number; fee: number; decidedAt: string; reasonCode: string | null; message: string | null };
  offer: null | { amount: number; termMonths: number; rate: number; emi: number; expiresOn: string };
  collateral: CollateralView | null;
  contractNo: string | null;
  history: Array<{ status: string; at: string; note?: string }>;
  syncing: boolean;
}

export type ContractStatus = 'PENDING_SIGNATURE' | 'SIGNED' | 'PENDING_DISBURSEMENT' | 'ACTIVE' | 'OVERDUE' | 'SETTLED' | 'CLOSED' | 'EXPIRED';

export interface ScheduleItem {
  no: number;
  dueDate: string;
  principal: number;
  interest: number;
  amount: number;
  paidAmount: number;
  status: 'UPCOMING' | 'DUE' | 'PARTIAL' | 'PAID' | 'OVERDUE';
}

export interface PaymentView {
  id: string;
  type: 'INSTALLMENT' | 'SETTLEMENT';
  amount: number;
  createdAt: string;
  status: 'PROCESSING' | 'COMPLETED';
  allocation: null | { penalty: number; overdueInterest: number; overduePrincipal: number; interest: number; principal: number };
}

export interface Contract {
  contractNo: string;
  applicationId: string;
  product: Product;
  principal: number;
  rate: number;
  termMonths: number;
  fee: number;
  netAmount: number;
  emi: number;
  status: ContractStatus;
  createdAt: string;
  signDeadline: string;
  signedAt: string | null;
  disbursedAt: string | null;
  firstDueDate: string | null;
  outstandingPrincipal: number;
  totalOutstanding: number;
  overdueAmount: number;
  penaltyAccrued: number;
  dpd: number;
  debtGroup: number;
  nextDue: null | { dueDate: string; amount: number };
  schedule: ScheduleItem[];
  payments: PaymentView[];
  collateral: CollateralView | null;
  syncing: boolean;
}

export interface SettlementQuote {
  asOf: string;
  outstandingPrincipal: number;
  accruedInterest: number;
  overdueAmount: number;
  penalty: number;
  feeRate: number;
  fee: number;
  total: number;
}

export interface NotificationItem { id: string; at: string; title: string; body: string; read: boolean; link: string | null }
