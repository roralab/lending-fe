import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  Alert, Button, Card, DescriptionList, Field, Modal, PageHeader, Spinner, TextInput, Textarea,
  Timeline, formatDate, formatRate, formatVND, parseAmount,
} from '@lendflow/ui';
import { Api, useAction, useContract } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { useAuth } from '../../auth/AuthProvider';
import type { SettlementQuote } from '../../api/types';
import { PAYMENT_TYPE_LABELS, PRODUCT_LABELS, TEXT } from '../../shared/labels';
import {
  CollateralStatusBadge, ContractStatusBadge, DebtGroup, ItemStatusBadge, OrderStatusBadge,
  PaymentStatusBadge, RefusalAlert, dateTime,
} from '../../shared/views';

const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export function ContractPage() {
  const { contractNo = '' } = useParams();
  const { has } = useAuth();
  const isMaker = has('ops_maker', 'admin');
  const query = useContract(contractNo);
  const detail = query.data;

  const [paying, setPaying] = useState(false);
  const [settling, setSettling] = useState<SettlementQuote | null>(null);
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(newKey);
  const [quoteError, setQuoteError] = useState<unknown>(null);

  const close = () => { setPaying(false); setSettling(null); setNote(''); setKey(newKey()); pay.reset(); settle.reset(); };

  const pay = useAction(
    (body: { amount: number; note: string }, idempotencyKey) =>
      Api.recordPayment(contractNo, { type: 'INSTALLMENT', amount: body.amount, note: body.note || null }, idempotencyKey),
    close,
  );
  const settle = useAction((_: unknown, idempotencyKey) => Api.settle(contractNo, idempotencyKey), close);

  if (query.isLoading) return <Card><Spinner label="Loading the contract" /></Card>;
  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="lf-stack">
        <PageHeader title="Contract" back={<Link to="/contracts">Back to the contracts</Link>} />
        {notFound
          ? <Alert tone="warning" title="No such contract" data-testid="contract-not-found">{TEXT.notFound}</Alert>
          : <RefusalAlert error={query.error} testId="contract-error" />}
      </div>
    );
  }
  if (!detail) return null;

  const k = detail.summary;
  const payable = k.status === 'ACTIVE' || k.status === 'OVERDUE';
  const amount = parseAmount(amountText) ?? 0;
  const amountError = amount <= 0
    ? 'Enter the amount received.'
    : amount > k.totalOutstanding
      ? `A payment cannot be more than ${formatVND(k.totalOutstanding)}.`
      : null;

  async function openSettlement() {
    setQuoteError(null);
    try {
      setSettling(await Api.settlementQuote(contractNo));
      setKey(newKey());
    } catch (e) {
      setQuoteError(e);
    }
  }

  return (
    <div className="lf-stack">
      <PageHeader
        title={`${PRODUCT_LABELS[k.product]} · ${k.contractNo}`}
        subtitle={`${k.borrowerName ?? k.customerId} · ${k.customerId} · from application ${k.applicationId}`}
        back={<Link to="/contracts" data-testid="back-to-contracts">Back to the contracts</Link>}
        actions={<ContractStatusBadge status={k.status} />}
      />

      {(pay.isError || settle.isError || !!quoteError) && (
        <RefusalAlert error={pay.error ?? settle.error ?? quoteError} testId="action-error" />
      )}

      <div className="work-split">
        <div className="lf-stack">
          <Card title="The loan">
            <DescriptionList
              columns={2}
              items={[
                { term: 'Principal', value: formatVND(k.principal), testId: 'principal' },
                { term: 'Rate', value: formatRate(k.rate) },
                { term: 'Term', value: `${k.termMonths} months` },
                { term: 'Instalment', value: formatVND(k.emi), testId: 'emi' },
                { term: 'Disbursement fee', value: formatVND(detail.fee), testId: 'fee' },
                { term: 'Paid out to the customer', value: formatVND(detail.netAmount), testId: 'net' },
                { term: 'Signed', value: dateTime(detail.signedAt) },
                { term: 'Disbursed on', value: k.disbursedOn ? formatDate(k.disbursedOn) : '—', testId: 'disbursed-on' },
                { term: 'First payment', value: k.firstDueDate ? formatDate(k.firstDueDate) : '—' },
                { term: 'Sign by', value: k.signDeadline ? formatDate(k.signDeadline) : '—' },
              ]}
            />
          </Card>

          <Card title="Where it stands today">
            <DescriptionList
              columns={2}
              items={[
                { term: 'Outstanding principal', value: formatVND(k.outstandingPrincipal), testId: 'outstanding' },
                { term: 'Total to clear today', value: formatVND(k.totalOutstanding), testId: 'total-outstanding' },
                { term: 'Overdue amount', value: formatVND(k.overdueAmount), testId: 'overdue-amount' },
                { term: 'Late charges', value: formatVND(k.penaltyAccrued), testId: 'penalty' },
                { term: 'Days past due', value: <DebtGroup dpd={k.dpd} group={k.debtGroup} /> },
                { term: 'Next due', value: k.nextDueDate ? formatDate(k.nextDueDate) : '—' },
              ]}
            />
          </Card>

          {detail.collateral && (
            <Card title="Collateral" actions={<CollateralStatusBadge status={detail.collateral.status} />}>
              <DescriptionList
                columns={2}
                items={[
                  { term: 'Collateral id', value: <span className="lf-mono">{detail.collateral.collateralId}</span> },
                  { term: 'Type', value: detail.collateral.type },
                  { term: 'Appraised value', value: formatVND(detail.collateral.value) },
                  { term: 'Highest loan it allows', value: formatVND(detail.collateral.maxAmount) },
                  { term: 'Registration number', value: detail.collateral.registrationNo ?? 'Not registered yet' },
                  { term: 'Registered on', value: detail.collateral.registeredOn ? formatDate(detail.collateral.registeredOn) : '—' },
                  { term: 'Registered by', value: detail.collateral.maker ?? '—' },
                  { term: 'Confirmed by', value: detail.collateral.checker ?? '—' },
                  { term: 'Released on', value: detail.collateral.releasedOn ? formatDate(detail.collateral.releasedOn) : '—' },
                  { term: 'Release due', value: detail.collateral.releaseDueOn ? formatDate(detail.collateral.releaseDueOn) : '—' },
                ]}
              />
              {detail.collateral.releaseSlaBreached && (
                <Alert tone="warning" title="The release is late" data-testid="release-late">
                  The security should have been released within five working days of the loan closing.
                </Alert>
              )}
            </Card>
          )}

          <Card title="Repayment schedule" flush>
            <div className="lf-table-wrap">
              <table className="lf-table" data-testid="schedule-table">
                <thead>
                  <tr>
                    <th>#</th><th>Due date</th><th className="num">Principal</th><th className="num">Interest</th>
                    <th className="num">Instalment</th><th className="num">Paid</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.schedule.map((row) => (
                    <tr key={row.no} data-testid={`schedule-row-${row.no}`}>
                      <td>{row.no}</td>
                      <td>{formatDate(row.dueDate)}</td>
                      <td className="num">{formatVND(row.principal)}</td>
                      <td className="num">{formatVND(row.interest)}</td>
                      <td className="num">{formatVND(row.amount)}</td>
                      <td className="num">{formatVND(row.paidAmount)}</td>
                      <td><ItemStatusBadge status={row.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Payments" flush>
            {detail.payments.length === 0 ? (
              <p className="lf-muted" style={{ padding: '0 24px 20px' }}>Nothing paid yet.</p>
            ) : (
              <div className="lf-table-wrap">
                <table className="lf-table" data-testid="payments-table">
                  <thead>
                    <tr><th>Payment</th><th>Type</th><th className="num">Amount</th><th>Allocated</th><th>Source</th><th>Recorded by</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {[...detail.payments].reverse().map((p) => (
                      <tr key={p.id}>
                        <td className="lf-mono">{p.id}<div className="lf-small lf-muted">{dateTime(p.createdAt)}</div></td>
                        <td>{PAYMENT_TYPE_LABELS[p.type]}</td>
                        <td className="num">{formatVND(p.amount)}</td>
                        <td className="lf-small">
                          {p.allocation ? [
                            p.allocation.penalty ? `late charges ${formatVND(p.allocation.penalty)}` : null,
                            p.allocation.overdueInterest ? `overdue interest ${formatVND(p.allocation.overdueInterest)}` : null,
                            p.allocation.overduePrincipal ? `overdue principal ${formatVND(p.allocation.overduePrincipal)}` : null,
                            p.allocation.interest ? `interest ${formatVND(p.allocation.interest)}` : null,
                            p.allocation.principal ? `principal ${formatVND(p.allocation.principal)}` : null,
                          ].filter(Boolean).join(', ') : '—'}
                        </td>
                        <td>{p.source === 'CUSTOMER' ? 'The customer' : 'Operations'}</td>
                        <td>
                          {p.recordedBy ?? '—'}
                          {p.note && <div className="lf-small lf-muted" data-testid={`payment-note-${p.id}`}>“{p.note}”</div>}
                        </td>
                        <td><PaymentStatusBadge status={p.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Disbursement orders">
            {detail.disbursements.length === 0 ? (
              <p className="lf-muted">No order has been raised.</p>
            ) : (
              <div data-testid="orders-timeline">
                <Timeline
                  items={detail.disbursements.map((o) => ({
                    title: `${o.id} · ${formatVND(o.amount)}`,
                    meta: `raised by ${o.maker ?? '—'} ${dateTime(o.createdAt)}${o.checker ? ` · decided by ${o.checker} ${dateTime(o.decidedAt)}` : ''}`,
                    tone: o.status === 'APPROVED' ? 'success' : o.status === 'REJECTED' ? 'danger' : 'warning',
                    body: (
                      <span className="lf-row" style={{ gap: 8 }}>
                        <OrderStatusBadge status={o.status} />
                        {o.rejectReason && <span>{o.rejectReason}</span>}
                        {o.transactionRef && <span className="lf-mono lf-small">{o.transactionRef}</span>}
                      </span>
                    ),
                  }))}
                />
              </div>
            )}
          </Card>
        </div>

        <div className="sticky-panel">
          <Card title="Record a payment" subtitle="For money that reached the bank outside the app.">
            {!payable ? (
              <p className="lf-muted" data-testid="not-payable">
                Only a running or overdue loan takes a payment. This one is {k.status.toLowerCase().replace('_', ' ')}.
              </p>
            ) : !isMaker ? (
              <p className="lf-muted" data-testid="maker-only">Recording a payment is a maker's job.</p>
            ) : (
              <div className="lf-stack">
                <Field
                  label="Amount received"
                  hint={`Up to ${formatVND(k.totalOutstanding)}. Allocated to late charges, overdue interest, overdue principal, then the instalments to come.`}
                  error={amountText ? amountError : null}
                  required
                >
                  <TextInput data-testid="payment-amount" inputMode="numeric" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
                </Field>
                <Field label="Note" hint="Optional; it goes on the payment.">
                  <Textarea data-testid="payment-note" value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <Button data-testid="payment-review" disabled={!!amountError || !amountText} onClick={() => { setPaying(true); setKey(newKey()); }}>
                  Review the payment
                </Button>
                <hr className="lf-rule" />
                <Button variant="secondary" data-testid="settle-quote" onClick={() => { void openSettlement(); }}>
                  Settle the loan in full
                </Button>
                {k.nextDueDate && (
                  <p className="lf-small lf-muted">
                    The instalment due {formatDate(k.nextDueDate)} is {formatVND(k.emi)}.
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Modal
        open={paying}
        title={TEXT.confirmTitle}
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} data-testid="payment-cancel">Back</Button>
            <Button loading={pay.isPending} data-testid="payment-confirm" onClick={() => pay.mutate({ body: { amount, note: note.trim() }, idempotencyKey: key })}>
              Record {formatVND(amount)}
            </Button>
          </>
        }
      >
        <div className="lf-stack-sm">
          <p>Recording <strong>{formatVND(amount)}</strong> against <strong>{k.contractNo}</strong>.</p>
          <p className="lf-muted">
            The customer sees it in their app once app A has the event, and the schedule below updates with the
            allocation the service works out.
          </p>
        </div>
      </Modal>

      <Modal
        open={!!settling}
        title="Settle the loan in full"
        onClose={close}
        footer={
          <>
            <Button variant="secondary" onClick={close} data-testid="settle-cancel">Back</Button>
            <Button loading={settle.isPending} data-testid="settle-confirm" onClick={() => settle.mutate({ body: null, idempotencyKey: key })}>
              Take {formatVND(settling?.total)}
            </Button>
          </>
        }
      >
        {settling && (
          <div data-testid="settlement-breakdown" className="lf-stack-sm">
            <DescriptionList
              items={[
                { term: 'Outstanding principal', value: formatVND(settling.outstandingPrincipal) },
                { term: 'Interest to today', value: formatVND(settling.accruedInterest) },
                { term: 'Overdue amount', value: formatVND(settling.overdueAmount) },
                { term: 'Late charges', value: formatVND(settling.penalty) },
                { term: `Early repayment fee (${settling.feeRate}%)`, value: formatVND(settling.fee) },
                { term: 'Total', value: <strong data-testid="settlement-total">{formatVND(settling.total)}</strong> },
              ]}
            />
            <p className="lf-small lf-muted">As of {formatDate(settling.asOf)}. The fee is 3% inside the first year and 1% after.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default ContractPage;
