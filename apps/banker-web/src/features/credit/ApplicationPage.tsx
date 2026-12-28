import { Link, useParams } from 'react-router';
import {
  Alert, Badge, Card, DescriptionList, PageHeader, Spinner, Timeline, formatDate, formatVND,
} from '@lendflow/ui';
import { useApplication } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { ScoreFactor } from '../../api/types';
import {
  COLLATERAL_TYPE_LABELS, DTI_MAX, DTI_REVIEW, GRADE_LABELS, OFFICER_LIMIT, OWNERSHIP_LABELS,
  PRODUCT_LABELS, TEXT, flagLabel,
} from '../../shared/labels';
import {
  AppraisalStatusBadge, ApplicationStatusBadge, AutoOutcomeBadge, Dti, FlagChips, GradeBadge,
  RefusalAlert, ScoreMeter, SlaBadge, dateTime,
} from '../../shared/views';
import { CreditDecisionPanel } from './CreditDecisionPanel';

/** The factors the service stored, and the sum it says they come to. */
function ScoreBreakdown({ factors, score }: { factors: ScoreFactor[] | null; score: number | null }) {
  if (!factors?.length) return <p className="lf-muted">No breakdown was stored for this application.</p>;
  const total = factors.reduce((sum, f) => sum + f.points, 0);
  return (
    <div className="lf-stack-sm">
      <div className="lf-table-wrap">
        <table className="lf-table factors" data-testid="score-breakdown">
          <caption className="lf-sr-only">What moved the credit score</caption>
          <thead><tr><th scope="col">Factor</th><th scope="col" className="num">Points</th><th scope="col">Why</th></tr></thead>
          <tbody>
            {factors.map((f, i) => (
              <tr key={`${f.factor}-${i}`} data-testid={`factor-${f.factor}`}>
                <td>{f.factor}</td>
                <td className={`num ${f.points < 0 ? 'factor-points-negative' : 'factor-points-positive'}`}>
                  {f.points > 0 ? `+${f.points}` : f.points}
                </td>
                <td className="lf-muted">{f.note ?? ''}</td>
              </tr>
            ))}
            <tr>
              <td><strong>Total</strong></td>
              <td className="num" data-testid="factor-total"><strong>{total}</strong></td>
              <td className="lf-muted">
                {score != null && total !== score
                  ? `The score shown is ${score}; the factors come to ${total}.`
                  : 'The factors add up to the score shown.'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ApplicationPage() {
  const { applicationId = '' } = useParams();
  const query = useApplication(applicationId);
  const detail = query.data;

  if (query.isLoading) return <Card><Spinner label="Loading the application" /></Card>;
  if (query.isError) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <div className="lf-stack">
        <PageHeader title="Application" back={<Link to="/credit">Back to the queue</Link>} />
        {notFound
          ? <Alert tone="warning" title="No such application" data-testid="application-not-found">{TEXT.notFound}</Alert>
          : <RefusalAlert error={query.error} testId="application-error" />}
      </div>
    );
  }
  if (!detail) return null;

  const { summary, quote, collateral, appraisal, creditProfile, customerProfile } = detail;
  const secured = summary.product === 'SL';
  const emi = quote?.emi ?? null;

  return (
    <div className="lf-stack">
      <PageHeader
        title={`${PRODUCT_LABELS[summary.product]} · ${formatVND(summary.amount)}`}
        subtitle={`${summary.id} · ${summary.fullName ?? summary.customerId} · asked for on ${dateTime(summary.createdAt)}`}
        back={<Link to="/credit" data-testid="back-to-queue">Back to the queue</Link>}
        actions={
          <>
            <Link className="lf-btn lf-btn-secondary lf-btn-sm" to={`/customers/${summary.customerId}`} data-testid="open-360">
              Customer file
            </Link>
            {secured && appraisal && (
              <Link className="lf-btn lf-btn-ghost lf-btn-sm" to={`/appraisals/${appraisal.id}`} data-testid="open-appraisal">
                Appraisal
              </Link>
            )}
          </>
        }
      />

      <div className="lf-row">
        <ApplicationStatusBadge status={summary.status} />
        <AutoOutcomeBadge outcome={summary.autoOutcome} />
        <GradeBadge grade={summary.riskGrade} />
        <SlaBadge breached={summary.slaBreached} what="Past the service level" />
        {detail.requiresEscalation && <Badge tone="warning" data-testid="requires-escalation">Needs a manager</Badge>}
      </div>

      <div className="work-split">
        <div className="lf-stack">
          <Card title="What was asked for">
            <DescriptionList
              columns={2}
              items={[
                { term: 'Product', value: PRODUCT_LABELS[summary.product] },
                { term: 'Amount', value: <strong data-testid="request-amount">{formatVND(summary.amount)}</strong> },
                { term: 'Term', value: `${summary.termMonths} months`, testId: 'request-term' },
                { term: 'Purpose', value: summary.purpose ?? '—' },
                { term: 'Rate offered', value: summary.annualRate != null ? `${summary.annualRate}% a year` : '—', testId: 'request-rate' },
                { term: 'Instalment', value: emi != null ? formatVND(emi) : '—', testId: 'request-emi' },
                { term: 'Total interest', value: quote ? formatVND(quote.totalInterest) : '—' },
                { term: 'Fee taken on disbursement', value: quote ? formatVND(quote.fee) : '—' },
                { term: 'The customer receives', value: quote ? formatVND(quote.netAmount) : '—', testId: 'request-net' },
                { term: 'Total payable', value: quote ? formatVND(quote.totalPayable) : '—' },
              ]}
            />
          </Card>

          <Card title="How the system assessed it">
            <div className="lf-stack">
              <div className="compare">
                <div className="lf-stack-sm">
                  <h3>Credit score</h3>
                  <ScoreMeter score={summary.creditScore} />
                  <p className="lf-small lf-muted">
                    Grade {summary.riskGrade ?? '—'}
                    {summary.riskGrade ? ` — ${GRADE_LABELS[summary.riskGrade]}` : ''}
                  </p>
                </div>
                <div className="lf-stack-sm">
                  <h3>Debt-to-income</h3>
                  <Dti value={summary.dti} />
                  <p className="lf-small lf-muted">
                    Approved automatically only at {DTI_REVIEW}% or less; refused automatically above {DTI_MAX}%.
                  </p>
                  <h3>Why a banker sees it</h3>
                  <FlagChips codes={summary.reasonCodes} testId="reason-codes" />
                </div>
              </div>
              <ScoreBreakdown factors={detail.scoreBreakdown} score={summary.creditScore} />
            </div>
          </Card>

          {secured && (
            <Card
              title="Collateral"
              subtitle="A secured loan is never approved before the valuation, nor above what it allows."
              actions={appraisal ? <AppraisalStatusBadge status={appraisal.status} /> : undefined}
            >
              {collateral ? (
                <div className="lf-stack">
                  <DescriptionList
                    columns={2}
                    items={[
                      { term: 'Type', value: COLLATERAL_TYPE_LABELS[collateral.type as 'PROPERTY' | 'CAR'] ?? collateral.type },
                      { term: 'Described as', value: collateral.description },
                      { term: 'Declared value', value: formatVND(collateral.estimatedValue), testId: 'declared-value' },
                      { term: 'Ownership', value: OWNERSHIP_LABELS[collateral.ownership as 'SOLE' | 'JOINT_SPOUSE'] ?? collateral.ownership },
                      { term: 'Year made', value: collateral.manufactureYear ?? '—' },
                      { term: 'Appraised value', value: appraisal?.value != null ? formatVND(appraisal.value) : 'Not valued yet', testId: 'appraised-value' },
                      { term: 'Loan to value', value: appraisal?.maxLtv != null ? `${appraisal.maxLtv}%` : '—', testId: 'max-ltv' },
                      { term: 'Highest loan it allows', value: detail.maxApprovableAmount != null ? formatVND(detail.maxApprovableAmount) : '—', testId: 'max-amount' },
                      { term: 'Valuation good until', value: appraisal?.validUntil ? formatDate(appraisal.validUntil) : '—', testId: 'valid-until' },
                      { term: 'Appraiser', value: appraisal?.appraiser ?? '—' },
                    ]}
                  />
                  {appraisal?.note && <p className="lf-muted">“{appraisal.note}”</p>}
                  {detail.maxApprovableAmount != null && summary.amount > detail.maxApprovableAmount && (
                    <Alert tone="warning" title="The request is above the loan-to-value" data-testid="over-ltv">
                      {formatVND(summary.amount)} was asked for, and the valuation allows{' '}
                      <strong>{formatVND(detail.maxApprovableAmount)}</strong>. Approving it as it stands is refused
                      with <strong>LTV_EXCEEDED</strong>; offer the lower amount instead.
                    </Alert>
                  )}
                  {detail.maxApprovableAmount != null && summary.amount === detail.maxApprovableAmount && (
                    <Alert tone="success" title="Exactly at the limit" data-testid="at-ltv">
                      {formatVND(summary.amount)} is exactly what the valuation allows, which is acceptable.
                    </Alert>
                  )}
                  {appraisal?.status === 'REJECTED' && (
                    <Alert tone="error" title="The collateral did not pass" data-testid="collateral-rejected">
                      {appraisal.rejectionReason ?? 'The appraiser refused it.'} There is nothing to lend against, so
                      approving is not offered.
                    </Alert>
                  )}
                </div>
              ) : (
                <p className="lf-muted">The application is secured but no collateral has reached this service yet.</p>
              )}
            </Card>
          )}

          <Card title="The customer's figures">
            <DescriptionList
              columns={2}
              items={[
                { term: 'Monthly income', value: customerProfile ? formatVND(customerProfile.monthlyIncome) : '—', testId: 'customer-income' },
                { term: 'Existing monthly debt', value: customerProfile ? formatVND(customerProfile.existingMonthlyDebt) : '—', testId: 'customer-debt' },
                { term: 'Employment', value: customerProfile?.employmentType ?? '—' },
                { term: 'Employer', value: customerProfile?.employerName ?? '—' },
                { term: 'Outstanding with the bank', value: creditProfile ? formatVND(creditProfile.outstandingTotal) : '—', testId: 'outstanding' },
                { term: 'Monthly commitment', value: creditProfile ? formatVND(creditProfile.monthlyCommitment) : '—' },
                {
                  term: 'Anything overdue',
                  value: !creditProfile ? '—' : creditProfile.hasOverdue
                    ? <Badge tone="danger" data-testid="has-overdue">Yes — this refuses a new loan by itself</Badge>
                    : <Badge tone="success">Nothing overdue</Badge>,
                },
                { term: 'Worst days past due', value: creditProfile?.maxDpd ?? '—', testId: 'max-dpd' },
                { term: 'Loans settled on time', value: creditProfile?.settledOnTime ?? '—', testId: 'settled-on-time' },
                { term: 'Live loans', value: creditProfile?.activeContracts ?? '—' },
                { term: 'Onboarding verified by', value: creditProfile?.kycDecidedBy ?? '—', testId: 'kyc-decided-by' },
                { term: 'Officer limit', value: formatVND(OFFICER_LIMIT) },
              ]}
            />
          </Card>

          <Card title="What has happened to this application">
            {detail.auditTrail?.length ? (
              <div data-testid="audit-trail">
                <Timeline
                  items={detail.auditTrail.map((row) => ({
                    title: `${row.action}${row.toStatus ? ` → ${row.toStatus}` : ''}`,
                    meta: `${dateTime(row.at)}${row.actor ? ` · ${row.actor}` : ''}${row.role ? ` (${row.role})` : ''}`,
                    tone: row.toStatus === 'APPROVED' ? 'success' : row.toStatus === 'REJECTED' ? 'danger' : 'info',
                    body: row.reason ?? undefined,
                  }))}
                />
              </div>
            ) : (
              <p className="lf-muted">Nothing yet.</p>
            )}
          </Card>
        </div>

        <div className="sticky-panel">
          <CreditDecisionPanel detail={detail} onDecided={() => void query.refetch()} />
          {summary.reasonCodes?.length ? (
            <Card title="Reason codes, spelled out">
              <ul className="lf-stack-sm lf-small" style={{ margin: 0, paddingLeft: 20 }} data-testid="reason-help">
                {summary.reasonCodes.map((c) => <li key={c}><strong>{c}</strong> — {flagLabel(c)}</li>)}
              </ul>
            </Card>
          ) : null}
          {appraisal?.status === 'UNDER_APPRAISAL' && (
            <Alert tone="info" title="Waiting for the appraiser" data-testid="waiting-appraisal">
              This screen refreshes on its own; the valuation is due {formatDate(appraisal.dueOn)}.
            </Alert>
          )}
        </div>
      </div>
    </div>
  );
}

export default ApplicationPage;
