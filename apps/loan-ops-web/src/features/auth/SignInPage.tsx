import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';
import { Alert, Button, Card, Field, TextInput } from '@lendflow/ui';
import { useAuth } from '../../auth/AuthProvider';
import { TEXT } from '../../shared/labels';

/** The operations accounts of the test realm. */
const ACCOUNTS: Array<{ username: string; what: string }> = [
  { username: 'ops.maker1', what: 'raises disbursement orders, records payments, registers security' },
  { username: 'ops.maker2', what: 'a second maker, for testing maker-checker with two people' },
  { username: 'ops.checker1', what: 'approves or refuses an order, confirms a registration' },
  { username: 'admin', what: 'both halves at once, and the end-of-day run' },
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
              <TextInput data-testid="username" value={username} autoComplete="username" onChange={(e) => setUsername(e.target.value)} required />
            </Field>
            <Field label="Password" required>
              <TextInput data-testid="password" type="password" value={password} autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} required />
            </Field>
            <Button type="submit" variant="secondary" loading={busy} data-testid="sign-in-submit" block>
              {TEXT.signInPassword}
            </Button>
          </form>
        </div>
      </Card>
      <Card title="Operations accounts in this test realm" subtitle="Every one of them uses the password Lendflow1.">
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
