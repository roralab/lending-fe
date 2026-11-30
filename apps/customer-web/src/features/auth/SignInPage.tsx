import { type FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button, Card, Field, TextInput } from '@lendflow/ui';
import { HOME, useAuth } from '../../auth/AuthProvider';
import { FormError } from '../../shared/helpers';
import { msg } from '../../shared/messages';
import { validatePhone } from '../../shared/rules';
import { t } from '../../shared/text';
import { PasswordInput } from './RegisterPage';

export default function SignInPage() {
  const auth = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const returnTo = params.get('returnTo') || HOME;
  const [phone, setPhone] = useState(params.get('phone') ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [apiError, setApiError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.status === 'signedIn') nav(returnTo, { replace: true });
  }, [auth.status, nav, returnTo]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setApiError(null);
    const errs: Record<string, string> = {};
    const p = validatePhone(phone); if (p) errs.phone = p;
    if (!password) errs.password = msg('PASSWORD_REQUIRED');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await auth.signInWithPassword(phone.trim(), password);
    } catch (err) {
      setApiError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-narrow">
      <Card className="auth-card">
        <h1>{t('SIGN_IN_TITLE')}</h1>
        <p className="sub">{t('SIGN_IN_SUB')}</p>
        <form className="lf-stack" onSubmit={onSubmit} noValidate data-testid="sign-in-form">
          <FormError error={apiError} testId="sign-in-error" />
          <Field label={t('FIELD_MOBILE')} required error={errors.phone} id="signin-phone">
            <TextInput type="tel" inputMode="numeric" autoComplete="username" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} data-testid="phone" />
          </Field>
          <Field label={t('FIELD_PASSWORD')} required error={errors.password} id="signin-password">
            <PasswordInput value={password} onChange={setPassword} show={show} onToggle={() => setShow((s) => !s)} testId="password" autoComplete="current-password" />
          </Field>
          <Button type="submit" block loading={busy} data-testid="sign-in-submit">{t('SIGN_IN_TITLE')}</Button>
        </form>
      </Card>
      <p className="auth-foot">{t('SIGN_IN_NEW_HERE')} <Link to="/register">{t('NAV_REGISTER')}</Link></p>
    </div>
  );
}
