import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, configureApi } from '../api/client';
import { type Banker, type Role, bankerFromToken, secondsLeft } from './tokens';

/**
 * Sign-in for the banker workbench. Native JWT: the form posts the username and password to the
 * backend's /api/staff/token, which returns a signed access token the app keeps in sessionStorage
 * and sends on every request. There is no Keycloak and no refresh token — when the access token
 * expires the session ends and the member of staff signs in again.
 */

const TOKEN_KEY = 'lendflow.banker.token';

export interface AuthContextValue {
  status: 'loading' | 'signedIn' | 'signedOut';
  banker: Banker | null;
  signInWithPassword: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  has: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const read = (key: string) => {
  try { return sessionStorage.getItem(key); } catch { return null; }
};
const write = (key: string, value: string | null) => {
  try { if (value) sessionStorage.setItem(key, value); else sessionStorage.removeItem(key); } catch { /* storage blocked */ }
};

interface StaffToken { accessToken: string }

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const tokenRef = useRef<string | null>(read(TOKEN_KEY));
  const timer = useRef<number | null>(null);
  const [banker, setBanker] = useState<Banker | null>(() => {
    const t = tokenRef.current;
    return t && secondsLeft(t) > 0 ? bankerFromToken(t) : null;
  });
  const [status, setStatus] = useState<AuthContextValue['status']>(() =>
    tokenRef.current && secondsLeft(tokenRef.current) > 0 ? 'signedIn' : 'signedOut');

  const apply = useCallback((token: string | null) => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    tokenRef.current = token;
    write(TOKEN_KEY, token);
    setBanker(token ? bankerFromToken(token) : null);
    setStatus(token ? 'signedIn' : 'signedOut');
    if (!token) { qc.clear(); return; }
    // No refresh token to renew with: end the session when the access token runs out.
    timer.current = window.setTimeout(() => apply(null), Math.max(5, secondsLeft(token)) * 1000);
  }, [qc]);

  useEffect(() => {
    configureApi({ getToken: () => tokenRef.current, onUnauthorized: () => apply(null) });
  }, [apply]);

  // A token already in sessionStorage keeps its expiry timer after a reload.
  useEffect(() => {
    const token = tokenRef.current;
    if (token && secondsLeft(token) > 0) apply(token);
    else if (token) apply(null);
    return () => { if (timer.current) window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value = useMemo<AuthContextValue>(() => ({
    status,
    banker,
    has: (...roles: Role[]) => !!banker && roles.some((r) => banker.roles.includes(r)),
    async signInWithPassword(username, password) {
      const token = await api<StaffToken>('POST', '/api/staff/token', { phone: username, password });
      apply(token.accessToken);
    },
    async signOut() {
      apply(null);
    },
  }), [status, banker, apply]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
