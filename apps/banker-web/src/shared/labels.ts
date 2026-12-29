/**
 * Fixed wording for the workbench. Kept apart from the components for the same reason app A keeps
 * `messages.ts`: a test asserts on the string, so the string lives in one place.
 *
 * Anything the customer will read comes from the API, not from here — `banker-api` owns that
 * wording (`platform-common/.../msg/Msg.java` and `ReasonText.java`).
 */

import type {
  AppraisalStatus, ApplicationStatus, AutoOutcome, CaseStatus, CollateralType, DocReviewReason, DocType,
  Grade, KycRejectionReason, LoanRejectionReason, Ownership, Priority, Product, ScanStatus,
} from '../api/types';

export const TEXT = {
  appName: 'LendFlow workbench',
  networkError: 'The banker API could not be reached. Check that it is running and try again.',
  serverError: 'Something went wrong on the bank side. Try again in a moment.',
  forbidden: 'Your role does not allow this action.',
  notFound: 'That record does not exist.',
  signInTitle: 'Sign in to the workbench',
  signInPassword: 'Sign in',
  signedOut: 'You are signed out.',
  sessionExpired: 'Your session expired. Sign in again.',
  queueClear: 'Nothing is waiting. The queue is clear.',
  decidedElsewhere: 'Another banker decided this case first. The screen now shows the real state.',
  reloadCase: 'Reload the case',
  expiredLink: 'That link has expired. Links are good for ten minutes; reload the case for new ones.',
  confirmTitle: 'Confirm this decision',
  whatCustomerSees: 'What the customer will see',
  noteCount: (n: number) => `${n} of 500 characters`,
  waitingFor: (what: string) => `Waiting for ${what}`,
} as const;

/**
 * The officer's own wording for a file. The reason the customer reads is app A's
 * (`DocReasonText.java`); these are what the officer picks from.
 */
export const DOC_REVIEW_REASON_LABELS: Record<DocReviewReason, string> = {
  UNREADABLE: 'Too blurred or too dark to read',
  WRONG_DOCUMENT: 'Not the document we asked for',
  EXPIRED: 'Out of date',
  INCOMPLETE: 'Part of it is missing',
  NAME_MISMATCH: 'The name does not match',
  ALTERED: 'Appears to have been changed',
  OTHER: 'Something else',
};

export const SCAN_STATUS_LABELS: Record<ScanStatus, string> = {
  PENDING: 'Not yet scanned',
  CLEAN: 'Scanned',
  INFECTED: 'Did not pass the scan',
};

export const DOC_REVIEW_TEXT = {
  accept: 'Accept',
  accepted: 'Accepted',
  refuse: 'Refuse',
  refused: 'Refused',
  undo: 'Change',
  reasonLabel: 'Why this file cannot be used',
  noteLabel: 'Note for the customer (optional)',
  save: 'Refuse this file',
  cancel: 'Cancel',
  withheld: 'Withheld: this file did not pass the malware scan, so it cannot be opened.',
  by: (who: string, when: string) => `${who} · ${when}`,
  refusedBlocksApproval: 'You refused a file on this case. Ask for it again, or accept it, before approving.',
  notCleanBlocksApproval: 'A file on this case did not pass the malware scan. This case cannot be approved.',
  prefilled: 'Taken from the files you refused.',
  hint: 'Accept each file, or refuse it with a reason. A refused file is what the customer is then asked for.',
} as const;

export const PRIORITY_LABELS: Record<Priority, string> = {
  RED: 'Red — politically exposed',
  YELLOW: 'Yellow — needs a closer look',
  GREEN: 'Green — nothing flagged',
};

export const PRIORITY_SHORT: Record<Priority, string> = { RED: 'Red', YELLOW: 'Yellow', GREEN: 'Green' };

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  PENDING: 'Waiting for a decision',
  INFO_REQUESTED: 'More information asked for',
  DECIDED: 'Decided',
};

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  SUBMITTED: 'Just submitted',
  MANUAL_REVIEW: 'Waiting for a credit officer',
  ESCALATED: 'Escalated to a manager',
  APPROVED: 'Approved',
  REJECTED: 'Refused',
  COUNTER_OFFERED: 'Different terms offered',
  WITHDRAWN: 'Withdrawn by the customer',
  CANCELLED: 'Cancelled',
};

