import { http, HttpResponse, type HttpResponseResolver } from 'msw';
import { formatDate, formatVND } from '@lendflow/ui';
import type {
  CollateralDocType,
  CollateralInput,
  DocType,
  EmploymentType,
  LoanRequestInput,
  OcrData,
  OnboardingDocType,
  Product,
  Profile,
} from '../api/types';
import { msg } from '../shared/messages';
import {
  COLLATERAL_RULES,
  digest,
  looksInfected,
  safeFileName,
  sniff,
  DOCS,
  DOC_LABEL,
  DRAFT_KEPT_DAYS,
  EKYC,
  LOAN_PURPOSES,
  PRODUCTS,
  SA_MAX_SALARY_MONTHS,
  addDays,
  ageOn,
  productEligibility,
  requiredOnboardingDocs,
  validateAmount,
  validateCarYear,
  validateEmail,
  validatePassword,
  validatePhone,
  validateTerm,
  OTP,
} from '../shared/rules';
import { type CustomerRec, type DB, type DraftRec, getDb, nextId, nowIso, resetDb, save } from './db';
import {
  MockError,
  advanceBusinessDate,
  applicationView,
  contractView,
  docView,
  enqueue,
  fail,
  newChallenge,
  notificationView,
  onboardingView,
  quoteFor,
  resendChallenge,
  otpSettings,
  resendState,
  runDueTasks,
  setAppStatus,
  settlementQuote,
  verifyChallenge,
} from './engine';
import { personaByKey, personaFromFileName } from './personas';
import './seed';

type Ctx = { request: Request; params: Record<string, string | readonly string[] | undefined> };
type Handler = (d: DB, ctx: Ctx) => Promise<unknown> | unknown;

/** Wraps a handler: runs due tasks, maps MockError to the API error shape, applies Idempotency-Key, saves. */
function route(fn: Handler, opts: { status?: number } = {}): HttpResponseResolver {
  return async ({ request, params }) => {
    const d = getDb();
    runDueTasks(d);
    const idemKey = request.method !== 'GET' ? request.headers.get('Idempotency-Key') : null;
    if (idemKey) {
      const hit = d.idempotency.find((x) => x.key === idemKey);
      if (hit) return HttpResponse.json(hit.body as object, { status: hit.status, headers: { 'Idempotent-Replay': 'true' } });
    }
    let status = opts.status ?? 200;
    let body: unknown;
    try {
      body = await fn(d, { request, params: params as Ctx['params'] });
    } catch (e) {
      if (!(e instanceof MockError)) {
        console.error('[mock] handler crashed', e);
        return HttpResponse.json({ error: { code: 'INTERNAL', message: msg('SERVER') } }, { status: 500 });
      }
      status = e.status;
      body = { error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}), ...(e.details ? { details: e.details } : {}) } };
    }
    if (idemKey && status < 500) {
      d.idempotency.push({ key: idemKey, status, body });
      d.idempotency = d.idempotency.slice(-200);
    }
    save();
    if (status === 204) return new HttpResponse(null, { status });
    return HttpResponse.json(body as object, { status });
  };
}

function me(d: DB, request: Request): CustomerRec {
  const auth = request.headers.get('Authorization') ?? '';
  const m = /^Bearer mock\.(CUS-\d+)\./.exec(auth);
  const c = m && d.customers.find((x) => x.id === m[1]);
  if (!c) fail(401, 'UNAUTHORIZED', msg('UNAUTHORIZED'));
  return c!;
}
const requireStatus = (c: CustomerRec, allowed: CustomerRec['status'][]) => {
  if (!allowed.includes(c.status)) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'), undefined, { status: c.status });
};
const body = async <T,>(r: Request): Promise<T> => {
  try { return (await r.json()) as T; } catch { return {} as T; }
};
const str = (v: unknown) => (typeof v === 'string' ? v : '');

async function imageDims(file: File): Promise<{ w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(file);
    const r = { w: bmp.width, h: bmp.height };
    bmp.close();
    return r;
  } catch {
    return null;
  }
}
async function checkImage(file: File | null, field: string, requiredMsg: string): Promise<File> {
  if (!file || typeof file === 'string') fail(422, 'VALIDATION', requiredMsg, { [field]: requiredMsg });
  const f = file as File;
  if (!EKYC.imageTypes.includes(f.type)) fail(422, 'IMAGE_TYPE', msg('IMAGE_TYPE'), { [field]: msg('IMAGE_TYPE') });
  if (f.size > EKYC.imageMaxBytes) fail(422, 'IMAGE_TOO_LARGE', msg('IMAGE_TOO_LARGE'), { [field]: msg('IMAGE_TOO_LARGE') });
  const dims = await imageDims(f);
  if (!dims) fail(422, 'IMAGE_TYPE', msg('IMAGE_TYPE'), { [field]: msg('IMAGE_TYPE') });
  if (dims!.w < EKYC.minWidth || dims!.h < EKYC.minHeight) {
    // Portrait photos are accepted if the long side and short side meet the minimum.
    const long = Math.max(dims!.w, dims!.h), short = Math.min(dims!.w, dims!.h);
    if (long < EKYC.minWidth || short < EKYC.minHeight) fail(422, 'IMAGE_TOO_SMALL', msg('IMAGE_TOO_SMALL'), { [field]: msg('IMAGE_TOO_SMALL') });
  }
  return f;
}

function checkIdEligibility(d: DB, ocr: OcrData) {
  if (ocr.expiryDate < d.businessDate) fail(422, 'ID_EXPIRED', msg('ID_EXPIRED'));
  const age = ageOn(ocr.dateOfBirth, d.businessDate);
  if (age < EKYC.minAge || age > EKYC.maxAge) fail(422, 'AGE_NOT_ELIGIBLE', msg('AGE_NOT_ELIGIBLE'));
}

