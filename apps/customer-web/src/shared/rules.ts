/**
 * Business rules from the LendFlow solution design (sections 6.1–6.10).
 * The UI uses them for instant feedback; the mock API uses them as the source of truth.
 * The Java services re-implement them; requirements.md is the reference for both.
 */
import { formatVND } from '@lendflow/ui';
import type { CollateralDocType, CollateralType, EmploymentType, OnboardingDocType, Product } from '../api/types';
import { msg } from './messages';

export const PHONE_RE = /^0(3|5|7|8|9)\d{8}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PASSWORD_RE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,32}$/;

export const OTP = {
  length: 6,
  validitySeconds: 120,
  resendAfterSeconds: 60,
  maxResendsPer15Min: 3,
  maxWrongAttempts: 5,
  lockMinutes: 30,
};

export const EKYC = {
  imageTypes: ['image/jpeg', 'image/png'],
  imageMaxBytes: 5 * 1024 * 1024,
  minWidth: 800,
  minHeight: 500,
  faceFail: 60,
  faceReview: 80,
  maxFaceFailuresPerDay: 3,
  ocrFailuresBeforeManual: 2,
  minAge: 20,
  maxAge: 60,
};

export const DOCS = {
  types: ['image/jpeg', 'image/png', 'application/pdf'],
  maxBytes: 10 * 1024 * 1024,
  maxFilesPerType: 5,
};

export const DOC_LABEL: Record<OnboardingDocType | CollateralDocType, string> = {
  INCOME_PROOF: 'Proof of income (3 months of payslips or bank statements)',
  EMPLOYMENT_CONTRACT: 'Employment contract',
  RESIDENCE_CONFIRMATION: 'Proof of current address',
  LAND_USE_CERTIFICATE: 'Land use right certificate',
  PROPERTY_PHOTOS: 'Photos of the property',
  VEHICLE_REGISTRATION: 'Vehicle registration certificate',
  VEHICLE_PHOTOS: 'Photos of the car',
  VEHICLE_INSURANCE: 'Vehicle physical damage insurance',
  SPOUSE_CONSENT: "Spouse's written consent to the pledge",
};

export const EMPLOYMENT_LABEL: Record<EmploymentType, string> = {
  SALARIED: 'Salaried employee',
  SELF_EMPLOYED: 'Self-employed / business owner',
  OTHER: 'Other',
};

export function requiredOnboardingDocs(p: { employmentType?: EmploymentType; currentAddressSameAsId?: boolean } | null): OnboardingDocType[] {
  const list: OnboardingDocType[] = ['INCOME_PROOF'];
  if (p?.employmentType === 'SALARIED') list.push('EMPLOYMENT_CONTRACT');
  if (p && p.currentAddressSameAsId === false) list.push('RESIDENCE_CONFIRMATION');
  return list;
}

/* ---------- Products ---------- */
export interface ProductRule {
  code: Product;
  name: string;
  tagline: string;
  minAmount: number;
  maxAmount: number;
  step: number;
  minTerm: number;
  maxTerm: number;
}
export const PRODUCTS: Record<Product, ProductRule> = {
  PL: { code: 'PL', name: 'Personal Loan', tagline: 'Unsecured loan for everyday needs', minAmount: 10_000_000, maxAmount: 500_000_000, step: 1_000_000, minTerm: 6, maxTerm: 60 },
  SA: { code: 'SA', name: 'Salary Advance', tagline: 'Short-term advance on your salary, fixed 18% p.a.', minAmount: 2_000_000, maxAmount: 50_000_000, step: 500_000, minTerm: 1, maxTerm: 6 },
  SL: { code: 'SL', name: 'Secured Loan', tagline: 'Borrow more with a property or car as collateral', minAmount: 100_000_000, maxAmount: 5_000_000_000, step: 10_000_000, minTerm: 12, maxTerm: 240 },
};
export const PL_MIN_INCOME = 8_000_000;
export const SA_FIXED_RATE = 18;
export const SA_MAX_SALARY_MONTHS = 2;
/** A car older than this is not taken as collateral; exactly this old still is. */
export const CAR_MAX_AGE_YEARS = 10;
export function validateCarYear(year: number | null, thisYear: number): string | null {
  if (year === null || year < 1980 || year > thisYear) return msg('COLLATERAL_YEAR_INVALID');
  return thisYear - year > CAR_MAX_AGE_YEARS ? msg('COLLATERAL_CAR_TOO_OLD') : null;
}
/** How long an unsent loan is kept, in days from its last change. */
export const DRAFT_KEPT_DAYS = 30;

