/** Reading what the backend's JWT says about the signed-in banker. */

export type Role = 'kyc_officer' | 'credit_officer' | 'credit_manager' | 'appraiser' | 'admin';

export const ROLE_LABELS: Record<Role, string> = {
  kyc_officer: 'KYC officer',
  credit_officer: 'Credit officer',
  credit_manager: 'Credit manager',
  appraiser: 'Appraiser',
  admin: 'Administrator',
};

export interface Banker {
  username: string;
  name: string | null;
  roles: Role[];
}

const KNOWN: Role[] = ['kyc_officer', 'credit_officer', 'credit_manager', 'appraiser', 'admin'];

interface TokenClaims {
  preferred_username?: string;
  name?: string;
  exp?: number;
  roles?: string[];
}

/** Decodes the payload of a JWT without verifying it: the API verifies, the UI only reads. */
export function readClaims(token: string): TokenClaims | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decodeURIComponent(escape(json))) as TokenClaims;
  } catch {
    try {
      return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as TokenClaims;
    } catch {
      return null;
    }
  }
}

export function bankerFromToken(token: string): Banker | null {
  const claims = readClaims(token);
  if (!claims) return null;
  const roles = (claims.roles ?? []).filter((r): r is Role => (KNOWN as string[]).includes(r));
  return {
    username: claims.preferred_username ?? 'unknown',
    name: claims.name?.trim() ? claims.name : null,
    roles,
  };
}

/** Seconds left on the token, or 0 when it cannot be read. */
export function secondsLeft(token: string): number {
  const exp = readClaims(token)?.exp;
  return exp ? Math.max(0, exp - Math.floor(Date.now() / 1000)) : 0;
}
