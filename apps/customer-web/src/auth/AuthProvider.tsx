import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Api } from '../api/endpoints';
import { configureApi } from '../api/client';

/**
 * Sign-in for the customer app.
 * - native: the app shows its own sign-in form and gets a JWT from the backend's /api/auth/token.
 *   This is how it talks to the real lendflow-api, which issues its own tokens (no Keycloak).
 * - mock: identical form, but the token comes from the in-browser mock API — no backend at all.
 * - keycloak: OIDC Authorization Code + PKCE. Keycloak hosts the login page; the app only keeps
 *   the access token. Kept for stacks that still front the API with Keycloak.
 * Registration is always in the app, over /api/auth/register and the OTP step.
 */
export type AuthMode = 'mock' | 'keycloak' | 'native';
/** Where a signed-in customer lands: the one screen that says where every request stands. */
export const HOME = '/app/requests';

export const AUTH_MODE: AuthMode =
  import.meta.env.VITE_AUTH_MODE === 'keycloak'
    ? 'keycloak'
    : import.meta.env.VITE_AUTH_MODE === 'native'
      ? 'native'
      : 'mock';

interface AuthContextValue {
  mode: AuthMode;
  status: 'loading' | 'signedIn' | 'signedOut';
  signInWithPassword: (phone: string, password: string) => Promise<void>;
  signInRedirect: (opts?: { loginHint?: string; returnTo?: string }) => Promise<void>;
  completeRedirect: () => Promise<string>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const TOKEN_KEY = 'lendflow.customer.token';

let userManager: UserManager | null = null;
function getUserManager(): UserManager {
  if (!userManager) {
    const base = import.meta.env.VITE_KEYCLOAK_URL ?? 'http://localhost:8080';
    const realm = import.meta.env.VITE_KEYCLOAK_REALM ?? 'lendflow';
    userManager = new UserManager({
      authority: `${base}/realms/${realm}`,
      client_id: import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? 'lendflow-customer-web',
      redirect_uri: `${window.location.origin}/auth/callback`,
      post_logout_redirect_uri: window.location.origin,
      response_type: 'code',
      scope: 'openid profile email',
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
      // The half-finished sign-in belongs in the same place, and with the same life, as the
      // session it is about. Left to itself the library keeps this in localStorage while the user
      // sits in sessionStorage, which means a sign-in can be broken by anything that clears the
      // other half — and every abandoned attempt leaves an `oidc.<state>` entry behind for good.
      stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
      automaticSilentRenew: true,
    });
    // Attempts that were started and never finished, from this tab or an older one.
    void userManager.clearStaleState();
  }
  return userManager;
}

/**
 * Set the moment a redirect sign-in completes, and read when the API then refuses the token.
 *
 * <p>Without this the app loops: the API answers 401, the guard sends the customer to sign in,
 * Keycloak still has a session so it returns at once with a fresh token, the API refuses that
 * too, and round it goes — writing a new `oidc.<state>` entry every time. The usual cause is an
 * account Keycloak still knows and this service does not, which is what a Lab reset leaves
 * behind for every customer registered before it.
 */
export const SIGNED_IN_AT = 'lendflow.signedInAt';
export const AUTH_REJECTED = 'lendflow.authRejected';
/** How soon after signing in a refusal means the account itself is the problem. */
const REJECTED_WITHIN_MS = 30_000;

export function noteSignedIn(): void {
  try {
    sessionStorage.setItem(SIGNED_IN_AT, String(Date.now()));
    sessionStorage.removeItem(AUTH_REJECTED);
  } catch { /* storage blocked */ }
}

export function authWasRejected(): boolean {
  try { return sessionStorage.getItem(AUTH_REJECTED) === '1'; } catch { return false; }
}

export function clearAuthRejected(): void {
  try { sessionStorage.removeItem(AUTH_REJECTED); } catch { /* storage blocked */ }
}

function noteRefused(): void {
  try {
    const at = Number(sessionStorage.getItem(SIGNED_IN_AT) ?? 0);
    if (at && Date.now() - at < REJECTED_WITHIN_MS) sessionStorage.setItem(AUTH_REJECTED, '1');
  } catch { /* storage blocked */ }
}

const readToken = () => {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch { return null; }
};
const writeToken = (t: string | null) => {
  try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const tokenRef = useRef<string | null>(AUTH_MODE !== 'keycloak' ? readToken() : null);
  const [status, setStatus] = useState<AuthContextValue['status']>(AUTH_MODE !== 'keycloak' ? (tokenRef.current ? 'signedIn' : 'signedOut') : 'loading');

  const setToken = useCallback((t: string | null) => {
    tokenRef.current = t;
    if (AUTH_MODE !== 'keycloak') writeToken(t);
    setStatus(t ? 'signedIn' : 'signedOut');
    if (!t) qc.clear();
  }, [qc]);

  useEffect(() => {
    configureApi({ getToken: () => tokenRef.current, onUnauthorized: () => { noteRefused(); setToken(null); } });
  }, [setToken]);

  useEffect(() => {
    if (AUTH_MODE !== 'keycloak') return;
    const um = getUserManager();
    um.getUser().then((u) => setToken(u && !u.expired ? u.access_token : null)).catch(() => setToken(null));
    const onLoaded = (u: { access_token: string }) => { tokenRef.current = u.access_token; };
    um.events.addUserLoaded(onLoaded);
    return () => um.events.removeUserLoaded(onLoaded);
  }, [setToken]);

  const value = useMemo<AuthContextValue>(() => ({
    mode: AUTH_MODE,
    status,
    async signInWithPassword(phone, password) {
      const t = await Api.token(phone, password);
      setToken(t.accessToken);
    },
    async signInRedirect(opts) {
      await getUserManager().signinRedirect({ login_hint: opts?.loginHint, state: { returnTo: opts?.returnTo ?? HOME } });
    },
    async completeRedirect() {
      const manager = getUserManager();
      try {
        const u = await manager.signinRedirectCallback();
        setToken(u.access_token);
        noteSignedIn();
        return (u.state as { returnTo?: string } | undefined)?.returnTo ?? HOME;
      } catch (e) {
        // A callback whose state is gone — a reloaded or reopened callback URL, or storage
        // cleared while the customer was away at Keycloak. If they are signed in anyway, which
        // is the usual case, finish quietly instead of showing them a dead end.
        const existing = await manager.getUser().catch(() => null);
        if (existing && !existing.expired) {
          setToken(existing.access_token);
          noteSignedIn();
          return HOME;
        }
        throw e;
      }
    },
    async signOut() {
      setToken(null);
      if (AUTH_MODE === 'keycloak') await getUserManager().signoutRedirect();
    },
  }), [status, setToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}
