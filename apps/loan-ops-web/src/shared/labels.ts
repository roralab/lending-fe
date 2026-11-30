/**
 * Fixed wording for the operations desk. Kept apart from the components so a test can assert the
 * string and a second language has one place to go. Anything the customer reads comes from the
 * services, never from here.
 */

import type { CollateralStatus, ContractStatus, ItemStatus, OrderStatus, PaymentStatus, PaymentType, Product } from '../api/types';

export const TEXT = {
  appName: 'LendFlow operations',
  networkError: 'The loan API could not be reached. Check that it is running and try again.',
  serverError: 'Something went wrong on the bank side. Try again in a moment.',
  forbidden: 'Your role does not allow this action.',
  notFound: 'That record does not exist.',
  signInTitle: 'Sign in to operations',
  signInPassword: 'Sign in',
  queueClear: 'Nothing is waiting. The queue is clear.',
  decidedElsewhere: 'Somebody else acted on this first. The screen now shows the real state.',
  confirmTitle: 'Confirm this',
} as const;

export const CONTRACT_STATUS_LABELS: Record<ContractStatus, string> = {
  PENDING_SIGNATURE: 'Waiting for the customer to sign',
  SIGNED: 'Signed, ready to pay out',
  PENDING_DISBURSEMENT: 'Order waiting for a checker',
  ACTIVE: 'Running',
  OVERDUE: 'Overdue',
  SETTLED: 'Settled early',
  CLOSED: 'Paid off',
  EXPIRED: 'Expired unsigned',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Waiting for a checker',
  APPROVED: 'Approved and paid out',
  REJECTED: 'Refused',
};

export const COLLATERAL_STATUS_LABELS: Record<CollateralStatus, string> = {
  APPRAISED: 'Appraised, not registered',
  PENDING_PLEDGE: 'Registration waiting for a checker',
  PLEDGED: 'Registered as security',
  RELEASED: 'Released',
  EXPIRED: 'Valuation expired',
  REJECTED: 'Not eligible',
};

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  UPCOMING: 'Upcoming',
  DUE: 'Due',
  PARTIAL: 'Part paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  REJECTED: 'Refused',
};

export const PAYMENT_TYPE_LABELS: Record<PaymentType, string> = {
  INSTALLMENT: 'Instalment',
  SETTLEMENT: 'Full repayment',
};

export const PRODUCT_LABELS: Record<Product, string> = {
  PL: 'Personal loan',
  SA: 'Salary advance',
  SL: 'Secured loan',
};

/** Why an order may be refused. The service takes any text; these are the usual ones. */
export const REJECT_REASONS = [
  'The bank account details could not be verified',
  'The contract or its documents need checking first',
  'The security over the collateral is not registered',
  'Something else',
];

export const REFUSAL_HELP: Record<string, string> = {
  MAKER_CHECKER_SAME: 'The person who raised an order cannot approve it. Ask the other maker or a checker.',
  COLLATERAL_NOT_PLEDGED: 'A secured loan cannot be paid out until the security is registered and confirmed.',
  INVALID_TRANSITION: TEXT.decidedElsewhere,
  PAYMENT_NOT_ALLOWED: 'Only a running or overdue loan takes a payment.',
  PAYMENT_EXCEEDS: 'A payment cannot be more than the whole amount outstanding.',
  NOT_FOUND: TEXT.notFound,
  FORBIDDEN: TEXT.forbidden,
};

export const refusalHelp = (code: string | null): string | null => (code ? REFUSAL_HELP[code] ?? null : null);

/** Debt groups of design section 6.9, shown beside the days past due. */
export const DEBT_GROUP_LABELS: Record<number, string> = {
  1: '1 — up to 9 days',
  2: '2 — 10 to 90 days',
  3: '3 — 91 to 180 days',
  4: '4 — 181 to 360 days',
  5: '5 — over 360 days',
};
