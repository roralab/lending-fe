import { type FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, Field, TextInput } from '@lendflow/ui';
import { Api } from '../../api/endpoints';
import type { OtpChallenge } from '../../api/types';
import { HOME } from '../../auth/AuthProvider';
import { FormError } from '../../shared/helpers';
import { msg } from '../../shared/messages';
import { t } from '../../shared/text';

/** Counts down from the server's numbers; the server stays the judge of expiry. */
export function useCountdown(seconds: number | undefined) {
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    setLeft(seconds ?? 0);
    if (!seconds) return;
    const started = Date.now();
    const t = window.setInterval(() => setLeft(Math.max(0, seconds - Math.floor((Date.now() - started) / 1000))), 250);
    return () => window.clearInterval(t);
  }, [seconds]);
  return left;
}
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function VerifyOtpPage() {
  const [params] = useSearchParams();
  const challengeId = params.get('c') ?? '';
  const nav = useNavigate();
  const loc = useLocation();
  const phoneFromState = (loc.state as { phone?: string } | null)?.phone;
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<unknown>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const expiresIn = useCountdown(challenge?.expiresInSeconds);
  const resendIn = useCountdown(challenge?.resendAvailableInSeconds);

  useEffect(() => {
    if (!challengeId) return;
    Api.otpState(challengeId).then((c) => {
      setChallenge(c);
      // A local environment can be told to use a known code, or none at all (OTP_MODE).
      if (c.code) setCode(c.code);
    }).catch(setApiError);
  }, [challengeId]);

  // OTP_MODE=off: nothing is asked for, so the step answers itself and moves on.
  useEffect(() => {
    if (!challenge?.autoVerify || done || busy) return;
    setBusy(true);
    Api.verifyOtp(challengeId, challenge.code ?? '000000')
      .then(() => setDone(true))
      .catch(setApiError)
      .finally(() => setBusy(false));
  }, [challenge, challengeId, done, busy]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setApiError(null); setInfo(null);
    if (!/^\d{6}$/.test(code)) { setError(msg('OTP_FORMAT')); return; }
    setError(null);
    setBusy(true);
    try {
      await Api.verifyOtp(challengeId, code);
      setDone(true);
    } catch (err) {
      setApiError(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setApiError(null); setInfo(null);
    try {
      setChallenge(await Api.resendOtp(challengeId));
      setInfo(msg('OTP_SENT'));
    } catch (err) {
      setApiError(err);
    }
  }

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

  if (challenge?.autoVerify) {
    return (
      <div className="page-narrow">
        <Card className="auth-card" data-testid="otp-auto">
          <h1>{t('OTP_MODE_OFF_TITLE')}</h1>
          <p className="sub">{t('OTP_MODE_OFF')}</p>
          <FormError error={apiError} testId="otp-error" />
          {!apiError && <p className="lf-muted" aria-live="polite">{t('OTP_MODE_OFF_WORKING')}</p>}
        </Card>
      </div>
    );
  }

  return (
    <div className="page-narrow">
      <Card className="auth-card">
        <h1>{t('OTP_TITLE')}</h1>
        <p className="sub">
          {t('OTP_SENT_TO')} <strong data-testid="masked-phone">{challenge?.maskedPhone ?? '…'}</strong>.
        </p>
        <form className="lf-stack" onSubmit={onSubmit} noValidate data-testid="otp-form">
          {info && <Alert tone="success">{info}</Alert>}
          {challenge?.code && (
            <Alert tone="info" title={t('OTP_MODE_FIXED_TITLE')} data-testid="otp-fixed-notice">
              {t('OTP_MODE_FIXED', { code: challenge.code })}
            </Alert>
          )}
          <FormError error={apiError} testId="otp-error" />
          <Field
            label={t('OTP_FIELD')}
            required
            error={error}
            id="otp"
            hint={expiresIn > 0 ? t('OTP_EXPIRES_IN', { time: mmss(expiresIn) }) : t('OTP_HAS_EXPIRED')}
          >
            <TextInput className="lf-input-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} data-testid="otp-code" />
          </Field>
          <Button type="submit" block loading={busy} data-testid="otp-submit">{t('OTP_VERIFY')}</Button>
          <div className="lf-row-between">
            <span className="lf-muted lf-small" aria-live="polite" data-testid="resend-timer">
              {resendIn > 0 ? t('OTP_RESEND_IN', { seconds: resendIn }) : t('OTP_NOT_ARRIVED')}
            </span>
            <Button variant="ghost" size="sm" disabled={resendIn > 0} onClick={resend} data-testid="otp-resend">{t('OTP_RESEND')}</Button>
          </div>
        </form>
      </Card>
      <p className="auth-foot">{t('OTP_WRONG_NUMBER')} <Link to="/register">{t('OTP_START_AGAIN')}</Link></p>
    </div>
  );
}
