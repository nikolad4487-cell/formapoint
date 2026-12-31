import { cartSelectionSearch, type CartSelection } from './cart-selection';
import { loginDestination } from './portal';
import { requireDb } from './supabase';

// Deploy only after the migration, Edge Functions, and callback URL are ready.
export const accountSecurityEnabled = import.meta.env.VITE_ACCOUNT_SECURITY_ENABLED === 'true';
export const authContinuePath = '/auth-nastavak';
export type AccountSecurity = {
  requires_mfa: boolean;
  needs_profile: boolean;
  has_mfa: boolean;
  has_password: boolean;
  allowed: boolean;
};
export function parseAccountSecurity(value: unknown): AccountSecurity {
  if (!value || typeof value !== 'object') throw new Error('Provjera sigurnosti nije dostupna.');
  const data = value as Record<string, unknown>;
  for (const key of ['requires_mfa', 'needs_profile', 'has_mfa', 'has_password', 'allowed']) {
    if (typeof data[key] !== 'boolean') throw new Error('Provjera sigurnosti nije dostupna.');
  }
  if (data.allowed && (data.requires_mfa || data.needs_profile))
    throw new Error('Provjera sigurnosti nije dostupna.');
  return value as AccountSecurity;
}
export async function readAccountSecurity() {
  const { data, error } = await requireDb().rpc('fp_auth_security_status');
  if (error) throw error;
  return parseAccountSecurity(data);
}
export function authContinuation(from: unknown, admin: boolean, selection?: CartSelection | null) {
  const params = new URLSearchParams(cartSelectionSearch(selection || null));
  params.set('from', loginDestination(from, admin));
  return `${authContinuePath}?${params}`;
}
export const validTotp = (value: string) => /^\d{6}$/.test(value);
const oauthContextKey = 'fp-oauth-continuation';
export function beginOAuth(
  from: unknown,
  selection?: CartSelection | null,
  expectedUserId?: string,
) {
  const path = authContinuation(from, false, selection);
  sessionStorage.setItem(
    oauthContextKey,
    JSON.stringify({ path, expectedUserId, created: Date.now() }),
  );
  return window.location.origin + authContinuePath;
}
export function readOAuthContext(): {
  path: string;
  expectedUserId?: string;
} | null {
  try {
    const raw = sessionStorage.getItem(oauthContextKey);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (
      typeof data.path !== 'string' ||
      !data.path.startsWith(authContinuePath + '?') ||
      !Number.isFinite(data.created) ||
      Date.now() - data.created > 15 * 60 * 1000
    )
      return null;
    return {
      path: data.path,
      expectedUserId: typeof data.expectedUserId === 'string' ? data.expectedUserId : undefined,
    };
  } catch {
    return null;
  }
}
export function clearOAuthContext() {
  sessionStorage.removeItem(oauthContextKey);
}
