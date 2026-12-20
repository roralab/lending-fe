import { useCallback, useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, PageHeader, Timeline, formatDateTime } from '@lendflow/ui';
import { t } from '../../shared/text';
import { WaitingForBank } from '../../shared/waiting';
import { Api, qk } from '../../api/endpoints';
import type { OnboardingView } from '../../api/types';
import { FormError, StatusBadge } from '../../shared/helpers';
import { DOC_LABEL } from '../../shared/rules';
import { ONBOARDING_LABEL } from '../../shared/status';
import { OtpForm } from '../auth/OtpForm';
import { DocUploader } from './DocUploader';

export default function StatusPage({ view }: { view: OnboardingView }) {
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: qk.onboarding }); };
  return (
    <div className="wizard page-medium">
      <PageHeader
        title={t('VERIFY_TITLE')}
        subtitle={t('VERIFY_SUBTITLE')}
        actions={<StatusBadge status={view.status} map={ONBOARDING_LABEL} testId="onboarding-status" />}
      />
      {view.status === 'REGISTERED' && <PhoneUnverified />}
      {view.status === 'UNDER_REVIEW' && <UnderReview view={view} onRefresh={refresh} />}
      {view.status === 'INFO_REQUESTED' && <InfoRequested view={view} />}
      {view.status === 'VERIFIED' && (
        <Card data-testid="onboarding-verified">
          <div className="lf-stack">
            <Alert tone="success" title={t('VERIFY_DONE_TITLE')}>{t('VERIFY_DONE_BODY')}</Alert>
            <div>
              <Link className="lf-btn lf-btn-primary" to="/app/loans/apply" data-testid="apply-now">{t('DASH_APPLY')}</Link>
            </div>
          </div>
        </Card>
      )}
      {view.status === 'REJECTED' && (
        <Card data-testid="onboarding-rejected">
          <Alert tone="error" title={t('VERIFY_REJECTED_TITLE')}>
            <span data-testid="rejection-message">{view.rejection?.message}</span>
          </Alert>
        </Card>
      )}
    </div>
  );
}

/** Signing in does not need a verified number; everything after this point does. */
function PhoneUnverified() {
  const qc = useQueryClient();
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The new status moves the customer on to the identity step.
  const onVerified = useCallback(() => { void qc.invalidateQueries(); }, [qc]);

  async function send() {
    setBusy(true); setError(null);
    try {
      setChallengeId((await Api.requestPhoneCode()).challengeId);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="onboarding-phone-unverified">
      {challengeId ? (
        <OtpForm challengeId={challengeId} heading="h2" onVerified={onVerified} />
      ) : (
        <div className="lf-stack">
          <Alert tone="warning" title={t('VERIFY_PHONE_TITLE')}>{t('VERIFY_PHONE_BODY')}</Alert>
          <FormError error={error} testId="phone-code-error" />
          <div>
            <Button onClick={send} loading={busy} data-testid="send-phone-code">{t('VERIFY_PHONE_SEND')}</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function UnderReview({ view, onRefresh }: { view: OnboardingView; onRefresh: () => void }) {
  return (
    <Card data-testid="onboarding-under-review">
      <div className="lf-stack">
        <div className="lf-row-between">
          <h2>{t('VERIFY_REVIEW_TITLE')}</h2>
          <WaitingForBank syncing={view.syncing} onRefresh={onRefresh} testId="onboarding-waiting" />
        </div>
        <p className="lf-muted">{t('VERIFY_REVIEW_BODY')}</p>
        <Timeline items={[
          { title: t('VERIFY_TL_PHONE'), tone: 'success' },
          { title: t('VERIFY_TL_IDENTITY'), tone: 'success' },
          { title: t('VERIFY_TL_SUBMITTED'), meta: formatDateTime(view.submittedAt), tone: 'success' },
          { title: t('VERIFY_TL_REVIEW'), meta: t('VERIFY_TL_IN_PROGRESS'), tone: 'warning' },
        ]} />
      </div>
    </Card>
  );
}

function InfoRequested({ view }: { view: OnboardingView }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const req = view.infoRequest!;
  const fresh = (docType: string) => view.documents.filter((d) => d.type === docType && d.afterInfoRequest);
  const complete = req.docTypes.every((docType) => fresh(docType).length > 0);
  // The files an officer refused, which is the answer to "but what was wrong with the one I sent?".
  const refused = view.documents.filter((d) => d.review?.verdict === 'REJECTED');

  async function resubmit() {
    setBusy(true); setError(null);
    try {
      await Api.resubmitOnboarding();
      await qc.invalidateQueries();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="onboarding-info-requested">
      <div className="lf-stack">
        <Alert tone="warning" title={t('INFO_REQUEST_TITLE')}>
          <p data-testid="officer-note" style={{ marginTop: 4 }}>“{req.note}”</p>
          <p className="lf-small" style={{ marginTop: 6 }}>
            {t('INFO_REQUEST_META', { at: formatDateTime(req.requestedAt), round: req.round })}
          </p>
        </Alert>
        <h2>{t('INFO_REQUEST_UPLOAD')}</h2>
        <ul className="check-list" aria-label={t('INFO_REQUEST_LIST_LABEL')}>
          {req.docTypes.map((docType) => (
            <li key={docType}>
              <span className={`tick ${fresh(docType).length ? 'ok' : 'no'}`} aria-hidden="true">
                {fresh(docType).length ? '✓' : ''}
              </span>
              {DOC_LABEL[docType]}
              <span className="lf-sr-only">
                {fresh(docType).length ? t('INFO_REQUEST_UPLOADED') : t('INFO_REQUEST_TO_DO')}
              </span>
            </li>
          ))}
        </ul>
        {refused.length > 0 && (
          <div className="lf-stack-sm" data-testid="refused-files">
            <h2>{t('DOC_REFUSED_TITLE')}</h2>
            {refused.map((doc) => (
              <Alert tone="warning" key={doc.id} data-testid={`refused-${doc.id}`}>
                <strong>{DOC_LABEL[doc.type]}</strong> · {doc.fileName}
                <p style={{ marginTop: 4 }}>{doc.review?.reason}</p>
                {doc.review?.note && (
                  <p className="lf-small" style={{ marginTop: 4 }}>
                    {t('DOC_REFUSED_NOTE', { note: doc.review.note })}
                  </p>
                )}
                {doc.review?.reviewedAt && (
                  <p className="lf-small lf-muted" style={{ marginTop: 4 }}>
                    {t('DOC_REFUSED_AT', { at: formatDateTime(doc.review.reviewedAt) })}
                  </p>
                )}
              </Alert>
            ))}
          </div>
        )}
        {req.docTypes.map((docType) => (
          <DocUploader key={docType} type={docType} required docs={fresh(docType)} invalidate={[[...qk.onboarding]]} />
        ))}
        <FormError error={error} testId="resubmit-error" />
        <div className="wizard-actions">
          <span />
          <Button onClick={resubmit} loading={busy} disabled={!complete} data-testid="resubmit">{t('INFO_REQUEST_SEND')}</Button>
        </div>
      </div>
    </Card>
  );
}
