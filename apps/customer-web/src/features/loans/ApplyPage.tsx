import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Field, PageHeader, RadioCards, Select, Spinner, TextInput, Textarea, formatDate, formatDateTime, formatRate, formatVND } from '@lendflow/ui';
import { Api, qk, useLoans, useMe, useOnboarding } from '../../api/endpoints';
import type { CollateralDocType, CollateralType, DocumentItem, LoanDraft, Product, Quote } from '../../api/types';
import { FormError, fieldErrors, groupDigits, toAmount } from '../../shared/helpers';
import { msg } from '../../shared/messages';
import {
  COLLATERAL_RULES,
  DOC_LABEL,
  LOAN_PURPOSES,
  PRODUCTS,
  SA_MAX_SALARY_MONTHS,
  bestRateEstimate,
  productEligibility,
  termRange,
  validateAmount,
  validateCarYear,
  validateTerm,
} from '../../shared/rules';
import { t } from '../../shared/text';
import { DocUploader } from '../onboarding/DocUploader';

const OPEN = ['SUBMITTED', 'MANUAL_REVIEW', 'ESCALATED', 'COUNTER_OFFERED'];

export default function ApplyPage() {
  const [params] = useSearchParams();
  const ob = useOnboarding();
  const loans = useLoans();
  // ?product=PL comes from the requests screen, so "carry on with that one" lands on it directly.
  const asked = params.get('product');
  const wanted: Product | '' = asked === 'PL' || asked === 'SA' || asked === 'SL' ? asked : '';
  if (ob.isPending || loans.isPending) return <Spinner />;
  // The identity check gates sending an application, not filling one in (rule R-PRD-5). A customer
  // who has not verified yet can choose a product and see what it would cost; the form asks them to
  // verify at the point where the service would refuse them, with what they typed kept.
  const verified = ob.data?.status === 'VERIFIED';
  const open = loans.data?.find((a) => OPEN.includes(a.status));
  if (verified && open) {
    return (
      <div className="page-medium lf-stack">
        <PageHeader title={t('APPLY_TITLE')} />
        <Alert tone="info" title={msg('APPLICATION_IN_PROGRESS')} data-testid="apply-in-progress">
          <Link to={`/app/loans/applications/${open.id}`}>{t('APPLY_VIEW_APPLICATION', { id: open.id })}</Link>
        </Alert>
      </div>
    );
  }
  return <ApplyForm profile={ob.data?.profile ?? null} verified={verified} startWith={wanted} />;
}

