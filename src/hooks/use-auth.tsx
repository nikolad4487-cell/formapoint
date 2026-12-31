import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { db } from '../lib/supabase';
import type { Role } from '../lib/domain';
import {
  accountSecurityEnabled,
  readAccountSecurity,
  type AccountSecurity,
} from '../lib/account-security';
import { provisionWebmail, type WebmailMailbox } from '../lib/webmail';
const AuthContext = createContext<{
  session: Session | null;
  role: Role;
  loading: boolean;
  error: string | null;
  webmail: WebmailMailbox | null;
  webmailLoading: boolean;
  webmailError: string | null;
  retryWebmail: () => void;
  security: AccountSecurity | null;
  refreshSecurity: () => void;
}>({
  session: null,
  role: 'CUSTOMER',
  loading: true,
  error: null,
  webmail: null,
  webmailLoading: false,
  webmailError: null,
  retryWebmail: () => {},
  security: null,
  refreshSecurity: () => {},
});
export function AuthProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<Role>('CUSTOMER');
  const [loading, setLoading] = useState(Boolean(db));
  const [security, setSecurity] = useState<AccountSecurity | null>(null);
  const [securityRevision, setSecurityRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [webmail, setWebmail] = useState<WebmailMailbox | null>(null),
    [webmailLoading, setWebmailLoading] = useState(false),
    [webmailError, setWebmailError] = useState<string | null>(null),
    [webmailRetry, setWebmailRetry] = useState(0);
  useEffect(() => {
    setWebmail(null);
    setWebmailError(null);
    if (
      !session?.access_token ||
      session.user.is_anonymous ||
      !session.user.email_confirmed_at ||
      (accountSecurityEnabled && !security?.allowed)
    ) {
      setWebmailLoading(false);
      return;
    }
    const controller = new AbortController();
    setWebmailLoading(true);
    void provisionWebmail(session.access_token, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setWebmail(result);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setWebmailError('Sandučić trenutačno nije dostupan. Pokušajte ponovno.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setWebmailLoading(false);
      });
    return () => controller.abort();
  }, [
    session?.user.id,
    session?.user.is_anonymous,
    session?.user.email_confirmed_at,
    session?.access_token,
    webmailRetry,
    security?.allowed,
  ]);
  useEffect(() => {
    if (!db) return;
    let alive = true;
    let revision = 0;
    // Keep this local to the subscription lifetime so StrictMode's new effect
    // still completes its own initial permission check.
    let currentUser: string | null | undefined;
    let currentToken: string | null | undefined;
    let priorAllowed: boolean | undefined;

    async function apply(next: Session | null, force = false) {
      const nextUser = next?.user.id ?? null;
      const nextToken = next?.access_token ?? null;
      setSession(next);
      if (!force && currentUser === nextUser && currentToken === nextToken) return;
      const current = ++revision;
      const changed = currentUser !== nextUser;
      if (changed) {
        if (currentUser !== undefined) cache.clear();
        if (currentUser) sessionStorage.removeItem(`fp-draft:${currentUser}`);
        setRole('CUSTOMER');
        setSecurity(null);
        priorAllowed = undefined;
      }
      currentUser = nextUser;
      currentToken = nextToken;
      if (changed || priorAllowed === undefined) setLoading(Boolean(next));
      setError(null);
      try {
        const state = next && accountSecurityEnabled ? await readAccountSecurity() : null;
        if (!alive || revision !== current) return;
        if (next && accountSecurityEnabled && !state?.allowed) {
          if (priorAllowed !== false) cache.clear();
          priorAllowed = false;
          setRole('CUSTOMER');
          setSecurity(state);
          setWebmail(null);
          return;
        }
        if (next && (changed || priorAllowed !== true)) {
          const result = await db!.from('user_roles').select('role').eq('user_id', next.user.id);
          if (!alive || revision !== current) return;
          if (result.error) throw result.error;
          setRole(result.data?.some((x) => x.role === 'ADMIN') ? 'ADMIN' : 'CUSTOMER');
        }
        priorAllowed = Boolean(next);
        setSecurity(state);
      } catch {
        if (!alive || revision !== current) return;
        cache.clear();
        setSecurity(null);
        setRole('CUSTOMER');
        setError('Nije moguće provjeriti ovlasti i sigurnost računa. Pokušajte ponovno.');
      } finally {
        if (alive && revision === current) setLoading(false);
      }
    }
    void db.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) {
        setError('Nije moguće obnoviti sesiju.');
        setLoading(false);
      } else void apply(data.session);
    });
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event, next) => {
      if (alive)
        queueMicrotask(() => {
          if (alive) void apply(next, accountSecurityEnabled && event === 'SIGNED_IN');
        });
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [cache, securityRevision]);
  return (
    <AuthContext.Provider
      value={{
        session,
        role,
        loading,
        error,
        webmail,
        webmailLoading,
        webmailError,
        retryWebmail: () => setWebmailRetry((x) => x + 1),
        security,
        refreshSecurity: () => setSecurityRevision((x) => x + 1),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