function validateOcrInput(input: Partial<OcrData>): OcrData {
  const fields: Record<string, string> = {};
  const fullName = str(input.fullName).trim().toUpperCase();
  if (fullName.length < 2) fields.fullName = msg('FULL_NAME_REQUIRED');
  const idNumber = str(input.idNumber).trim();
  if (!/^\d{12}$/.test(idNumber)) fields.idNumber = msg('ID_NUMBER_INVALID');
  const dateOfBirth = str(input.dateOfBirth);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) fields.dateOfBirth = msg('DOB_REQUIRED');
  const expiryDate = str(input.expiryDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) fields.expiryDate = msg('EXPIRY_REQUIRED');
  const address = str(input.address).trim();
  if (address.length < 10) fields.address = msg('ID_ADDRESS_REQUIRED');
  if (Object.keys(fields).length) fail(422, 'VALIDATION', Object.values(fields)[0], fields);
  return { fullName, idNumber, dateOfBirth, expiryDate, address, gender: input.gender === 'FEMALE' ? 'FEMALE' : 'MALE' };
}

function validateProfile(input: Partial<Profile>): Profile {
  const fields: Record<string, string> = {};
  const employmentType = input.employmentType as EmploymentType;
  if (!['SALARIED', 'SELF_EMPLOYED', 'OTHER'].includes(employmentType)) fields.employmentType = msg('EMPLOYMENT_REQUIRED');
  const occupation = str(input.occupation).trim();
  if (occupation.length < 2 || occupation.length > 100) fields.occupation = msg('OCCUPATION_REQUIRED');
  const employerName = str(input.employerName).trim();
  if (employmentType === 'SALARIED' && employerName.length < 2) fields.employerName = msg('EMPLOYER_REQUIRED');
  const income = input.monthlyIncome;
  if (typeof income !== 'number' || !Number.isInteger(income) || income <= 0) fields.monthlyIncome = msg('INCOME_REQUIRED');
  const debt = input.existingMonthlyDebt;
  if (typeof debt !== 'number' || !Number.isInteger(debt) || debt < 0) fields.existingMonthlyDebt = msg('DEBT_INVALID');
  const same = input.currentAddressSameAsId !== false;
  const currentAddress = str(input.currentAddress).trim();
  if (!same && (currentAddress.length < 10 || currentAddress.length > 255)) fields.currentAddress = msg('ADDRESS_INVALID');
  if (Object.keys(fields).length) fail(422, 'VALIDATION', Object.values(fields)[0], fields);
  return {
    employmentType, occupation, employerName: employmentType === 'SALARIED' ? employerName : employerName || '',
    monthlyIncome: income as number, existingMonthlyDebt: debt as number, currentAddressSameAsId: same, currentAddress: same ? '' : currentAddress,
  };
}

const ONBOARDING_DOC_TYPES: OnboardingDocType[] = ['INCOME_PROOF', 'EMPLOYMENT_CONTRACT', 'RESIDENCE_CONFIRMATION'];
const COLLATERAL_DOC_TYPES: CollateralDocType[] = ['LAND_USE_CERTIFICATE', 'PROPERTY_PHOTOS', 'VEHICLE_REGISTRATION', 'VEHICLE_PHOTOS', 'VEHICLE_INSURANCE', 'SPOUSE_CONSENT'];
const IN_PROGRESS = ['SUBMITTED', 'MANUAL_REVIEW', 'ESCALATED', 'COUNTER_OFFERED'];
const ACTIVE_CONTRACT = ['PENDING_SIGNATURE', 'SIGNED', 'PENDING_DISBURSEMENT', 'ACTIVE', 'OVERDUE'];

function validateLoan(d: DB, c: CustomerRec, input: Partial<LoanRequestInput>) {
  if (c.status !== 'VERIFIED') fail(409, 'NOT_VERIFIED', msg('NOT_VERIFIED'));
  if (d.applications.some((a) => a.customerId === c.id && IN_PROGRESS.includes(a.status))) fail(409, 'APPLICATION_IN_PROGRESS', msg('APPLICATION_IN_PROGRESS'));
  if (d.contracts.filter((k) => k.customerId === c.id && ACTIVE_CONTRACT.includes(k.status)).length >= 2) fail(409, 'ACTIVE_LOAN_LIMIT', msg('ACTIVE_LOAN_LIMIT'));
  const fields: Record<string, string> = {};
  const product = input.product as Product;
  if (!PRODUCTS[product]) fail(422, 'VALIDATION', msg('PRODUCT_REQUIRED'), { product: msg('PRODUCT_REQUIRED') });
  const elig = productEligibility(product, c.profile);
  if (elig) fail(422, product === 'PL' ? 'INCOME_TOO_LOW' : 'SA_SALARIED_ONLY', elig, { product: elig });
  const amount = typeof input.amount === 'number' ? input.amount : null;
  const amountErr = validateAmount(product, amount);
  if (amountErr) fields.amount = amountErr;
  if (!amountErr && product === 'SA') {
    const max = (c.profile?.monthlyIncome ?? 0) * SA_MAX_SALARY_MONTHS;
    if (amount! > max) fields.amount = msg('SA_MAX_SALARY', { max: formatVND(max) });
  }
  const col = input.collateral as CollateralInput | undefined;
  const termErr = validateTerm(product, typeof input.termMonths === 'number' ? input.termMonths : null, product === 'SL' ? col?.type : undefined);
  if (termErr) fields.termMonths = termErr;
  if (!LOAN_PURPOSES.includes(str(input.purpose))) fields.purpose = msg('PURPOSE_REQUIRED');
  if (product === 'SL') {
    if (!col || !COLLATERAL_RULES[col.type]) fields['collateral.type'] = msg('COLLATERAL_TYPE_REQUIRED');
    else {
      const desc = str(col.description).trim();
      if (desc.length < 10 || desc.length > 255) fields['collateral.description'] = msg('COLLATERAL_DESCRIPTION_INVALID');
      if (typeof col.estimatedValue !== 'number' || col.estimatedValue <= 0) fields['collateral.estimatedValue'] = msg('COLLATERAL_VALUE_REQUIRED');
      if (col.type === 'CAR') {
        const y = col.manufactureYear;
        const thisYear = Number(d.businessDate.slice(0, 4));
        const wrong = validateCarYear(typeof y === 'number' ? y : null, thisYear);
        if (wrong) fields['collateral.manufactureYear'] = wrong;
      }
      if (col.ownership !== 'SOLE' && col.ownership !== 'JOINT_SPOUSE') fields['collateral.ownership'] = msg('COLLATERAL_OWNERSHIP_REQUIRED');
      const docs = d.documents.filter((x) => (col.documentIds ?? []).includes(x.id) && x.customerId === c.id && !x.deleted);
      const needed: CollateralDocType[] = [...COLLATERAL_RULES[col.type].docs, ...(col.ownership === 'JOINT_SPOUSE' ? (['SPOUSE_CONSENT'] as const) : [])];
      for (const t of needed) {
        if (!docs.some((x) => x.type === t)) fields[`collateral.docs.${t}`] = msg('COLLATERAL_DOC_REQUIRED', { doc: DOC_LABEL[t].charAt(0).toLowerCase() + DOC_LABEL[t].slice(1) });
      }
    }
  }
  if (Object.keys(fields).length) fail(422, 'VALIDATION', Object.values(fields)[0], fields);
  return { product, amount: amount!, termMonths: input.termMonths as number, purpose: str(input.purpose), collateral: col };
}

