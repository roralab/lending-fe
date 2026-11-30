import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, Field, TextInput } from '@lendflow/ui';
import { useAuth } from '../../auth/AuthProvider';
import { TEXT } from '../../shared/labels';

/** The eight staff accounts of the test realm, so a tester does not have to look them up. */
const ACCOUNTS: Array<{ username: string; what: string }> = [
  { username: 'kyc.officer1', what: 'verifies onboarding' },
  { username: 'credit.officer1', what: 'decides loans up to 300,000,000' },
  { username: 'credit.manager1', what: 'decides up to 5,000,000,000 and can overturn a refusal' },
  { username: 'appraiser1', what: 'values collateral' },
  { username: 'admin', what: 'every role at once' },
];

export function SignInPage() {
  const { status, signInWithPassword } = useAuth();
  const [params] = useSearchParams();
  const returnTo = params.get('returnTo') ?? '/';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (status === 'signedIn') return <Navigate to={returnTo} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signInWithPassword(username.trim(), password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-narrow lf-stack" style={{ paddingTop: 48 }}>
      <Card title={TEXT.signInTitle} subtitle="Sign in with your staff username and password.">
        <div className="lf-stack">
          <form className="lf-stack" onSubmit={submit} noValidate>
            {error && <Alert tone="error" title="Not signed in" data-testid="sign-in-error">{error}</Alert>}
            <Field label="Username" required>
              <TextInput
                data-testid="username"
                value={username}
                autoComplete="username"
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </Field>
            <Field label="Password" required>
              <TextInput
                data-testid="password"
                type="password"
                value={password}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </Field>
            <Button type="submit" variant="secondary" loading={busy} data-testid="sign-in-submit" block>
              {TEXT.signInPassword}
            </Button>
          </form>
        </div>
      </Card>
      <Card title="Staff accounts in this test realm" subtitle="Every one of them uses the password Lendflow1.">
        <table className="lf-table">
          <thead><tr><th>Username</th><th>What it can do</th></tr></thead>
          <tbody>
            {ACCOUNTS.map((a) => (
              <tr key={a.username}>
                <td>
                  <button
                    type="button"
                    className="lf-btn lf-btn-ghost lf-btn-sm lf-mono"
                    data-testid={`fill-${a.username}`}
                    onClick={() => { setUsername(a.username); setPassword('Lendflow1'); }}
                  >
                    {a.username}
                  </button>
                </td>
                <td>{a.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

export default SignInPage;
