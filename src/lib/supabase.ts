import { createClient } from '@supabase/supabase-js';
import publicConfig from '../config/supabase.public.json';
import { resolveSupabaseConfig } from './supabase-config';
const {
  url,
  key,
  configured: ready,
} = resolveSupabaseConfig(
  {
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
    VITE_SUPABASE_DISABLED: import.meta.env.VITE_SUPABASE_DISABLED,
  },
  publicConfig,
);
export const configured = ready;
export const db = configured
  ? createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
// Public legal documents remain readable even while the signed-in account is
// waiting for onboarding or MFA. This separate client never carries its JWT.
const publicDb = configured
  ? createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: 'fp-public-catalog',
      },
    })
  : null;
export function requirePublicDb() {
  if (!publicDb) throw new Error('Javni sadržaj nije dostupan.');
  return publicDb;
}
export function requireDb() {
  if (!db) throw new Error('Supabase nije konfiguriran. Ova mogućnost trenutačno nije dostupna.');
  return db;
}
export async function rpc<T = unknown>(
  name: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await requireDb().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export async function invoke<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireDb().functions.invoke(name, { body });
  if (error) {
    // Prikaži samo unaprijed definirane poslovne poruke, nikada sirove Stripe pogreške.
    if (name === 'checkout' && error.context instanceof Response) {
      try {
        const body = await error.context.clone().json();
        if (
          [
            'checkout_retry',
            'checkout_processing',
            'checkout_not_owner',
            'checkout_admin_required',
            'checkout_reprice_blocked',
            'checkout_price_changed',
            'checkout_change_blocked',
          ].includes(body.code) &&
          typeof body.error === 'string'
        )
          throw new CheckoutMessage(body.error);
      } catch (cause) {
        if (cause instanceof CheckoutMessage) throw cause;
      }
    }
    throw new Error(
      'Zahtjev nije uspio. Provjerite konfiguraciju integracije i pokušajte ponovno.',
    );
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

class CheckoutMessage extends Error {}
