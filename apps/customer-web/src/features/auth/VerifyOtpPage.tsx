import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card } from '@lendflow/ui';
import { HOME } from '../../auth/AuthProvider';
import { t } from '../../shared/text';
import { OtpForm } from './OtpForm';

export default function VerifyOtpPage() {
  const [params] = useSearchParams();
  const challengeId = params.get('c') ?? '';
  const nav = useNavigate();
  const loc = useLocation();
  const phoneFromState = (loc.state as { phone?: string } | null)?.phone;
  const [done, setDone] = useState(false);
  const onVerified = useCallback(() => setDone(true), []);

  if (!challengeId) {
    return (
      <div className="page-narrow">
        <Alert tone="error">
          {t('OTP_LINK_INVALID')} <Link to="/register">{t('OTP_START_AGAIN')}</Link>.
        </Alert>
      </div>
    );
  }

  if (done) {
    const phone = phoneFromState ?? '';
    return (
      <div className="page-narrow">
        <Card className="auth-card" data-testid="otp-success">
          <h1>{t('OTP_VERIFIED_TITLE')}</h1>
          <p className="sub">{t('OTP_VERIFIED_SUB')}</p>
          {/* The dashboard, not the identity wizard: verification is asked for when it is needed,
              which is when they apply for a loan (rule R-PRD-5). */}
          <Button block data-testid="continue-sign-in" onClick={() =>
            nav(`/sign-in?phone=${encodeURIComponent(phone)}&returnTo=${encodeURIComponent(HOME)}`)}>
            {t('OTP_CONTINUE')}
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="page-narrow">
      <Card className="auth-card">
        <OtpForm challengeId={challengeId} heading="h1" onVerified={onVerified} />
      </Card>
      <p className="auth-foot">{t('OTP_WRONG_NUMBER')} <Link to="/register">{t('OTP_START_AGAIN')}</Link></p>
    </div>
  );
}