/** The same shape `customer-api` answers with, including the day the draft stops being kept. */
function draftView(x: DraftRec, d: DB) {
  return {
    product: x.product,
    amount: x.amount,
    termMonths: x.termMonths,
    purpose: x.purpose,
    step: x.step,
    collateral: x.collateral && {
      ...x.collateral,
      documents: d.documents
        .filter((f) => f.customerId === x.customerId && f.collateralId === 'DRAFT' && !f.deleted)
        .map(docView),
    },
    startedAt: x.startedAt,
    updatedAt: x.updatedAt,
    keptUntil: addDays(x.updatedOn, DRAFT_KEPT_DAYS),
  };
}

export const handlers = [
  http.get('/api/health', route(() => ({ status: 'UP', mode: 'mock' }))),

  /* ---------- loans the customer began and has not sent ---------- */
  http.get('/api/loans/drafts', route((d, { request }) => {
    const c = me(d, request);
    return d.loanDrafts.filter((x) => x.customerId === c.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((x) => draftView(x, d));
  })),

  http.get('/api/loans/drafts/:product', route((d, { request, params }) => {
    const c = me(d, request);
    const found = d.loanDrafts.find((x) => x.customerId === c.id && x.product === params.product);
    return found ? draftView(found, d) : null;
  })),

  http.put('/api/loans/drafts/:product', route(async (d, { request, params }) => {
    const c = me(d, request);
    const b = await body<Record<string, unknown>>(request);
    const product = String(params.product);
    let found = d.loanDrafts.find((x) => x.customerId === c.id && x.product === product);
    if (!found) {
      found = {
        customerId: c.id, product, amount: null, termMonths: null, purpose: null, step: null,
        collateral: null, startedAt: nowIso(), updatedAt: nowIso(), updatedOn: d.businessDate,
      };
      d.loanDrafts.push(found);
    }
    found.amount = (b.amount as number | null) ?? null;
    found.termMonths = (b.termMonths as number | null) ?? null;
    found.purpose = (b.purpose as string | null) || null;
    found.step = (b.step as string | null) || null;
    found.collateral = (b.collateral as Record<string, unknown> | null) ?? null;
    found.updatedAt = nowIso();
    found.updatedOn = d.businessDate;
    return draftView(found, d);
  })),

  http.delete('/api/loans/drafts/:product', route((d, { request, params }) => {
    const c = me(d, request);
    d.loanDrafts = d.loanDrafts.filter((x) => !(x.customerId === c.id && x.product === params.product));
    // The files go with it; otherwise the same file would be refused as a duplicate next time.
    if (params.product === 'SL') {
      d.documents.filter((f) => f.customerId === c.id && f.collateralId === 'DRAFT').forEach((f) => (f.deleted = true));
    }
    return null;
  }, { status: 204 })),

  /* ---------- registration, OTP, sign-in ---------- */
  http.post('/api/auth/register', route(async (d, { request }) => {
    const b = await body<{ phone?: string; email?: string; password?: string; acceptTerms?: boolean }>(request);
    const phone = str(b.phone).trim();
    const email = str(b.email).trim().toLowerCase();
    const fields: Record<string, string> = {};
    const e1 = validatePhone(phone); if (e1) fields.phone = e1;
    const e2 = validateEmail(email); if (e2) fields.email = e2;
    const e3 = validatePassword(str(b.password)); if (e3) fields.password = e3;
    if (b.acceptTerms !== true) fields.acceptTerms = msg('TERMS_REQUIRED');
    if (Object.keys(fields).length) fail(422, 'VALIDATION', Object.values(fields)[0], fields);
    const existing = d.customers.find((x) => x.phone === phone);
    if (existing && existing.status !== 'REGISTERED') fail(409, 'PHONE_TAKEN', msg('PHONE_TAKEN'), { phone: msg('PHONE_TAKEN') });
    if (existing) d.customers = d.customers.filter((x) => x !== existing);
    const c: CustomerRec = {
      id: nextId(d, 'CUS'), phone, email, password: str(b.password), status: 'REGISTERED', createdAt: nowIso(), persona: null,
      ekyc: { ocrFailures: 0, idCard: null, selfie: null, faceFailures: { date: '', count: 0 }, lockedUntil: null, flags: [] },
      aml: 'CLEAR', profile: null, infoRequest: null, infoRequestRounds: 0, rejection: null, submittedAt: null, verifiedAt: null,
    };
    d.customers.push(c);
    return resendState(d, newChallenge(d, 'REGISTER', c.id, phone, email));
  }, { status: 201 })),

  http.get('/api/auth/otp-settings', route((d) => otpSettings(d))),

  http.get('/api/auth/otp/:id', route((d, { params }) => {
    const ch = d.challenges.find((x) => x.id === params.id);
    if (!ch) fail(404, 'NOT_FOUND', 'Code request not found.');
    return resendState(d, ch!);
  })),

  http.post('/api/auth/otp/verify', route(async (d, { request }) => {
    const b = await body<{ challengeId?: string; code?: string }>(request);
    const ch = d.challenges.find((x) => x.id === b.challengeId && x.purpose === 'REGISTER');
    if (!ch) fail(404, 'NOT_FOUND', 'Code request not found.');
    verifyChallenge(ch!, str(b.code));
    const c = d.customers.find((x) => x.id === ch!.subject)!;
    c.status = 'PHONE_VERIFIED';
    return { customerId: c.id, onboardingStatus: c.status };
  })),

  http.post('/api/auth/otp/resend', route(async (d, { request }) => {
    const b = await body<{ challengeId?: string }>(request);
    const ch = d.challenges.find((x) => x.id === b.challengeId);
    if (!ch) fail(404, 'NOT_FOUND', 'Code request not found.');
    const c = d.customers.find((x) => x.id === ch!.subject) ?? d.customers.find((x) => d.contracts.some((k) => k.contractNo === ch!.subject && k.customerId === x.id));
    resendChallenge(d, ch!, c?.email ?? '');
    return resendState(d, ch!);
  })),

  /** Mock stand-in for the password token endpoint. Valid credentials are enough to sign in. */
  http.post('/api/auth/token', route(async (d, { request }) => {
    const b = await body<{ phone?: string; password?: string }>(request);
    const c = d.customers.find((x) => x.phone === str(b.phone).trim());
    if (!c || c.password !== b.password) fail(401, 'INVALID_CREDENTIALS', msg('INVALID_CREDENTIALS'));
    return { accessToken: `mock.${c!.id}.${Math.random().toString(36).slice(2, 10)}`, expiresIn: 3600, tokenType: 'Bearer' };
  })),

  http.get('/api/me', route((d, { request }) => {
    const c = me(d, request);
    return {
      customerId: c.id, phone: c.phone, email: c.email, fullName: c.ekyc.idCard?.ocr.fullName ?? null,
      onboardingStatus: c.status, businessDate: d.businessDate,
      unreadNotifications: d.notifications.filter((n) => n.customerId === c.id && !n.read).length,
    };
  })),

  http.post('/api/me/phone-verification', route((d, { request }) => {
    const c = me(d, request);
    if (c.status !== 'REGISTERED') fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    const open = d.challenges.find((x) => x.purpose === 'REGISTER' && x.subject === c.id && !x.used);
    if (!open) return resendState(d, newChallenge(d, 'REGISTER', c.id, c.phone, c.email));
    if (open.sentAt + OTP.resendAfterSeconds * 1000 <= Date.now()) resendChallenge(d, open, c.email);
    return resendState(d, open);
  })),

  /* ---------- onboarding ---------- */
  http.get('/api/onboarding', route((d, { request }) => onboardingView(d, me(d, request)))),

  http.post('/api/ekyc/id-card', route(async (d, { request }) => {
    const c = me(d, request);
    if (c.status === 'EKYC_LOCKED') fail(423, 'EKYC_LOCKED', msg('EKYC_LOCKED', { until: formatDate(c.ekyc.lockedUntil) }));
    requireStatus(c, ['PHONE_VERIFIED']);
    const form = await request.formData();
    const front = await checkImage(form.get('front') as File | null, 'front', msg('ID_FRONT_REQUIRED'));
    const back = await checkImage(form.get('back') as File | null, 'back', msg('ID_BACK_REQUIRED'));
    const persona = personaFromFileName(front.name);
    if (!persona) {
      c.ekyc.ocrFailures += 1;
      save();
      const manual = c.ekyc.ocrFailures >= EKYC.ocrFailuresBeforeManual;
      fail(422, 'OCR_UNREADABLE', manual ? msg('OCR_MANUAL_ALLOWED') : msg('OCR_UNREADABLE'), undefined, { ocrFailures: c.ekyc.ocrFailures, canEnterManually: manual });
    }
    checkIdEligibility(d, persona!.ocr);
    c.persona = persona!.key;
    c.aml = persona!.aml;
    c.ekyc.idCard = { ocr: persona!.ocr, extracted: persona!.ocr, manualData: false, confirmed: false, frontFileName: front.name, backFileName: back.name };
    c.ekyc.selfie = null;
    c.ekyc.flags = c.ekyc.flags.filter((f) => f !== 'MANUAL_DATA' && f !== 'DATA_EDITED');
    return onboardingView(d, c).ekyc;
  })),

  http.post('/api/ekyc/id-card/manual', route(async (d, { request }) => {
    const c = me(d, request);
    requireStatus(c, ['PHONE_VERIFIED']);
    if (c.ekyc.ocrFailures < EKYC.ocrFailuresBeforeManual) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    const ocr = validateOcrInput(await body<Partial<OcrData>>(request));
    checkIdEligibility(d, ocr);
    c.persona = null;
    c.aml = 'CLEAR';
    c.ekyc.idCard = { ocr, extracted: null, manualData: true, confirmed: true, frontFileName: 'manual-entry', backFileName: 'manual-entry' };
    if (!c.ekyc.flags.includes('MANUAL_DATA')) c.ekyc.flags.push('MANUAL_DATA');
    return onboardingView(d, c).ekyc;
  })),

  http.post('/api/ekyc/id-card/confirm', route(async (d, { request }) => {
    const c = me(d, request);
    requireStatus(c, ['PHONE_VERIFIED']);
    if (!c.ekyc.idCard) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    const b = await body<{ fullName?: string; dateOfBirth?: string }>(request);
    const card = c.ekyc.idCard!;
    const ocr = validateOcrInput({ ...card.ocr, fullName: b.fullName ?? card.ocr.fullName, dateOfBirth: b.dateOfBirth ?? card.ocr.dateOfBirth });
    checkIdEligibility(d, ocr);
    const edited = card.extracted && (ocr.fullName !== card.extracted.fullName || ocr.dateOfBirth !== card.extracted.dateOfBirth);
    card.ocr = ocr;
    card.confirmed = true;
    c.ekyc.flags = c.ekyc.flags.filter((f) => f !== 'DATA_EDITED');
    if (edited) c.ekyc.flags.push('DATA_EDITED');
    return onboardingView(d, c).ekyc;
  })),

  http.post('/api/ekyc/selfie', route(async (d, { request }) => {
    const c = me(d, request);
    if (c.status === 'EKYC_LOCKED') fail(423, 'EKYC_LOCKED', msg('EKYC_LOCKED', { until: formatDate(c.ekyc.lockedUntil) }));
    requireStatus(c, ['PHONE_VERIFIED']);
    if (!c.ekyc.idCard?.confirmed) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    const form = await request.formData();
    const selfie = await checkImage(form.get('selfie') as File | null, 'selfie', msg('SELFIE_REQUIRED'));
    const sp = personaFromFileName(selfie.name);
    const idPersona = personaByKey(c.persona);
    const score = !sp ? 30 : idPersona ? (sp.key === idPersona.key ? sp.faceScore : 30) : sp.faceScore;
    const today = d.businessDate;
    if (c.ekyc.faceFailures.date !== today) c.ekyc.faceFailures = { date: today, count: 0 };
    if (score < EKYC.faceFail) {
      c.ekyc.faceFailures.count += 1;
      c.ekyc.selfie = { faceScore: score, passed: false };
      if (c.ekyc.faceFailures.count >= EKYC.maxFaceFailuresPerDay) {
        c.status = 'EKYC_LOCKED';
        c.ekyc.lockedUntil = addDays(today, 1);
        save();
        fail(423, 'EKYC_LOCKED', msg('EKYC_LOCKED', { until: formatDate(c.ekyc.lockedUntil) }), undefined, { faceScore: score });
      }
      save();
      fail(422, 'FACE_MISMATCH', msg('FACE_MISMATCH', { left: EKYC.maxFaceFailuresPerDay - c.ekyc.faceFailures.count }), undefined, { faceScore: score });
    }
    c.ekyc.selfie = { faceScore: score, passed: true };
    c.ekyc.flags = c.ekyc.flags.filter((f) => f !== 'FACE_REVIEW');
    if (score < EKYC.faceReview) c.ekyc.flags.push('FACE_REVIEW');
    c.status = 'EKYC_PASSED';
    return onboardingView(d, c).ekyc;
  })),

  http.put('/api/profile', route(async (d, { request }) => {
    const c = me(d, request);
    requireStatus(c, ['EKYC_PASSED']);
    c.profile = validateProfile(await body<Partial<Profile>>(request));
    return onboardingView(d, c);
  })),

  http.post('/api/documents', route(async (d, { request }) => {
    const c = me(d, request);
    const form = await request.formData();
    const type = str(form.get('type')) as DocType;
    const file = form.get('file') as File | null;
    const isCollateral = COLLATERAL_DOC_TYPES.includes(type as CollateralDocType);
    if (!isCollateral && !ONBOARDING_DOC_TYPES.includes(type as OnboardingDocType)) fail(422, 'VALIDATION', 'Unknown document type.');
    if (isCollateral) requireStatus(c, ['VERIFIED']);
    else requireStatus(c, ['EKYC_PASSED', 'INFO_REQUESTED']);
    if (!file || typeof file === 'string') fail(422, 'VALIDATION', msg('DOC_TYPE'));
    const f = file as File;
    if (!DOCS.types.includes(f.type)) fail(422, 'DOC_TYPE', msg('DOC_TYPE'), { file: msg('DOC_TYPE') });
    if (f.size > DOCS.maxBytes) fail(422, 'DOC_TOO_LARGE', msg('DOC_TOO_LARGE'), { file: msg('DOC_TOO_LARGE') });
    const bytes = new Uint8Array(await f.arrayBuffer());
    // The same three checks the service makes, so the offline app refuses what the real one does.
    if (sniff(bytes) !== f.type) fail(422, 'DOC_TYPE', msg('DOC_TYPE'), { file: msg('DOC_TYPE') });
    if (looksInfected(bytes)) fail(422, 'DOC_INFECTED', msg('DOC_INFECTED'), { file: msg('DOC_INFECTED') });
    const scope = isCollateral ? 'DRAFT' : null;
    const mine = d.documents.filter((x) => x.customerId === c.id && x.type === type && !x.deleted && x.collateralId === scope);
    if (mine.length >= DOCS.maxFilesPerType) fail(422, 'DOC_LIMIT', msg('DOC_LIMIT'), { file: msg('DOC_LIMIT') });
    const hash = await digest(bytes);
    if (mine.some((x) => x.contentHash === hash)) fail(409, 'DOC_DUPLICATE', msg('DOC_DUPLICATE'), { file: msg('DOC_DUPLICATE') });
    const rec = {
      id: nextId(d, 'DOC'), customerId: c.id, type, fileName: safeFileName(f.name), size: f.size, contentType: f.type,
      uploadedAt: nowIso(), afterInfoRequest: c.status === 'INFO_REQUESTED', collateralId: scope,
      contentHash: hash, scanStatus: 'CLEAN' as const,
    };
    d.documents.push(rec);
    return docView(rec);
  }, { status: 201 })),

  http.delete('/api/documents/:id', route((d, { request, params }) => {
    const c = me(d, request);
    const doc = d.documents.find((x) => x.id === params.id && x.customerId === c.id && !x.deleted);
    if (!doc) fail(404, 'NOT_FOUND', 'Document not found.');
    const editable = doc!.collateralId === 'DRAFT' || c.status === 'EKYC_PASSED' || (c.status === 'INFO_REQUESTED' && doc!.afterInfoRequest);
    if (!editable) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    doc!.deleted = true;
    return null;
  }, { status: 204 })),

  http.post('/api/onboarding/submit', route((d, { request }) => {
    const c = me(d, request);
    requireStatus(c, ['EKYC_PASSED']);
    if (!c.profile) fail(422, 'PROFILE_MISSING', msg('EMPLOYMENT_REQUIRED'));
    const have = new Set(d.documents.filter((x) => x.customerId === c.id && !x.collateralId && !x.deleted).map((x) => x.type));
    const missing = requiredOnboardingDocs(c.profile).filter((t) => !have.has(t));
    if (missing.length) fail(422, 'DOCS_MISSING', msg('DOCS_MISSING'), undefined, { missing });
    c.status = 'UNDER_REVIEW';
    c.submittedAt = nowIso();
    enqueue(d, 'B_KYC_AUTO', c.id);
    return onboardingView(d, c);
  })),

  http.post('/api/onboarding/resubmit', route((d, { request }) => {
    const c = me(d, request);
    requireStatus(c, ['INFO_REQUESTED']);
    const fresh = new Set(d.documents.filter((x) => x.customerId === c.id && x.afterInfoRequest && !x.deleted).map((x) => x.type));
    const missing = (c.infoRequest?.docTypes ?? []).filter((t) => !fresh.has(t));
    if (missing.length) fail(422, 'RESUBMIT_MISSING', msg('RESUBMIT_MISSING'), undefined, { missing });
    c.status = 'UNDER_REVIEW';
    c.submittedAt = nowIso();
    return onboardingView(d, c);
  })),

  /* ---------- loans ---------- */
  http.post('/api/loans/quote', route(async (d, { request }) => {
    const c = me(d, request);
    const b = await body<{ product?: Product; amount?: number; termMonths?: number; collateralType?: 'PROPERTY' | 'CAR' }>(request);
    const product = b.product as Product;
    if (!PRODUCTS[product]) fail(422, 'VALIDATION', msg('PRODUCT_REQUIRED'));
    const fields: Record<string, string> = {};
    const e1 = validateAmount(product, typeof b.amount === 'number' ? b.amount : null); if (e1) fields.amount = e1;
    const e2 = validateTerm(product, typeof b.termMonths === 'number' ? b.termMonths : null, b.collateralType); if (e2) fields.termMonths = e2;
    if (Object.keys(fields).length) fail(422, 'VALIDATION', Object.values(fields)[0], fields);
    return quoteFor(d, c, product, b.amount!, b.termMonths!);
  })),

  http.get('/api/loans', route((d, { request }) => {
    const c = me(d, request);
    return d.applications.filter((a) => a.customerId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((a) => applicationView(d, a));
  })),

  http.post('/api/loans', route(async (d, { request }) => {
    const c = me(d, request);
    const v = validateLoan(d, c, await body<Partial<LoanRequestInput>>(request));
    const id = nextId(d, 'APP');
    let collateralId: string | null = null;
    if (v.product === 'SL' && v.collateral) {
      collateralId = nextId(d, 'COL');
      d.collaterals.push({
        id: collateralId, customerId: c.id, applicationId: id, type: v.collateral.type, description: v.collateral.description.trim(),
        estimatedValue: v.collateral.estimatedValue, ownership: v.collateral.ownership,
        manufactureYear: v.collateral.type === 'CAR' ? v.collateral.manufactureYear : undefined,
        status: 'DECLARED', appraisal: null, rejectionReason: null, pledge: null, releasedAt: null,
      });
      d.documents.filter((x) => v.collateral!.documentIds.includes(x.id) && x.customerId === c.id).forEach((x) => (x.collateralId = collateralId));
    }
    const at = nowIso();
    const app = {
      id, customerId: c.id, product: v.product, amount: v.amount, termMonths: v.termMonths, purpose: v.purpose, status: 'SUBMITTED' as const,
      createdAt: at, updatedAt: at, quote: quoteFor(d, c, v.product, v.amount, v.termMonths), assessment: null, decision: null, offer: null,
      collateralId, contractNo: null, history: [{ status: 'SUBMITTED', at }],
    };
    d.applications.push(app);
    enqueue(d, 'B_ASSESS', id);
    return applicationView(d, app);
  }, { status: 201 })),

  http.get('/api/loans/:id', route((d, { request, params }) => {
    const c = me(d, request);
    const a = d.applications.find((x) => x.id === params.id && x.customerId === c.id);
    if (!a) fail(404, 'NOT_FOUND', 'Application not found.');
    return applicationView(d, a!);
  })),

  http.post('/api/loans/:id/offer-response', route(async (d, { request, params }) => {
    const c = me(d, request);
    const a = d.applications.find((x) => x.id === params.id && x.customerId === c.id);
    if (!a) fail(404, 'NOT_FOUND', 'Application not found.');
    if (a!.status !== 'COUNTER_OFFERED' || !a!.offer) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    if (a!.offer!.expiresOn < d.businessDate) fail(409, 'OFFER_EXPIRED', msg('OFFER_EXPIRED'));
    const b = await body<{ accept?: boolean }>(request);
    enqueue(d, 'B_OFFER_RESPONSE', a!.id, { accept: b.accept === true });
    return applicationView(d, a!);
  }, { status: 202 })),

  http.post('/api/loans/:id/withdraw', route((d, { request, params }) => {
    const c = me(d, request);
    const a = d.applications.find((x) => x.id === params.id && x.customerId === c.id);
    if (!a) fail(404, 'NOT_FOUND', 'Application not found.');
    if (!['SUBMITTED', 'MANUAL_REVIEW', 'ESCALATED'].includes(a!.status)) fail(409, 'WITHDRAW_NOT_ALLOWED', msg('WITHDRAW_NOT_ALLOWED'));
    d.tasks = d.tasks.filter((t) => t.entity !== a!.id);
    setAppStatus(a!, 'WITHDRAWN', 'Withdrawn by customer');
    return applicationView(d, a!);
  })),

  /* ---------- contracts and payments ---------- */
  http.get('/api/contracts', route((d, { request }) => {
    const c = me(d, request);
    return d.contracts.filter((k) => k.customerId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((k) => contractView(d, k));
  })),

  http.get('/api/contracts/:no', route((d, { request, params }) => {
    const c = me(d, request);
    const k = d.contracts.find((x) => x.contractNo === params.no && x.customerId === c.id);
    if (!k) fail(404, 'NOT_FOUND', 'Contract not found.');
    return contractView(d, k!);
  })),

  http.post('/api/contracts/:no/sign/otp', route((d, { request, params }) => {
    const c = me(d, request);
    const k = d.contracts.find((x) => x.contractNo === params.no && x.customerId === c.id);
    if (!k) fail(404, 'NOT_FOUND', 'Contract not found.');
    if (k!.status === 'EXPIRED') fail(409, 'CONTRACT_EXPIRED', msg('CONTRACT_EXPIRED'));
    if (k!.status !== 'PENDING_SIGNATURE') fail(409, 'CONTRACT_ALREADY_SIGNED', msg('CONTRACT_ALREADY_SIGNED'));
    return resendState(d, newChallenge(d, 'SIGN', k!.contractNo, c.phone, c.email));
  }, { status: 201 })),

  http.post('/api/contracts/:no/sign', route(async (d, { request, params }) => {
    const c = me(d, request);
    const k = d.contracts.find((x) => x.contractNo === params.no && x.customerId === c.id);
    if (!k) fail(404, 'NOT_FOUND', 'Contract not found.');
    if (k!.status === 'EXPIRED') fail(409, 'CONTRACT_EXPIRED', msg('CONTRACT_EXPIRED'));
    if (k!.status !== 'PENDING_SIGNATURE' || k!.signedAt) fail(409, 'CONTRACT_ALREADY_SIGNED', msg('CONTRACT_ALREADY_SIGNED'));
    const b = await body<{ challengeId?: string; code?: string; agree?: boolean }>(request);
    if (b.agree !== true) fail(422, 'VALIDATION', msg('CONTRACT_TERMS_REQUIRED'), { agree: msg('CONTRACT_TERMS_REQUIRED') });
    const ch = d.challenges.find((x) => x.id === b.challengeId && x.purpose === 'SIGN' && x.subject === k!.contractNo);
    if (!ch) fail(404, 'NOT_FOUND', 'Code request not found.');
    verifyChallenge(ch!, str(b.code));
    const signedAt = nowIso();
    k!.signedAt = signedAt;
    enqueue(d, 'C_SIGN_ACK', k!.contractNo, { signedAt });
    return contractView(d, k!);
  }, { status: 202 })),

  http.get('/api/contracts/:no/settlement-quote', route((d, { request, params }) => {
    const c = me(d, request);
    const k = d.contracts.find((x) => x.contractNo === params.no && x.customerId === c.id);
    if (!k) fail(404, 'NOT_FOUND', 'Contract not found.');
    if (!['ACTIVE', 'OVERDUE'].includes(k!.status)) fail(409, 'PAYMENT_NOT_ALLOWED', msg('PAYMENT_NOT_ALLOWED'));
    return settlementQuote(d, k!);
  })),

  http.post('/api/payments', route(async (d, { request }) => {
    const c = me(d, request);
    const b = await body<{ contractNo?: string; type?: 'INSTALLMENT' | 'SETTLEMENT'; amount?: number }>(request);
    const k = d.contracts.find((x) => x.contractNo === b.contractNo && x.customerId === c.id);
    if (!k) fail(404, 'NOT_FOUND', 'Contract not found.');
    if (!['ACTIVE', 'OVERDUE'].includes(k!.status)) fail(409, 'PAYMENT_NOT_ALLOWED', msg('PAYMENT_NOT_ALLOWED'));
    if (d.payments.some((p) => p.contractNo === k!.contractNo && p.status === 'PROCESSING')) fail(409, 'INVALID_TRANSITION', msg('INVALID_TRANSITION'));
    const type: 'SETTLEMENT' | 'INSTALLMENT' = b.type === 'SETTLEMENT' ? 'SETTLEMENT' : 'INSTALLMENT';
    let amount = typeof b.amount === 'number' ? b.amount : 0;
    if (type === 'SETTLEMENT') amount = settlementQuote(d, k!).total;
    else {
      if (!Number.isInteger(amount) || amount <= 0) fail(422, 'VALIDATION', msg('PAYMENT_AMOUNT_REQUIRED'), { amount: msg('PAYMENT_AMOUNT_REQUIRED') });
      const max = contractView(d, k!).totalOutstanding;
      if (amount > max) fail(422, 'PAYMENT_EXCEEDS', msg('PAYMENT_EXCEEDS', { max: formatVND(max) }), { amount: msg('PAYMENT_EXCEEDS', { max: formatVND(max) }) });
    }
    const pay = { id: nextId(d, 'PAY'), contractNo: k!.contractNo, type, amount, createdAt: nowIso(), valueDate: d.businessDate, status: 'PROCESSING' as const, allocation: null };
    d.payments.push(pay);
    enqueue(d, 'C_PAYMENT', k!.contractNo, { paymentId: pay.id });
    return { id: pay.id, type, amount, createdAt: pay.createdAt, status: pay.status, allocation: null };
  }, { status: 202 })),

  /* ---------- notifications ---------- */
  http.get('/api/notifications', route((d, { request }) => {
    const c = me(d, request);
    return d.notifications.filter((n) => n.customerId === c.id).map(notificationView);
  })),
  http.post('/api/notifications/read-all', route((d, { request }) => {
    const c = me(d, request);
    d.notifications.filter((n) => n.customerId === c.id).forEach((n) => (n.read = true));
    return null;
  }, { status: 204 })),

  /* ---------- simulator (mock only): plays bank staff in apps B and C ---------- */
  http.get('/api/__mock/state', route((d) => ({
    businessDate: d.businessDate,
    settings: d.settings,
    mailbox: d.mailbox.slice(0, 20),
    pendingTasks: d.tasks.length,
    customers: d.customers.map((c) => ({ id: c.id, phone: c.phone, name: c.ekyc.idCard?.ocr.fullName ?? null, status: c.status, persona: c.persona, aml: c.aml, flags: c.ekyc.flags, infoRequestRounds: c.infoRequestRounds })),
    applications: d.applications.map((a) => ({ ...applicationView(d, a), customerId: a.customerId })),
    contracts: d.contracts.map((k) => ({ contractNo: k.contractNo, customerId: k.customerId, status: k.status, product: k.product, principal: k.principal, collateralId: k.collateralId, dpd: k.dpd, signed: !!k.signedAt })),
  }))),

  http.post('/api/__mock/action', route(async (d, { request }) => {
    const b = await body<Record<string, unknown>>(request);
    const act = str(b.action);
    const target = str(b.target);
    switch (act) {
      case 'kyc.approve': enqueue(d, 'B_KYC_DECISION', target, { decision: 'VERIFIED' }); break;
      case 'kyc.reject': enqueue(d, 'B_KYC_DECISION', target, { decision: 'REJECTED', reasonCode: b.reasonCode ?? 'DOCUMENTS_INVALID' }); break;
      case 'kyc.request-info': {
        const c = d.customers.find((x) => x.id === target);
        if (c && c.infoRequestRounds >= 2) fail(409, 'INFO_REQUEST_LIMIT', 'More information can be requested at most 2 times.');
        enqueue(d, 'B_KYC_DECISION', target, { decision: 'INFO_REQUESTED', docTypes: b.docTypes ?? ['INCOME_PROOF'], note: b.note ?? 'The payslips are blurred. Please upload clear copies.' });
        break;
      }
      case 'loan.approve': {
        const a = d.applications.find((x) => x.id === target);
        const col = a && d.collaterals.find((x) => x.id === a.collateralId);
        if (col && col.status !== 'APPRAISED') fail(409, 'COLLATERAL_NOT_APPRAISED', 'Collateral must be appraised before approval.');
        if (col && a && col.appraisal && a.amount > col.appraisal.maxAmount) fail(409, 'LTV_EXCEEDED', `Amount exceeds the maximum of ${formatVND(col.appraisal.maxAmount)}; send a counter-offer instead.`);
        enqueue(d, 'B_DECISION', target, { outcome: 'APPROVED' });
        break;
      }
      case 'loan.reject': enqueue(d, 'B_DECISION', target, { outcome: 'REJECTED', reasonCode: b.reasonCode ?? 'BANKER_DECLINED' }); break;
      case 'loan.escalate': enqueue(d, 'B_DECISION', target, { outcome: 'ESCALATED' }); break;
      case 'loan.counter': enqueue(d, 'B_DECISION', target, { outcome: 'COUNTER_OFFERED', amount: b.amount, termMonths: b.termMonths }); break;
      case 'collateral.appraise': enqueue(d, 'B_APPRAISE', target, { outcome: 'APPRAISED', value: b.value, note: b.note ?? '' }); break;
      case 'collateral.reject': enqueue(d, 'B_APPRAISE', target, { outcome: 'REJECTED', reason: b.reason ?? 'Collateral not eligible' }); break;
      case 'contract.pledge': enqueue(d, 'C_PLEDGE', target, { registrationNo: b.registrationNo ?? `GDBD-${Date.now().toString().slice(-6)}` }); break;
      case 'contract.disburse': {
        const k = d.contracts.find((x) => x.contractNo === target);
        const col = k && d.collaterals.find((x) => x.id === k.collateralId);
        if (k && k.status !== 'SIGNED') fail(409, 'INVALID_TRANSITION', 'Only a signed contract can be disbursed.');
        if (col && col.status !== 'PLEDGED') fail(409, 'COLLATERAL_NOT_PLEDGED', 'Register the collateral before disbursement.');
        enqueue(d, 'C_DISBURSE', target);
        break;
      }
      case 'contract.release': enqueue(d, 'C_RELEASE', target); break;
      default: fail(400, 'UNKNOWN_ACTION', `Unknown action ${act}`);
    }
    return { ok: true };
  })),

  http.post('/api/__mock/business-date', route(async (d, { request }) => {
    const b = await body<{ days?: number }>(request);
    const days = Math.max(1, Math.min(400, Math.floor(Number(b.days) || 1)));
    runDueTasks(d);
    advanceBusinessDate(d, days);
    return { businessDate: d.businessDate };
  })),

  http.post('/api/__mock/settings', route(async (d, { request }) => {
    const b = await body<Partial<DB['settings']>>(request);
    d.settings = { ...d.settings, ...b };
    return d.settings;
  })),

  http.post('/api/__mock/reset', route(() => {
    const d = resetDb();
    return { businessDate: d.businessDate };
  })),
];

export function tick(): boolean {
  const d = getDb();
  const changed = runDueTasks(d);
  if (changed) save();
  return changed;
}