export const AUTO_OUTCOME_LABELS: Record<AutoOutcome, string> = {
  AUTO_APPROVED: 'Approved automatically',
  AUTO_REJECTED: 'Refused automatically',
  MANUAL_REVIEW: 'Sent to a banker',
};

export const APPRAISAL_STATUS_LABELS: Record<AppraisalStatus, string> = {
  UNDER_APPRAISAL: 'Waiting for an appraiser',
  APPRAISED: 'Appraised',
  REJECTED: 'Not eligible',
  EXPIRED: 'Valuation expired',
};

export const PRODUCT_LABELS: Record<Product, string> = {
  PL: 'Personal loan',
  SA: 'Salary advance',
  SL: 'Secured loan',
};

export const GRADE_LABELS: Record<Grade, string> = {
  A: 'A — 750 and up',
  B: 'B — 700 to 749',
  C: 'C — 650 to 699',
  D: 'D — 600 to 649',
  E: 'E — below 600, not lent to',
};

export const COLLATERAL_TYPE_LABELS: Record<CollateralType, string> = {
  PROPERTY: 'Property',
  CAR: 'Car',
};

export const OWNERSHIP_LABELS: Record<Ownership, string> = {
  SOLE: 'Owned by the borrower alone',
  JOINT_SPOUSE: 'Owned jointly with a spouse',
};

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  INCOME_PROOF: 'Proof of income',
  EMPLOYMENT_CONTRACT: 'Employment contract',
  RESIDENCE_CONFIRMATION: 'Proof of address',
  LAND_USE_CERTIFICATE: 'Land use right certificate',
  PROPERTY_PHOTOS: 'Property photos',
  VEHICLE_REGISTRATION: 'Vehicle registration certificate',
  VEHICLE_PHOTOS: 'Vehicle photos',
  VEHICLE_INSURANCE: 'Vehicle insurance',
  SPOUSE_CONSENT: "Spouse's written consent",
};

/** The documents a KYC officer can ask for. The collateral papers are the appraiser's business. */
export const ONBOARDING_DOC_TYPES: DocType[] = [
  'INCOME_PROOF',
  'EMPLOYMENT_CONTRACT',
  'RESIDENCE_CONFIRMATION',
];

export const KYC_REJECTION_REASONS: Array<{ code: KycRejectionReason; label: string; customerSees: string }> = [
  {
    code: 'DOCUMENTS_INVALID',
    label: 'The documents could not be verified',
    customerSees: 'The documents you provided could not be verified.',
  },
  {
    code: 'IDENTITY_MISMATCH',
    label: 'The identity could not be confirmed',
    customerSees: "We couldn't confirm your identity.",
  },
  {
    code: 'OTHER',
    label: 'Something else',
    customerSees: "Your application didn't meet our requirements.",
  },
];

export const LOAN_REJECTION_REASONS: Array<{ code: LoanRejectionReason; label: string; customerSees: string }> = [
  {
    code: 'BANKER_DECLINED',
    label: 'It does not meet our lending criteria',
    customerSees: "Your application didn't meet our lending criteria.",
  },
  {
    code: 'DOCUMENTS_INVALID',
    label: 'The documents could not be verified',
    customerSees: 'The documents you provided could not be verified.',
  },
  {
    code: 'OTHER',
    label: 'Something else',
    customerSees: "Your application didn't meet our requirements.",
  },
];

