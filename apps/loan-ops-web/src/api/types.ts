/**
 * The loan-api contract, mirroring `services/loan-api/.../dto/LoanDtos.java` and the enums beside
 * it. App C owns the money: contracts, disbursement, payments and the security over collateral.
 */

export type Product = 'PL' | 'SA' | 'SL';
export type ContractStatus =
  | 'PENDING_SIGNATURE' | 'SIGNED' | 'PENDING_DISBURSEMENT' | 'ACTIVE' | 'OVERDUE'
  | 'SETTLED' | 'CLOSED' | 'EXPIRED';
export type OrderStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type PaymentType = 'INSTALLMENT' | 'SETTLEMENT';
export type PaymentStatus = 'PROCESSING' | 'COMPLETED' | 'REJECTED';
export type PaymentSource = 'CUSTOMER' | 'OPS';
export type CollateralStatus = 'APPRAISED' | 'PENDING_PLEDGE' | 'PLEDGED' | 'RELEASED' | 'EXPIRED' | 'REJECTED';
export type ItemStatus = 'UPCOMING' | 'DUE' | 'PARTIAL' | 'PAID' | 'OVERDUE';

export interface ScheduleRow {
  no: number;
  dueDate: string;
  principal: number;
  interest: number;
  amount: number;
  paidAmount: number;
  status: ItemStatus;
}

export interface Allocation {
  penalty: number | null;
  overdueInterest: number | null;
  overduePrincipal: number | null;
  interest: number | null;
  principal: number | null;
  fee: number | null;
}

export interface PaymentView {
  id: string;
  type: PaymentType;
  source: PaymentSource;
  amount: number;
  valueDate: string;
  status: PaymentStatus;
  allocation: Allocation | null;
  createdAt: string;
  recordedBy: string | null;
  note: string | null;
}

export interface OrderView {
  id: string;
  contractNo: string;
  maker: string | null;
  checker: string | null;
  status: OrderStatus;
  amount: number;
  createdAt: string;
  decidedAt: string | null;
  rejectReason: string | null;
  transactionRef: string | null;
  note: string | null;
}

export interface CollateralView {
  collateralId: string;
  contractNo: string | null;
  customerId: string | null;
  type: string;
  status: CollateralStatus;
  value: number | null;
  maxLtv: number | null;
  maxAmount: number | null;
  validUntil: string | null;
  registrationNo: string | null;
  registeredOn: string | null;
  maker: string | null;
  checker: string | null;
  releasedOn: string | null;
  releaseDueOn: string | null;
  releaseSlaBreached: boolean;
  note: string | null;
}

export interface ContractSummary {
  contractNo: string;
  applicationId: string;
  customerId: string;
  borrowerName: string | null;
  product: Product;
  principal: number;
  rate: number;
  termMonths: number;
  emi: number;
  status: ContractStatus;
  disbursedOn: string | null;
  firstDueDate: string | null;
  outstandingPrincipal: number;
  totalOutstanding: number;
  overdueAmount: number;
  penaltyAccrued: number;
  dpd: number;
  debtGroup: number;
  nextDueDate: string | null;
  signDeadline: string | null;
  /** True while a secured loan is waiting for its security to be registered. */
  collateralPending: boolean;
  /** Where the security stands, or null when the loan is unsecured. */
  collateralStatus: CollateralStatus | null;
}

export interface ContractDetail {
  summary: ContractSummary;
  fee: number;
  netAmount: number;
  createdAt: string;
  signedAt: string | null;
  lastDueDate: string | null;
  schedule: ScheduleRow[];
  payments: PaymentView[];
  disbursements: OrderView[];
  collateral: CollateralView | null;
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

export interface EodRunView {
  businessDate: string;
  status: string;
  contractsProcessed: number;
  statusChanges: number;
  startedAt: string;
  finishedAt: string | null;
  note: string | null;
}

export interface Health {
  status: string;
  service: string;
  businessDate: string;
  pendingOutboxEvents: number;
  checks: Record<string, string>;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fields?: Record<string, string>; details?: Record<string, unknown> };
}

export interface PledgeRequest { registrationNo: string; registeredOn: string; note?: string | null }
export interface PaymentRequest { type: PaymentType; amount?: number | null; note?: string | null }
