import { type FormEvent, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert, Badge, Button, Card, Checkbox, DescriptionList, Field, Modal, PageHeader, Spinner, Stat, Syncing, TextInput,
  formatDate, formatDateTime, formatRate, formatVND,
} from '@lendflow/ui';
import { Api, qk, useContract } from '../../api/endpoints';
import { WaitingForBank } from '../../shared/waiting';
import { errorText } from '../../api/client';
import type { Contract, OtpChallenge, SettlementQuote } from '../../api/types';
import { FormError, StatusBadge, fieldErrors, groupDigits, toAmount } from '../../shared/helpers';
import { msg } from '../../shared/messages';
import { COLLATERAL_LABEL, CONTRACT_LABEL, ITEM_LABEL, PRODUCT_NAME } from '../../shared/status';
import { t } from '../../shared/text';
import { mmss, useCountdown } from '../auth/OtpForm';

export default function ContractPage() {
  const { no = '' } = useParams();
  const q = useContract(no);
  if (q.isPending) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const k = q.data;
  const live = k.status === 'ACTIVE' || k.status === 'OVERDUE';
  return (
    <div className="lf-stack" style={{ gap: 20 }}>
      <PageHeader
        back={<Link className="lf-back" to="/app/loans">{t('CONTRACT_BACK')}</Link>}
        title={t('CONTRACT_TITLE', { product: PRODUCT_NAME[k.product] })}
        subtitle={<span className="lf-mono" data-testid="contract-no">{k.contractNo}</span>}
        actions={<>{k.syncing && <Syncing />}<StatusBadge status={k.status} map={CONTRACT_LABEL} testId="contract-status" /></>}
      />
      {k.status === 'PENDING_SIGNATURE' && <SignContract k={k} />}
      {k.status === 'SIGNED' && (
        <Alert tone="info" title={t('CONTRACT_SIGNED_TITLE')} data-testid="awaiting-disbursement">
          {t('CONTRACT_SIGNED_BODY', { at: formatDateTime(k.signedAt), amount: formatVND(k.netAmount) })}
          {k.collateral && k.collateral.status !== 'PLEDGED'
            ? t('CONTRACT_SIGNED_AFTER_PLEDGE')
            : t('CONTRACT_SIGNED_WITHIN_DAY')}.
        </Alert>
      )}
      {k.status === 'EXPIRED' && (
        <Alert tone="error" title={t('CONTRACT_EXPIRED_TITLE')} data-testid="contract-expired">{msg('CONTRACT_EXPIRED')}</Alert>
      )}
      {k.status === 'OVERDUE' && (
        <Alert
          tone="error"
          title={t('CONTRACT_OVERDUE_TITLE', { days: k.dpd, unit: k.dpd === 1 ? t('CONTRACT_DAY') : t('CONTRACT_DAYS') })}
          data-testid="overdue-alert"
        >
          {t('CONTRACT_OVERDUE_BODY', { amount: formatVND(k.overdueAmount), penalty: formatVND(k.penaltyAccrued) })}
        </Alert>
      )}
      {(k.status === 'SETTLED' || k.status === 'CLOSED') && (
        <Alert
          tone="success"
          title={k.status === 'SETTLED' ? t('CONTRACT_SETTLED_TITLE') : t('CONTRACT_CLOSED_TITLE')}
          data-testid="loan-finished"
        >
          {t('CONTRACT_FINISHED_BODY')}
        </Alert>
      )}
      {live && <LiveLoan k={k} />}
      <Card title={t('CONTRACT_TERMS')}>
        <DescriptionList columns={2} items={[
          { term: t('CONTRACT_LOAN_AMOUNT'), value: formatVND(k.principal), testId: 'c-principal' },
          { term: t('APPLY_INTEREST_RATE'), value: formatRate(k.rate), testId: 'c-rate' },
          { term: t('COL_TERM'), value: `${k.termMonths} ${t('MONTHS_SUFFIX')}` },
          { term: t('APPLY_MONTHLY'), value: formatVND(k.emi), testId: 'c-emi' },
          { term: t('APPLY_FEE'), value: formatVND(k.fee), testId: 'c-fee' },
          { term: t('APPLY_YOU_RECEIVE'), value: formatVND(k.netAmount), testId: 'c-net' },
          { term: t('CONTRACT_DISBURSED_ON'), value: formatDate(k.disbursedAt) },
          { term: t('CONTRACT_FIRST_PAYMENT'), value: formatDate(k.firstDueDate ?? k.schedule[0]?.dueDate) },
        ]} />
      </Card>
      {k.collateral && (
        <Card title={t('COLLATERAL_CARD')} actions={<StatusBadge status={k.collateral.status} map={COLLATERAL_LABEL} testId="contract-collateral-status" />}>
          <DescriptionList columns={2} items={[
            { term: t('COLLATERAL_DESCRIPTION'), value: k.collateral.description },
            { term: t('COLLATERAL_APPRAISED_VALUE'), value: formatVND(k.collateral.appraisal?.value) },
            {
              term: t('COLLATERAL_REGISTRATION'),
              value: k.collateral.pledge
                ? `${k.collateral.pledge.registrationNo} · ${formatDate(k.collateral.pledge.registeredAt)}`
                : t('CONTRACT_NOT_REGISTERED'),
            },
            { term: t('CONTRACT_RELEASED_ON'), value: formatDate(k.collateral.releasedAt) },
          ]} />
        </Card>
      )}
      <Schedule k={k} />
      {k.payments.length > 0 && <Payments k={k} />}
    </div>
  );
}

