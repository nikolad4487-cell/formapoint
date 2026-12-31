import { useEffect, useState } from 'react';
import type { UserIdentity } from '@supabase/supabase-js';
import { ShieldCheck, Smartphone, Link2, Unlink } from 'lucide-react';
import { useAuth } from '../hooks/use-auth';
import { requireDb } from '../lib/supabase';
import {
  accountSecurityEnabled,
  beginOAuth,
  clearOAuthContext,
  validTotp,
} from '../lib/account-security';
import { isAdminPortal } from '../lib/portal';
import { Button } from './ui/button';

type TotpFactor = { id: string; friendly_name?: string; status: string };
type Pending = { id: string; qr: string; secret: string };
export function AccountSecurityPanel() {
  const { session, security, refreshSecurity } = useAuth();
  const [identities, setIdentities] = useState<UserIdentity[]>([]);
  const [factors, setFactors] = useState<TotpFactor[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0);
  const eligible =
    accountSecurityEnabled && !!session && !session.user.is_anonymous && !!security?.allowed;
  useEffect(() => {
    if (!eligible) return;
    let active = true;
    setLoaded(false);
    void Promise.all([requireDb().auth.getUserIdentities(), requireDb().auth.mfa.listFactors()])
      .then(([identities, factors]) => {
        if (!active) return;
        if (identities.error || factors.error || !identities.data || !factors.data)
          throw new Error('Nije moguće učitati sigurnosne postavke.');
        setIdentities(identities.data.identities);
        setFactors(factors.data.all.filter((f) => f.factor_type === 'totp'));
        setLoaded(true);
      })
      .catch(() => {
        if (active) setError('Nije moguće učitati sigurnosne postavke. Pokušajte ponovno.');
      });
    return () => {
      active = false;
    };
  }, [eligible, session?.user.id, reload]);
  if (!eligible) return null;
  const google = identities.find((i) => i.provider === 'google');
  const verified = factors.filter((f) => f.status === 'verified');
  // An email identity alone is not proof of an independently usable password.
  const canUnlink = Boolean(
    google &&
    identities.length > 1 &&
    (security?.has_password ||
      identities.some((i) => i.provider !== 'google' && i.provider !== 'email')),
  );
  async function perform(task: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
    } catch {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  async function linkGoogle() {
    await perform(async () => {
      const auth = requireDb().auth;
      // Supabase's authenticated identity linking preserves the existing user UUID.
      const { error } = await auth.linkIdentity({
        provider: 'google',
        options: {
          redirectTo: beginOAuth('/app/postavke', null, session?.user.id),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        clearOAuthContext();
        throw error;
      }
    }, 'Povezivanje nije uspjelo. Google račun možda je već povezan s drugim FormaPoint računom.');
  }
  async function unlinkGoogle() {
    if (
      !google ||
      !canUnlink ||
      !window.confirm('Odvojiti Google račun? Vaše narudžbe i profil ostaju sačuvani.')
    )
      return;
    await perform(async () => {
      const { error } = await requireDb().auth.unlinkIdentity(google);
      if (error) throw error;
      setReload((x) => x + 1);
      setNotice('Google račun je odvojen.');
      refreshSecurity();
    }, 'Google račun nije odvojen. Provjerite imate li drugi način prijave.');
  }
  async function enroll() {
    await perform(async () => {
      const { data, error } = await requireDb().auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'FormaPoint',
        friendlyName: name.trim() || `FormaPoint ${new Date().toISOString().slice(0, 19)}`,
      });
      if (error || !data) throw error;
      setPending({
        id: data.id,
        qr: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setCode('');
    }, 'Autentifikator nije moguće dodati. Uklonite nedovršene postavke i pokušajte ponovno.');
  }
  async function verify() {
    if (!pending || !validTotp(code)) return;
    await perform(async () => {
      const { error } = await requireDb().auth.mfa.challengeAndVerify({
        factorId: pending.id,
        code,
      });
      if (error) throw error;
      setPending(null);
      setCode('');
      setReload((x) => x + 1);
      setNotice('Autentifikator je aktiviran.');
      refreshSecurity();
    }, 'Kôd nije prihvaćen. Unesite novi kôd iz autentifikatora.');
  }
  async function discard(id: string) {
    await perform(async () => {
      const { error } = await requireDb().auth.mfa.unenroll({ factorId: id });
      if (error) throw error;
      if (pending?.id === id) setPending(null);
      setCode('');
      setReload((x) => x + 1);
    }, 'Nedovršeni autentifikator nije uklonjen. Pokušajte ponovno.');
  }
  async function disable() {
    if (!removing || !validTotp(code)) return;
    await perform(async () => {
      const auth = requireDb().auth;
      const check = await auth.mfa.challengeAndVerify({
        factorId: removing,
        code,
      });
      if (check.error) throw check.error;
      const result = await auth.mfa.unenroll({ factorId: removing });
      if (result.error) throw result.error;
      // Refresh JWT after unenrollment so the session reflects the current factors.
      const refreshed = await auth.refreshSession();
      if (refreshed.error) throw refreshed.error;
      setRemoving(null);
      setCode('');
      setReload((x) => x + 1);
      setNotice('Autentifikator je uklonjen.');
      refreshSecurity();
    }, 'Autentifikator nije uklonjen. Provjerite kôd i pokušajte ponovno.');
  }
  return (
    <section className="panel fp-account-security">
      <h2>
        <ShieldCheck size={22} /> Sigurnost računa
      </h2>
      {!loaded ? (
        <>
          <p>Učitavanje načina prijave…</p>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setReload((x) => x + 1)}
          >
            Osvježi
          </Button>
        </>
      ) : (
        <>
          {!isAdminPortal() && (
            <>
              <h3>Google račun</h3>
              <p>
                {google
                  ? 'Povezano' +
                    (typeof google.identity_data?.email === 'string'
                      ? ` · ${google.identity_data.email}`
                      : '')
                  : 'Nije povezan. Povežite Google za jednostavniju prijavu na isti račun.'}
              </p>
              {google ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy || !canUnlink}
                    onClick={() => void unlinkGoogle()}
                  >
                    <Unlink size={16} /> Odvoji Google račun
                  </Button>
                  {!canUnlink && (
                    <small>
                      Najprije postavite lozinku za prijavu putem e-maila ili drugi način prijave.
                    </small>
                  )}
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void linkGoogle()}
                >
                  <Link2 size={16} /> Poveži Google račun
                </Button>
              )}
              <hr />
            </>
          )}
          <h3>
            <Smartphone size={20} /> Dvofaktorska autentifikacija
          </h3>
          <p>
            <strong>{verified.length ? 'Uključena' : 'Isključena'}</strong> · Google Authenticator,
            Microsoft Authenticator ili druga TOTP aplikacija.
          </p>
          <p>
            Potvrda kodom traži se pri svakoj novoj prijavi samo ako ste je uključili. Dodajte
            rezervni autentifikator ako imate drugi uređaj.
          </p>
          {verified.map((factor, i) => (
            <div className="actions" key={factor.id}>
              <span>{factor.friendly_name || `Autentifikator ${i + 1}`}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !!pending}
                onClick={() => {
                  setRemoving(factor.id);
                  setCode('');
                  setError('');
                }}
              >
                Ukloni
              </Button>
            </div>
          ))}
          {!pending &&
            factors
              .filter((f) => f.status !== 'verified')
              .map((f) => (
                <div key={f.id} className="actions">
                  <span>Nedovršeno postavljanje</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void discard(f.id)}
                  >
                    Ukloni
                  </Button>
                </div>
              ))}
          {removing && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void disable();
              }}
            >
              <p>Za uklanjanje potvrdite kôd odabranog autentifikatora.</p>
              <label>
                Šesteroznamenkasti kôd
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
              <div className="actions">
                <Button disabled={busy || !validTotp(code)} variant="destructive">
                  Potvrdi uklanjanje
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setRemoving(null);
                    setCode('');
                  }}
                >
                  Odustani
                </Button>
              </div>
            </form>
          )}
          {!removing && !pending && (
            <>
              <label>
                Naziv uređaja (neobavezno)
                <input
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="npr. Moj telefon"
                />
              </label>
              <Button type="button" disabled={busy} onClick={() => void enroll()}>
                {verified.length ? 'Dodaj rezervni autentifikator' : 'Uključi 2FA'}
              </Button>
            </>
          )}
          {pending && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <p>Skenirajte QR kôd privatnom aplikacijom autentifikatora. Nemojte ga dijeliti.</p>
              <img
                className="fp-security-qr"
                src={pending.qr}
                alt="QR kôd za postavljanje autentifikatora"
              />
              <details>
                <summary>Ručni unos ključa</summary>
                <code className="fp-security-secret">{pending.secret}</code>
              </details>
              <label>
                Kôd iz autentifikatora
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                />
              </label>
              <div className="actions">
                <Button disabled={busy || !validTotp(code)}>Potvrdi i aktiviraj</Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void discard(pending.id)}
                >
                  Odustani
                </Button>
              </div>
            </form>
          )}
          <small>
            Ako izgubite sve autentifikatore, potrebna je provjera identiteta preko podrške. Nemojte
            uklanjati jedinu mogućnost prijave.
          </small>
        </>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
    </section>
  );
}