/** What the bytes really are, from the few leading bytes of each accepted format. */
export function sniff(bytes: Uint8Array): string {
  if (bytes.length < 8) return '';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return 'application/pdf';
  }
  return '';
}

/** The EICAR anti-malware test string, split so this file is not itself flagged. */
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-' + 'ANTIVIRUS-TEST-FILE!$H+H*';
export function looksInfected(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes).includes(EICAR);
}

export async function digest(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A name safe to show and to store: no directories, no control characters, 120 characters at most. */
export function safeFileName(original: string | null | undefined): string {
  let name = (original ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  let extension = '';
  const dot = name.lastIndexOf('.');
  if (dot >= 0 && name.length - dot <= 6) {
    extension = name.slice(dot).toLowerCase().replace(/[^.a-z0-9]/g, '');
    name = name.slice(0, dot);
  }
  name = name.replace(/[^A-Za-z0-9 ._-]/g, '-').replace(/-{2,}/g, '-').trim();
  if (!name) name = 'upload';
  const room = 120 - extension.length;
  if (name.length > room) name = name.slice(0, Math.max(1, room));
  return name + extension;
}

export const COLLATERAL_RULES: Record<CollateralType, { label: string; maxLtv: number; maxTerm: number; validityMonths: number; docs: CollateralDocType[]; maxAgeYears?: number }> = {
  PROPERTY: { label: 'Property (house, land or apartment)', maxLtv: 70, maxTerm: 240, validityMonths: 6, docs: ['LAND_USE_CERTIFICATE', 'PROPERTY_PHOTOS'] },
  CAR: { label: 'Car', maxLtv: 60, maxTerm: 84, validityMonths: 3, docs: ['VEHICLE_REGISTRATION', 'VEHICLE_PHOTOS', 'VEHICLE_INSURANCE'], maxAgeYears: 10 },
};

export const LOAN_PURPOSES = [
  'Home improvement',
  'Education',
  'Medical expenses',
  'Travel',
  'Buying a vehicle',
  'Business',
  'Debt consolidation',
  'Other',
];

export const GRADE_TABLE: Array<{ grade: 'A' | 'B' | 'C' | 'D' | 'E'; min: number; rate: number | null }> = [
  { grade: 'A', min: 750, rate: 14 },
  { grade: 'B', min: 700, rate: 16 },
  { grade: 'C', min: 650, rate: 19 },
  { grade: 'D', min: 600, rate: 23 },
  { grade: 'E', min: 300, rate: null },
];
export function gradeOf(score: number): 'A' | 'B' | 'C' | 'D' | 'E' {
  return (GRADE_TABLE.find((g) => score >= g.min) ?? GRADE_TABLE[4]).grade;
}
export function rateFor(product: Product, grade: 'A' | 'B' | 'C' | 'D' | 'E'): number | null {
  if (product === 'SA') return grade === 'E' ? null : SA_FIXED_RATE;
  const pl = GRADE_TABLE.find((g) => g.grade === grade)?.rate ?? null;
  if (pl === null) return null;
  if (product === 'SL') return Math.max(pl - 4, 9);
  return pl;
}

/* ---------- Calculations (section 6.8) ---------- */
export function emiOf(principal: number, ratePct: number, months: number): number {
  const r = ratePct / 100 / 12;
  const raw = r === 0 ? principal / months : (principal * r) / (1 - Math.pow(1 + r, -months));
  return Math.ceil(raw / 1000) * 1000;
}
export function feeOf(amount: number): number {
  return Math.max(Math.round(amount * 0.01), 200_000);
}

/**
 * What a loan would cost at our best rate. Shown to a customer we have not scored yet — before
 * identity verification there is no income on file, so a personalised quote would price them at
 * the bottom grade and show a rate far worse than the one they will actually be offered.
 */
export function bestRateEstimate(product: Product, amount: number, termMonths: number) {
  const rate = rateFor(product, 'A')!;
  const emi = emiOf(amount, rate, termMonths);
  const monthly = rate / 100 / 12;
  let balance = amount;
  let totalInterest = 0;
  for (let i = 0; i < termMonths && balance > 0; i += 1) {
    const interest = Math.round(balance * monthly);
    totalInterest += interest;
    balance -= Math.min(emi - interest, balance);
  }
  const fee = feeOf(amount);
  return {
    rate, emi, totalInterest, totalPayable: amount + totalInterest,
    fee, netAmount: amount - fee, indicativeGrade: null,
  };
}
export function debtGroupOf(dpd: number): number {
  if (dpd <= 9) return 1;
  if (dpd <= 90) return 2;
  if (dpd <= 180) return 3;
  if (dpd <= 360) return 4;
  return 5;
}

/* ---------- Field validation helpers (client + mock) ---------- */
export function validatePhone(v: string): string | null {
  if (!v.trim()) return msg('PHONE_REQUIRED');
  return PHONE_RE.test(v.trim()) ? null : msg('PHONE_INVALID');
}
export function validateEmail(v: string): string | null {
  if (!v.trim()) return msg('EMAIL_REQUIRED');
  return EMAIL_RE.test(v.trim()) ? null : msg('EMAIL_INVALID');
}
export function validatePassword(v: string): string | null {
  if (!v) return msg('PASSWORD_REQUIRED');
  return PASSWORD_RE.test(v) ? null : msg('PASSWORD_WEAK');
}

export function validateAmount(product: Product, amount: number | null): string | null {
  const p = PRODUCTS[product];
  if (amount === null) return msg('AMOUNT_REQUIRED');
  if (amount < p.minAmount || amount > p.maxAmount) return msg('AMOUNT_RANGE', { min: formatVND(p.minAmount), max: formatVND(p.maxAmount) });
  if (amount % p.step !== 0) return msg('AMOUNT_STEP', { step: formatVND(p.step) });
  return null;
}
export function termRange(product: Product, collateralType?: CollateralType): { min: number; max: number } {
  const p = PRODUCTS[product];
  if (product === 'SL' && collateralType) return { min: p.minTerm, max: COLLATERAL_RULES[collateralType].maxTerm };
  return { min: p.minTerm, max: p.maxTerm };
}
export function validateTerm(product: Product, term: number | null, collateralType?: CollateralType): string | null {
  if (term === null || Number.isNaN(term)) return msg('TERM_REQUIRED');
  const { min, max } = termRange(product, collateralType);
  if (!Number.isInteger(term) || term < min || term > max) return msg('TERM_RANGE', { min, max });
  return null;
}

/** Product eligibility based on the verified profile (shown before the form). */
export function productEligibility(product: Product, profile: { employmentType: EmploymentType; monthlyIncome: number } | null): string | null {
  if (!profile) return null;
  if (product === 'PL' && profile.monthlyIncome < PL_MIN_INCOME) return msg('INCOME_TOO_LOW');
  if (product === 'SA' && profile.employmentType !== 'SALARIED') return msg('SA_SALARIED_ONLY');
  return null;
}

export function ageOn(dob: string, onDate: string): number {
  const [y, m, d] = dob.split('-').map(Number);
  const [Y, M, D] = onDate.split('-').map(Number);
  let age = Y - y;
  if (M < m || (M === m && D < d)) age -= 1;
  return age;
}

/* ---------- Dates (business date is a plain YYYY-MM-DD) ---------- */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function addMonths(iso: string, months: number, capDay = 31): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = m - 1 + months;
  const ny = y + Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const nd = Math.min(d, capDay, last);
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nd).padStart(2, '0')}`;
}
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}