const CONTRACT_TEXT = [
  'The Bank lends the Borrower the Loan Amount on the terms in this contract. Interest is charged on the reducing balance at the Interest Rate.',
  'The Borrower repays in equal monthly instalments on the payment day shown in the schedule. The last instalment may differ to clear the balance.',
  'If an instalment is not paid in full on its due date, late interest of 150% of the Interest Rate applies to the overdue principal for each day it remains unpaid.',
  'The Borrower may repay the whole loan early. An early repayment fee of 3% of the outstanding principal applies in the first 12 months after disbursement, and 1% afterwards.',
  'The Bank deducts a disbursement fee of 1% of the Loan Amount (minimum 200,000 VND) from the money sent to the Borrower.',
];

function SignContract({ k }: { k: Contract }) {
  const qc = useQueryClient();
  const [agree, setAgree] = useState(false);
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [code, setCode] = useState('');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const expiresIn = useCountdown(challenge?.expiresInSeconds);
  const resendIn = useCountdown(challenge?.resendAvailableInSeconds);

  async function sendCode() {
    setApiError(null);
    if (!agree) { setErrs({ agree: msg('CONTRACT_TERMS_REQUIRED') }); return; }
    setErrs({});
    setBusy('otp');
    try {
      setChallenge(challenge ? await Api.resendOtp(challenge.challengeId) : await Api.signOtp(k.contractNo));
    } catch (e) { setApiError(e); } finally { setBusy(null); }
  }

  async function sign(ev: FormEvent) {
    ev.preventDefault();
    setApiError(null);
    if (!/^\d{6}$/.test(code)) { setErrs({ code: msg('OTP_FORMAT') }); return; }
    setErrs({});
    setBusy('sign');
    try {
      await Api.sign(k.contractNo, { challengeId: challenge!.challengeId, code, agree });
      await qc.invalidateQueries();
    } catch (e) { setErrs(fieldErrors(e)); setApiError(e); setCode(''); } finally { setBusy(null); }
  }

  if (k.signedAt) {
    return (
      <Alert tone="info" title={t('SIGNATURE_RECEIVED')} data-testid="signature-received">
        <WaitingForBank
          syncing
          label={t('WAITING_SIGNATURE')}
          onRefresh={() => { void qc.invalidateQueries({ queryKey: qk.contract(k.contractNo) }); }}
          testId="signature-waiting"
        />
      </Alert>
    );
  }

  return (
    <Card
      title={t('CONTRACT_SIGN_TITLE')}
      subtitle={(
        <>
          {t('CONTRACT_SIGN_BY_BEFORE')}
          <strong data-testid="sign-deadline">{formatDate(k.signDeadline)}</strong>
          {t('CONTRACT_SIGN_BY_AFTER')}
        </>
      )}
      data-testid="sign-card"
    >
      <div className="lf-stack">
        <div style={{ maxHeight: 180, overflow: 'auto', border: '1px solid var(--lf-line)', borderRadius: 6, padding: 14, fontSize: 14, background: '#fbfcfd' }} tabIndex={0} aria-label={t('CONTRACT_TEXT_LABEL')}>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {CONTRACT_TEXT.map((clause) => <li key={clause}>{clause}</li>)}
          </ol>
        </div>
        <Checkbox checked={agree} onChange={(e) => setAgree(e.target.checked)} error={errs.agree} data-testid="sign-agree"
          label={t('CONTRACT_AGREE', { contractNo: k.contractNo })} />
        <FormError error={apiError} testId="sign-error" />
        {!challenge ? (
          <div><Button onClick={sendCode} loading={busy === 'otp'} data-testid="sign-send-code">{t('CONTRACT_SEND_CODE')}</Button></div>
        ) : (
          <form className="lf-stack" onSubmit={sign} noValidate>
            <p className="lf-small">
              {t('CONTRACT_CODE_SENT')} <strong>{challenge.maskedPhone}</strong>.{' '}
              {expiresIn > 0 ? t('CONTRACT_CODE_EXPIRES', { time: mmss(expiresIn) }) : t('CONTRACT_CODE_EXPIRED')}
            </p>
            <Field label={t('CONTRACT_SIGNING_CODE')} required id="sign-code" error={errs.code}>
              <TextInput className="lf-input-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="sign-code" />
            </Field>
            <div className="lf-row">
              <Button type="submit" loading={busy === 'sign'} data-testid="sign-submit">{t('CONTRACT_SIGN_SUBMIT')}</Button>
              <Button variant="ghost" onClick={sendCode} disabled={resendIn > 0} data-testid="sign-resend">
                {resendIn > 0 ? t('CONTRACT_NEW_CODE_IN', { seconds: resendIn }) : t('OTP_RESEND')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

function LiveLoan({ k }: { k: Contract }) {
  const qc = useQueryClient();
  const [amountText, setAmountText] = useState(k.nextDue ? k.nextDue.amount.toLocaleString('en-US') : '');
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<null | { type: 'INSTALLMENT'; amount: number } | { type: 'SETTLEMENT'; quote: SettlementQuote }>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const idem = useRef(crypto.randomUUID());
  const processing = k.payments.some((p) => p.status === 'PROCESSING');

  function review(ev: FormEvent) {
    ev.preventDefault();
    setApiError(null);
    const a = toAmount(amountText);
    if (a === null || Number.isNaN(a) || a <= 0) { setError(msg('PAYMENT_AMOUNT_REQUIRED')); return; }
    if (a > k.totalOutstanding) { setError(msg('PAYMENT_EXCEEDS', { max: formatVND(k.totalOutstanding) })); return; }
    setError(null);
    idem.current = crypto.randomUUID();
    setConfirm({ type: 'INSTALLMENT', amount: a });
  }

  async function settlementQuote() {
    setApiError(null); setBusy('quote');
    try {
      idem.current = crypto.randomUUID();
      setConfirm({ type: 'SETTLEMENT', quote: await Api.settlementQuote(k.contractNo) });
    } catch (e) { setApiError(e); } finally { setBusy(null); }
  }

  async function pay() {
    if (!confirm) return;
    setBusy('pay'); setApiError(null);
    try {
      await Api.pay(confirm.type === 'INSTALLMENT'
        ? { contractNo: k.contractNo, type: 'INSTALLMENT', amount: confirm.amount }
        : { contractNo: k.contractNo, type: 'SETTLEMENT' }, idem.current);
      setConfirm(null);
      await qc.invalidateQueries();
    } catch (e) {
      setApiError(e);
      setConfirm(null);
    } finally { setBusy(null); }
  }

  return (
    <>
      <Card>
        <div className="kpis">
          <Stat label={t('CONTRACT_OUTSTANDING')} value={formatVND(k.outstandingPrincipal)} testId="outstanding-principal" />
          <Stat label={t('CONTRACT_TOTAL_TODAY')} value={formatVND(k.totalOutstanding)} testId="total-outstanding" />
          <Stat
            label={k.status === 'OVERDUE' ? t('CONTRACT_OVERDUE_SINCE') : t('DASH_NEXT_PAYMENT')}
            value={k.nextDue ? formatDate(k.nextDue.dueDate) : '—'}
            testId="next-due-date"
          />
          <Stat
            label={k.status === 'OVERDUE' ? t('CONTRACT_DAYS_OVERDUE') : t('CONTRACT_AMOUNT_DUE')}
            value={k.status === 'OVERDUE' ? String(k.dpd) : formatVND(k.nextDue?.amount)}
            testId={k.status === 'OVERDUE' ? 'dpd' : 'next-due-amount'}
          />
        </div>
      </Card>
      <Card title={t('CONTRACT_PAY_TITLE')} subtitle={t('CONTRACT_PAY_SUBTITLE')} data-testid="pay-card">
        <div className="lf-stack">
          <FormError error={apiError} testId="payment-error" />
          {processing && (
            <Alert tone="info" data-testid="payment-processing">
              <WaitingForBank
                syncing
                label={t('WAITING_PAYMENT')}
                onRefresh={() => { void qc.invalidateQueries({ queryKey: qk.contract(k.contractNo) }); }}
                testId="payment-waiting"
              />
            </Alert>
          )}
          <form className="lf-row" style={{ alignItems: 'flex-end' }} onSubmit={review} noValidate>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Field
                label={t('COL_AMOUNT')}
                required
                id="pay-amount"
                error={error}
                hint={t('CONTRACT_PAY_HINT', { max: formatVND(k.totalOutstanding) })}
              >
                <TextInput inputMode="numeric" value={amountText} onChange={(e) => setAmountText(groupDigits(e.target.value))} data-testid="pay-amount" />
              </Field>
            </div>
            <Button type="submit" disabled={processing} data-testid="pay-review">{t('CONTRACT_PAY')}</Button>
          </form>
          <div className="lf-row-between" style={{ borderTop: '1px solid var(--lf-line-2)', paddingTop: 14 }}>
            <span className="lf-muted lf-small">{t('CONTRACT_SETTLE_QUESTION')}</span>
            <Button variant="secondary" onClick={settlementQuote} loading={busy === 'quote'} disabled={processing} data-testid="settle-quote">
              {t('CONTRACT_SETTLE')}
            </Button>
          </div>
        </div>
      </Card>
      <Modal
        open={!!confirm}
        title={confirm?.type === 'SETTLEMENT' ? t('CONTRACT_SETTLE_TITLE') : t('CONTRACT_PAY_CONFIRM_TITLE')}
        onClose={() => setConfirm(null)}
        footer={<>
          <Button variant="secondary" onClick={() => setConfirm(null)}>{t('CANCEL')}</Button>
          <Button onClick={pay} loading={busy === 'pay'} data-testid="pay-confirm">
            {t('CONTRACT_PAY_AMOUNT', {
              amount: formatVND(confirm?.type === 'SETTLEMENT' ? confirm.quote.total : confirm?.amount),
            })}
          </Button>
        </>}
      >
        {confirm?.type === 'SETTLEMENT' ? (
          <div data-testid="settlement-breakdown">
            {[
              [t('CONTRACT_OUTSTANDING'), confirm.quote.outstandingPrincipal],
              [t('CONTRACT_INTEREST_TO_DATE'), confirm.quote.accruedInterest],
              [t('CONTRACT_LATE_CHARGES'), confirm.quote.penalty],
              [t('CONTRACT_SETTLE_FEE', { rate: confirm.quote.feeRate }), confirm.quote.fee],
            ].map(([l, v]) => <div className="summary-row" key={String(l)}><span>{l}</span><strong>{formatVND(Number(v))}</strong></div>)}
            <div className="summary-row summary-total">
              <span>{t('CONTRACT_TOTAL')}</span>
              <strong data-testid="settlement-total">{formatVND(confirm.quote.total)}</strong>
            </div>
            <p className="lf-small lf-muted" style={{ marginTop: 8 }}>
              {t('CONTRACT_SETTLE_ASOF', { date: formatDate(confirm.quote.asOf) })}
            </p>
          </div>
        ) : (
          <p>
            {t('CONTRACT_PAY_BODY_BEFORE')}
            <strong>{formatVND(confirm?.type === 'INSTALLMENT' ? confirm.amount : 0)}</strong>
            {t('CONTRACT_PAY_BODY_AFTER', { contractNo: k.contractNo })}
          </p>
        )}
      </Modal>
    </>
  );
}

function Schedule({ k }: { k: Contract }) {
  return (
    <Card title={t('CONTRACT_SCHEDULE')} subtitle={k.disbursedAt ? undefined : t('CONTRACT_SCHEDULE_ESTIMATED')} flush>
      <div className="lf-table-wrap">
        <table className="lf-table" data-testid="schedule-table">
          <thead>
            <tr>
              <th>#</th>
              <th>{t('COL_DUE_DATE')}</th>
              <th className="num">{t('COL_PRINCIPAL')}</th>
              <th className="num">{t('COL_INTEREST')}</th>
              <th className="num">{t('COL_INSTALMENT')}</th>
              <th className="num">{t('COL_PAID')}</th>
              <th>{t('COL_STATUS')}</th>
            </tr>
          </thead>
          <tbody>
            {k.schedule.map((i) => (
              <tr key={i.no} data-testid={`schedule-row-${i.no}`}>
                <td>{i.no}</td>
                <td>{formatDate(i.dueDate)}</td>
                <td className="num">{formatVND(i.principal)}</td>
                <td className="num">{formatVND(i.interest)}</td>
                <td className="num">{formatVND(i.amount)}</td>
                <td className="num">{formatVND(i.paidAmount)}</td>
                <td><Badge tone={ITEM_LABEL[i.status][1]}>{ITEM_LABEL[i.status][0]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Payments({ k }: { k: Contract }) {
  return (
    <Card title={t('CONTRACT_PAYMENTS')} flush>
      <div className="lf-table-wrap">
        <table className="lf-table" data-testid="payments-table">
          <thead>
            <tr>
              <th>{t('COL_DATE')}</th>
              <th>{t('COL_TYPE')}</th>
              <th className="num">{t('COL_AMOUNT')}</th>
              <th>{t('COL_APPLIED_TO')}</th>
              <th>{t('COL_STATUS')}</th>
            </tr>
          </thead>
          <tbody>
            {[...k.payments].reverse().map((p) => (
              <tr key={p.id}>
                <td>{formatDateTime(p.createdAt)}</td>
                <td>{p.type === 'SETTLEMENT' ? t('PAYMENT_FULL_REPAYMENT') : t('PAYMENT_ONE')}</td>
                <td className="num">{formatVND(p.amount)}</td>
                <td className="lf-small">{p.allocation ? [
                  p.allocation.penalty && t('ALLOC_PENALTY', { amount: formatVND(p.allocation.penalty) }),
                  p.allocation.overdueInterest && t('ALLOC_OVERDUE_INTEREST', { amount: formatVND(p.allocation.overdueInterest) }),
                  p.allocation.overduePrincipal && t('ALLOC_OVERDUE_PRINCIPAL', { amount: formatVND(p.allocation.overduePrincipal) }),
                  p.allocation.interest && t('ALLOC_INTEREST', { amount: formatVND(p.allocation.interest) }),
                  p.allocation.principal && t('ALLOC_PRINCIPAL', { amount: formatVND(p.allocation.principal) }),
                ].filter(Boolean).join(', ') : '—'}</td>
                <td>
                  <Badge tone={p.status === 'COMPLETED' ? 'success' : 'info'}>
                    {p.status === 'COMPLETED' ? t('PAYMENT_COMPLETED') : t('PAYMENT_PROCESSING')}
                  </Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