/** Why a case is in the queue at all, or why it is coloured the way it is. */
export const FLAG_LABELS: Record<string, string> = {
  FACE_REVIEW: 'Face score between 60 and 79',
  DATA_EDITED: 'The customer changed what the OCR read',
  MANUAL_DATA: 'The details were typed in by hand',
  PEP: 'Politically exposed person',
  AML_PEP: 'Politically exposed person',
  DTI_40_50: 'Debt-to-income between 40% and 50%',
  GRADE_C_D: 'Risk grade C or D',
  AMOUNT_OVER_50M: 'More than 50,000,000 VND',
  SECURED: 'Secured loan — never approved automatically',
  OVERDUE_EXISTING: 'An overdue loan elsewhere in the bank',
  LOW_SCORE: 'Credit score below 600',
  DTI_TOO_HIGH: 'Debt-to-income above 50%',
  AML_BLACKLIST: 'Match on the AML blacklist',
  COLLATERAL_REJECTED: 'The collateral did not pass appraisal',
  BANKER_DECLINED: 'Declined by a banker',
  DOCUMENTS_INVALID: 'The documents could not be verified',
  IDENTITY_MISMATCH: 'The identity could not be confirmed',
  OTHER: 'Something else',
  OFFER_EXPIRED: 'The counter-offer expired unanswered',
};

export const flagLabel = (code: string): string => FLAG_LABELS[code] ?? code.replace(/_/g, ' ').toLowerCase();

/** The refusals the API sends that the screens explain in their own words. */
export const REFUSAL_HELP: Record<string, string> = {
  AUTHORITY_EXCEEDED: 'This amount or grade is above your limit. Escalate it to a credit manager instead.',
  SAME_OFFICER_AS_KYC: 'You verified this customer’s onboarding, so another banker has to decide the loan.',
  COLLATERAL_NOT_APPRAISED: 'The collateral has to be appraised before a secured loan can be approved.',
  LTV_EXCEEDED: 'The amount is above what the appraised value allows.',
  OVERRIDE_NOT_ALLOWED: 'This refusal cannot be overturned.',
  INFO_REQUEST_LIMIT: 'More information has already been asked for twice. Approve or refuse the case.',
  INVALID_TRANSITION: TEXT.decidedElsewhere,
  NOT_FOUND: TEXT.notFound,
  FORBIDDEN: TEXT.forbidden,
};

export const refusalHelp = (code: string | null): string | null => (code ? REFUSAL_HELP[code] ?? null : null);

/** The limits of design section 6.7, shown so a banker knows before trying. */
export const OFFICER_LIMIT = 300_000_000;
export const MANAGER_LIMIT = 5_000_000_000;
/** Debt-to-income gates of design section 6.6. */
export const DTI_REVIEW = 40;
export const DTI_MAX = 50;
/** Face-match thresholds of design section 6.2. */
export const FACE_FAIL_BELOW = 60;
export const FACE_REVIEW_BELOW = 80;

/** Collateral limits of design section 6.10, shown so an appraiser sees them while valuing. */
export const COLLATERAL_RULES: Record<CollateralType, {
  maxLtv: number; validityMonths: number; maxTermMonths: number; maxAgeYears: number | null;
}> = {
  PROPERTY: { maxLtv: 70, validityMonths: 6, maxTermMonths: 240, maxAgeYears: null },
  CAR: { maxLtv: 60, validityMonths: 3, maxTermMonths: 84, maxAgeYears: 10 },
};

/** What each product allows, from design section 6.4. An offer has to stay inside it. */
export const PRODUCT_LIMITS: Record<Product, {
  minAmount: number; step: number; minTermMonths: number; maxTermMonths: number;
}> = {
  PL: { minAmount: 10_000_000, step: 1_000_000, minTermMonths: 6, maxTermMonths: 60 },
  SA: { minAmount: 2_000_000, step: 500_000, minTermMonths: 1, maxTermMonths: 6 },
  SL: { minAmount: 100_000_000, step: 10_000_000, minTermMonths: 12, maxTermMonths: 240 },
};

/** The grounds a valuation can be refused on, from design section 6.10. */
export const APPRAISAL_REJECTION_REASONS: Array<{ code: string; label: string; appliesTo?: CollateralType }> = [
  { code: 'IN_DISPUTE', label: 'The property is in dispute' },
  { code: 'PLANNING_RESTRICTION', label: 'The property is under a planning restriction' },
  { code: 'CAR_TOO_OLD', label: 'The car is more than ten years old', appliesTo: 'CAR' },
  { code: 'OWNERSHIP_UNCLEAR', label: 'The ownership could not be established' },
  { code: 'DOCUMENTS_INVALID', label: 'The papers could not be verified' },
  { code: 'OTHER', label: 'Something else' },
];
