import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Api } from '../api/endpoints';
import { configureApi } from '../api/client';

/**
 * Sign-in for the customer app.
 * - native: the app shows its own sign-in form and gets a JWT from the backend's /api/auth/token.
 *   This is how it talks to the real lendflow-api, which issues its own tokens.
 * - mock: the identical form, but the token comes from the in-browser mock API — no backend at all.
 * Registration is always in the app, over /api/auth/register and the OTP step.
 */
export type AuthMode = 'mock' | 'native';
/** Where a signed-in customer lands: the one screen that says where every request stands. */
export const HOME = '/app/requests';

export const AUTH_MODE: AuthMode = import.meta.env.VITE_AUTH_MODE === 'native' ? 'native' : 'mock';

interface AuthContextValue {
  mode: AuthMode;
  status: 'loading' | 'signedIn' | 'signedOut';
  signInWithPassword: (phone: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const TOKEN_KEY = 'lendflow.customer.token';

const readToken = () => {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
};
const writeToken = (t: string | null) => {
  try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const tokenRef = useRef<string | null>(readToken());
  const [status, setStatus] = useState<AuthContextValue['status']>(tokenRef.current ? 'signedIn' : 'signedOut');

  const setToken = useCallback((t: string | null) => {
    tokenRef.current = t;
    writeToken(t);
    setStatus(t ? 'signedIn' : 'signedOut');
    if (!t) qc.clear();
  }, [qc]);

  useEffect(() => {
    configureApi({ getToken: () => tokenRef.current, onUnauthorized: () => setToken(null) });
  }, [setToken]);

  const value = useMemo<AuthContextValue>(() => ({
    mode: AUTH_MODE,
    status,
    async signInWithPassword(phone, password) {
      const t = await Api.token(phone, password);
      setToken(t.accessToken);
    },
    async signOut() {
      setToken(null);
    },
  }), [status, setToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