function ApplyForm({ profile, verified, startWith }: {
  profile: NonNullable<ReturnType<typeof useOnboarding>['data']>['profile'];
  verified: boolean;
  startWith: Product | '';
}) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());
  const [product, setProduct] = useState<Product | ''>(startWith);
  const [amountText, setAmountText] = useState('');
  const [termText, setTermText] = useState('');
  const [purpose, setPurpose] = useState('');
  const [colType, setColType] = useState<CollateralType | ''>('');
  const [description, setDescription] = useState('');
  const [valueText, setValueText] = useState('');
  const [year, setYear] = useState('');
  const [ownership, setOwnership] = useState<'SOLE' | 'JOINT_SPOUSE' | ''>('');
  const [resumed, setResumed] = useState<LoanDraft | null>(null);
  const [colDocs, setColDocs] = useState<DocumentItem[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteBusy, setQuoteBusy] = useState(false);

  const me = useMe();
  const bankYear = Number((me.data?.businessDate ?? new Date().toISOString()).slice(0, 4));
  const amount = toAmount(amountText);
  const term = termText === '' ? null : Number(termText);
  const rule = product ? PRODUCTS[product] : null;
  const ct = product === 'SL' && colType ? colType : undefined;
  const amountErr = product && amount !== null && !Number.isNaN(amount) ? validateAmount(product, amount) : null;
  const termErr = product && term !== null ? validateTerm(product, term, ct) : null;
  const neededDocs: CollateralDocType[] = colType ? [...COLLATERAL_RULES[colType].docs, ...(ownership === 'JOINT_SPOUSE' ? (['SPOUSE_CONSENT'] as const) : [])] : [];
  const estValue = toAmount(valueText);

  // Live quote (synchronous call to B through A) once amount and term are valid. Before the
  // identity check there is no income on file, so B would price the customer at the bottom grade;
  // show our best rate instead, and say plainly that it is the best one and not theirs.
  useEffect(() => {
    setQuote(null);
    if (!product || amount === null || Number.isNaN(amount) || term === null || amountErr || termErr) return;
    if (!verified) {
      setQuote(bestRateEstimate(product, amount, term));
      return;
    }
    const ctl = new AbortController();
    const t = window.setTimeout(async () => {
      setQuoteBusy(true);
      try {
        setQuote(await Api.quote({ product, amount, termMonths: term, collateralType: ct }, ctl.signal));
      } catch {
        /* quote is informative only */
      } finally {
        setQuoteBusy(false);
      }
    }, 350);
    return () => { ctl.abort(); window.clearTimeout(t); };
  }, [product, amount, term, amountErr, termErr, ct, verified]);

  const loadedFor = useRef<Product | ''>('');
  const saving = useRef(false);

  // Picking a product brings back the one the customer was in the middle of, if there is one.
  // Each product keeps its own, so switching to a Secured Loan does not disturb a Personal Loan.
  useEffect(() => {
    if (!product || loadedFor.current === product) return;
    let cancelled = false;
    let done = false;
    loadedFor.current = product;
    saving.current = true;
    Api.loanDraft(product).then((draft) => {
      if (cancelled) return;
      done = true;
      setResumed(draft ?? null);
      if (draft) {
        setAmountText(draft.amount == null ? '' : groupDigits(String(draft.amount)));
        setTermText(draft.termMonths == null ? '' : String(draft.termMonths));
        setPurpose(draft.purpose ?? '');
        setColType((draft.collateral?.type ?? '') as CollateralType | '');
        setDescription(draft.collateral?.description ?? '');
        setValueText(draft.collateral?.estimatedValue == null ? '' : groupDigits(String(draft.collateral.estimatedValue)));
        setYear(draft.collateral?.manufactureYear == null ? '' : String(draft.collateral.manufactureYear));
        setOwnership((draft.collateral?.ownership ?? '') as 'SOLE' | 'JOINT_SPOUSE' | '');
        setColDocs(draft.collateral?.documents ?? []);
      } else {
        // Nothing kept for this product: start it clean rather than carrying the last one's
        // figures across, which would both look wrong and be saved as this product's draft.
        setAmountText(''); setTermText(''); setPurpose('');
        setColType(''); setDescription(''); setValueText(''); setYear(''); setOwnership('');
        setColDocs([]);
      }
      setErrs({});
    }).catch(() => { /* a draft is a convenience; never block the form on it */ })
      .finally(() => { saving.current = false; });
    // React runs an effect twice in development. Without letting go of the guard when the first
    // run is thrown away, the second would see the product as already loaded and restore nothing.
    return () => {
      cancelled = true;
      if (!done && loadedFor.current === product) loadedFor.current = '';
    };
  }, [product]);

  // Kept as they type, a moment after they stop, so coming back works however they left: closing
  // the tab, signing out, a session that timed out, or picking up another device.
  useEffect(() => {
    if (!product || saving.current) return;
    const empty = !amountText && !termText && !purpose && !colType && !description && !valueText && !year && !ownership;
    if (empty) return;
    const handle = window.setTimeout(() => {
      void Api.saveLoanDraft(product, {
        amount: amount === null || Number.isNaN(amount) ? null : amount,
        termMonths: term === null || Number.isNaN(term) ? null : term,
        purpose: purpose || null,
        step: colType || product === 'SL' ? 'collateral' : 'terms',
        collateral: product === 'SL' ? {
          type: colType || null,
          description: description || null,
          estimatedValue: estValue === null || Number.isNaN(estValue) ? null : estValue,
          manufactureYear: year ? Number(year) : null,
          ownership: ownership || null,
          documentIds: colDocs.map((d) => d.id),
        } : null,
      }).then(() => qc.invalidateQueries({ queryKey: qk.drafts })).catch(() => { /* keep typing */ });
    }, 800);
    return () => window.clearTimeout(handle);
  }, [product, amountText, termText, purpose, colType, description, valueText, year, ownership, colDocs,
    amount, term, estValue, qc]);

  async function startOver() {
    if (!product) return;
    saving.current = true;
    try {
      await Api.discardLoanDraft(product);
    } catch { /* it may already be gone */ }
    setAmountText(''); setTermText(''); setPurpose('');
    setColType(''); setDescription(''); setValueText(''); setYear(''); setOwnership('');
    setColDocs([]); setResumed(null); setErrs({});
    await qc.invalidateQueries({ queryKey: qk.drafts });
    saving.current = false;
  }

  const productOptions = useMemo(() => (Object.keys(PRODUCTS) as Product[]).map((p) => {
    const reason = productEligibility(p, profile);
    return { value: p, label: PRODUCTS[p].name, description: reason ?? PRODUCTS[p].tagline, disabled: !!reason };
  }), [profile]);

  function validate() {
    const e: Record<string, string> = {};
    if (!product) { e.product = msg('PRODUCT_REQUIRED'); return e; }
    const a = validateAmount(product, amount === null || Number.isNaN(amount) ? null : amount);
    if (a) e.amount = Number.isNaN(amount) ? msg('AMOUNT_NOT_WHOLE') : a;
    if (!a && product === 'SA' && profile) {
      const max = profile.monthlyIncome * SA_MAX_SALARY_MONTHS;
      if (amount! > max) e.amount = msg('SA_MAX_SALARY', { max: formatVND(max) });
    }
    const t = validateTerm(product, term, ct);
    if (t) e.termMonths = t;
    if (!purpose) e.purpose = msg('PURPOSE_REQUIRED');
    if (product === 'SL') {
      if (!colType) e['collateral.type'] = msg('COLLATERAL_TYPE_REQUIRED');
      const dl = description.trim().length;
      if (dl < 10 || dl > 255) e['collateral.description'] = msg('COLLATERAL_DESCRIPTION_INVALID');
      if (estValue === null || Number.isNaN(estValue) || estValue <= 0) e['collateral.estimatedValue'] = msg('COLLATERAL_VALUE_REQUIRED');
      const y = colType === 'CAR' ? validateCarYear(/^\d{4}$/.test(year) ? Number(year) : null, bankYear) : null;
      if (y) e['collateral.manufactureYear'] = y;
      if (!ownership) e['collateral.ownership'] = msg('COLLATERAL_OWNERSHIP_REQUIRED');
      for (const d of neededDocs) {
        if (!colDocs.some((x) => x.type === d)) e[`collateral.docs.${d}`] = msg('COLLATERAL_DOC_REQUIRED', { doc: DOC_LABEL[d].charAt(0).toLowerCase() + DOC_LABEL[d].slice(1) });
      }
    }
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    setApiError(null);
    const e = validate();
    setErrs(e);
    if (Object.keys(e).length) {
      window.setTimeout(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    // Checked here, so the customer sees any mistake in the form before being sent away, not after.
    // What they typed is already kept, so the identity detour costs them nothing.
    if (!verified) {
      nav('/app/onboarding');
      return;
    }
    setBusy(true);
    try {
      const app = await Api.requestLoan({
        product: product as Product, amount: amount!, termMonths: term!, purpose,
        collateral: product === 'SL' ? {
          type: colType as CollateralType, description: description.trim(), estimatedValue: estValue!, ownership: ownership as 'SOLE',
          manufactureYear: colType === 'CAR' ? Number(year) : undefined, documentIds: colDocs.filter((d) => neededDocs.includes(d.type as CollateralDocType)).map((d) => d.id),
        } : undefined,
      }, idemKey.current);
      await qc.invalidateQueries({ queryKey: qk.drafts });
      await qc.invalidateQueries({ queryKey: qk.loans });
      nav(`/app/loans/applications/${app.id}`);
    } catch (err) {
      setErrs(fieldErrors(err));
      setApiError(err);
      idemKey.current = crypto.randomUUID();
    } finally {
      setBusy(false);
    }
  }

  const range = product ? termRange(product, ct) : null;
  return (
    <div className="lf-stack" style={{ gap: 24 }}>
      <PageHeader title={t('APPLY_TITLE')} subtitle={t('APPLY_SUBTITLE')} />
      {!verified && (
        <Alert tone="info" title={t('APPLY_UNVERIFIED_TITLE')} data-testid="apply-unverified">
          {t('APPLY_UNVERIFIED')} <Link to="/app/onboarding">{t('APPLY_CONTINUE_SETUP')}</Link>
        </Alert>
      )}
      {resumed && (
        <Alert tone="success" title={t('APPLY_RESUMED_TITLE')} data-testid="apply-draft-restored">
          {t('APPLY_RESUMED', { when: formatDateTime(resumed.updatedAt), until: formatDate(resumed.keptUntil) })}{' '}
          <button type="button" className="lf-link" onClick={startOver} data-testid="apply-start-over">
            {t('APPLY_START_OVER')}
          </button>
        </Alert>
      )}
      <form onSubmit={submit} noValidate data-testid="apply-form">
        <div className="apply-grid">
          <div className="lf-stack">
            <FormError error={apiError} testId="apply-error" />
            <Card title={t('APPLY_LOAN_CARD')}>
              <div className="lf-stack">
                <RadioCards legend={t('APPLY_PRODUCT')} name="product" value={product} onChange={(v) => { setProduct(v); setErrs({}); }} options={productOptions} error={errs.product} />
                {rule && (
                  <div className="lf-grid-2">
                    <Field
                      label={t('COL_AMOUNT')}
                      required
                      id="amount"
                      error={errs.amount ?? amountErr}
                      hint={t('APPLY_AMOUNT_HINT', {
                        min: formatVND(rule.minAmount),
                        max: formatVND(rule.maxAmount),
                        step: formatVND(rule.step),
                      })}
                    >
                      <TextInput inputMode="numeric" value={amountText} onChange={(e) => setAmountText(groupDigits(e.target.value))} data-testid="amount" />
                    </Field>
                    <Field
                      label={t('APPLY_TERM')}
                      required
                      id="term"
                      error={errs.termMonths ?? termErr}
                      hint={range ? t('APPLY_TERM_HINT', { min: range.min, max: range.max }) : undefined}
                    >
                      <TextInput type="number" inputMode="numeric" min={range?.min} max={range?.max} value={termText} onChange={(e) => setTermText(e.target.value)} data-testid="term" />
                    </Field>
                  </div>
                )}
                {rule && (
                  <Field label={t('APP_PURPOSE')} required id="purpose" error={errs.purpose}>
                    <Select value={purpose} onChange={(e) => setPurpose(e.target.value)} data-testid="purpose">
                      <option value="">{t('APPLY_PURPOSE_SELECT')}</option>
                      {LOAN_PURPOSES.map((p) => <option key={p} value={p}>{p}</option>)}
                    </Select>
                  </Field>
                )}
              </div>
            </Card>

            {product === 'SL' && (
              <Card title={t('COLLATERAL_CARD')} subtitle={t('APPLY_COLLATERAL_SUBTITLE')}>
                <div className="lf-stack" data-testid="collateral-section">
                  <RadioCards
                    legend={t('APPLY_COLLATERAL_TYPE')}
                    name="colType"
                    value={colType}
                    onChange={(v) => setColType(v)}
                    error={errs['collateral.type']}
                    options={(Object.keys(COLLATERAL_RULES) as CollateralType[]).map((kind) => ({
                      value: kind,
                      label: COLLATERAL_RULES[kind].label,
                      description: t('APPLY_COLLATERAL_TYPE_HINT', {
                        ltv: COLLATERAL_RULES[kind].maxLtv,
                        months: COLLATERAL_RULES[kind].maxTerm,
                      }),
                    }))}
                  />
                  <Field
                    label={t('COLLATERAL_DESCRIPTION')}
                    required
                    id="col-desc"
                    error={errs['collateral.description']}
                    hint={colType === 'CAR' ? t('APPLY_COLLATERAL_DESC_CAR') : t('APPLY_COLLATERAL_DESC_PROPERTY')}
                  >
                    <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} data-testid="collateral-description" />
                  </Field>
                  <div className="lf-grid-2">
                    <Field
                      label={t('APPLY_ESTIMATED_VALUE')}
                      required
                      id="col-value"
                      error={errs['collateral.estimatedValue']}
                      hint={t('APPLY_ESTIMATED_VALUE_HINT')}
                    >
                      <TextInput inputMode="numeric" value={valueText} onChange={(e) => setValueText(groupDigits(e.target.value))} data-testid="collateral-value" />
                    </Field>
                    {colType === 'CAR' && (
                      <Field
                        label={t('APPLY_YEAR')}
                        required
                        id="col-year"
                        error={errs['collateral.manufactureYear']}
                        hint={t('APPLY_YEAR_HINT')}
                      >
                        <TextInput inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, ''))} data-testid="collateral-year" />
                      </Field>
                    )}
                  </div>
                  <RadioCards
                    legend={t('APPLY_OWNER_LEGEND')}
                    name="ownership"
                    value={ownership}
                    onChange={(v) => setOwnership(v)}
                    error={errs['collateral.ownership']}
                    options={[
                      { value: 'SOLE', label: t('COLLATERAL_OWNER_ME') },
                      { value: 'JOINT_SPOUSE', label: t('COLLATERAL_OWNER_SPOUSE'), description: t('APPLY_OWNER_SPOUSE_HINT') },
                    ]}
                  />
                  {neededDocs.map((docType) => (
                    <DocUploader
                      key={docType}
                      type={docType}
                      required
                      docs={colDocs.filter((d) => d.type === docType)}
                      invalidate={[]}
                      error={errs[`collateral.docs.${docType}`]}
                      onUploaded={(d) => setColDocs((x) => [...x, d])}
                      onRemoved={(id) => setColDocs((x) => x.filter((d) => d.id !== id))}
                    />
                  ))}
                </div>
              </Card>
            )}
          </div>

          <div className="summary">
            <Card title={t('APPLY_ESTIMATE_CARD')} data-testid="quote-card">
              {!quote ? (
                <p className="lf-muted" data-testid="quote-empty">
                  {quoteBusy ? <Spinner label={t('APPLY_CALCULATING')} /> : t('APPLY_ESTIMATE_EMPTY')}
                </p>
              ) : (
                <div aria-live="polite">
                  <div className="summary-row"><span>{t('APPLY_INTEREST_RATE')}</span><strong data-testid="quote-rate">{formatRate(quote.rate)}</strong></div>
                  <div className="summary-row"><span>{t('APPLY_TOTAL_INTEREST')}</span><strong data-testid="quote-interest">{formatVND(quote.totalInterest)}</strong></div>
                  <div className="summary-row"><span>{t('APPLY_FEE')}</span><strong data-testid="quote-fee">{formatVND(quote.fee)}</strong></div>
                  <div className="summary-row"><span>{t('APPLY_YOU_RECEIVE')}</span><strong data-testid="quote-net">{formatVND(quote.netAmount)}</strong></div>
                  <div className="summary-row"><span>{t('APPLY_TOTAL_REPAY')}</span><strong data-testid="quote-total">{formatVND(quote.totalPayable)}</strong></div>
                  <div className="summary-row summary-total"><span>{t('APPLY_MONTHLY')}</span><strong data-testid="quote-emi">{formatVND(quote.emi)}</strong></div>
                  {product === 'SL' && colType && estValue && !Number.isNaN(estValue) && (
                    <p className="lf-small lf-muted" style={{ marginTop: 8 }} data-testid="ltv-hint">
                      {t('APPLY_LTV_HINT', {
                        amount: formatVND(Math.floor((estValue * COLLATERAL_RULES[colType].maxLtv) / 100 / 10_000_000) * 10_000_000),
                      })}
                    </p>
                  )}
                  <p className="lf-small lf-muted" style={{ marginTop: 8 }} data-testid="quote-footnote">
                    {verified ? t('APPLY_INDICATIVE') : t('APPLY_BEST_RATE')}
                  </p>
                </div>
              )}
              <div style={{ marginTop: 16 }}>
                <Button type="submit" block loading={busy} data-testid="apply-submit">
                  {verified ? t('APPLY_SUBMIT') : t('APPLY_UNVERIFIED_SUBMIT')}
                </Button>
              </div>
            </Card>
          </div>
        </div>
      </form>
    </div>
  );
}
