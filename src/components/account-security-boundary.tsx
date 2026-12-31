import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/use-auth';
import { requireDb, rpc } from '../lib/supabase';
import { accountSecurityEnabled, validTotp } from '../lib/account-security';
import { validBirthday } from '../lib/birthday';
import { BirthdayFields } from './birthday-fields';
import { Logo } from './common';
import { Button } from './ui/button';

function SecurityFrame({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.title = 'Sigurnost računa | FormaPoint';
    let robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.append(robots);
    }
    robots.content = 'noindex,nofollow';
  }, []);
  return (
    <main className="container section">
      <section className="panel fp-security-frame">
        <Logo />
        {children}
      </section>
    </main>
  );
}
function SignOutButton() {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={async () => {
        const result = await requireDb().auth.signOut({ scope: 'local' });
        if (result.error) window.location.reload();
      }}
    >
      Odjavi se
    </Button>
  );
}
function MfaChallenge() {
  const { refreshSecurity } = useAuth();
  const [factors, setFactors] = useState<{ id: string; friendly_name?: string }[]>([]);
  const [selected, setSelected] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError('');
    void requireDb()
      .auth.mfa.listFactors()
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data?.totp.length) {
          setError(
            'Nije moguće učitati autentifikator. Pokušajte ponovno ili kontaktirajte podršku.',
          );
          return;
        }
        setFactors(data.totp);
        setSelected(data.totp[0].id);
      })
      .catch(() => {
        if (active) setError('Nije moguće učitati autentifikator.');
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <SecurityFrame>
      <ShieldCheck size={30} />
      <h1>Dodatna potvrda prijave</h1>
      <p>Unesite šesteroznamenkasti kôd iz svoje aplikacije za autentifikaciju.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || !selected || !validTotp(code)) return;
          setBusy(true);
          setError('');
          try {
            const { error } = await requireDb().auth.mfa.challengeAndVerify({
              factorId: selected,
              code,
            });
            if (error) throw error;
            refreshSecurity();
          } catch {
            setError('Kôd nije prihvaćen. Unesite novi kôd iz autentifikatora.');
            setCode('');
          } finally {
            setBusy(false);
          }
        }}
      >
        {factors.length > 1 && (
          <label>
            Autentifikator
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {factors.map((factor, i) => (
                <option key={factor.id} value={factor.id}>
                  {factor.friendly_name || `Autentifikator ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Sigurnosni kôd
          <input
            autoFocus
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            pattern="[0-9]{6}"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
        </label>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={busy || !selected || !validTotp(code)}>
          {busy ? 'Provjera…' : 'Potvrdi prijavu'}
        </Button>
        {!selected && (
          <Button type="button" variant="outline" onClick={() => setAttempt((x) => x + 1)}>
            Pokušaj ponovno
          </Button>
        )}
        <SignOutButton />
      </form>
    </SecurityFrame>
  );
}
function CompleteGoogleProfile() {
  const { session, refreshSecurity } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const meta = session?.user.user_metadata || {};
  const name = typeof meta.full_name === 'string' ? meta.full_name.trim().split(/\s+/) : [];
  return (
    <SecurityFrame>
      <h1>Dovršite svoj profil</h1>
      <p>Google račun je povezan. Još nam trebaju osnovni podaci za vaš FormaPoint račun.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const form = new FormData(e.currentTarget);
          const first = String(form.get('first') || '').trim(),
            last = String(form.get('last') || '').trim();
          const day = Number(form.get('birthday_day')),
            month = Number(form.get('birthday_month')),
            year = Number(form.get('birthday_year'));
          if (!first || !last || !validBirthday(day, month, year) || form.get('terms') !== 'on') {
            setError('Unesite ime, prezime, valjan datum rođenja i prihvatite uvjete korištenja.');
            return;
          }
          setBusy(true);
          setError('');
          try {
            await rpc('fp_complete_google_profile', {
              p_first: first,
              p_last: last,
              p_phone: String(form.get('phone') || '').trim(),
              p_day: day,
              p_month: month,
              p_year: year,
              p_terms: true,
              p_marketing: form.get('marketing') === 'on',
            });
            refreshSecurity();
          } catch {
            setError('Profil nije spremljen. Provjerite podatke i pokušajte ponovno.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-row">
          <label>
            Ime
            <input
              name="first"
              autoComplete="given-name"
              defaultValue={String(meta.given_name || meta.first_name || name[0] || '')}
              required
              maxLength={150}
            />
          </label>
          <label>
            Prezime
            <input
              name="last"
              autoComplete="family-name"
              defaultValue={String(meta.family_name || meta.last_name || name.slice(1).join(' '))}
              required
              maxLength={150}
            />
          </label>
        </div>
        <fieldset>
          <legend>Datum rođenja (obavezno)</legend>
          <BirthdayFields />
          <small>Datum koristimo za rođendanski popust. Nije javno vidljiv.</small>
        </fieldset>
        <label>
          Telefon (neobavezno)
          <input name="phone" type="tel" autoComplete="tel" maxLength={40} />
        </label>
        <label className="checkbox">
          <input name="terms" type="checkbox" required />
          <span>
            Prihvaćam{' '}
            <Link target="_blank" rel="noopener noreferrer" to="/uvjeti-koristenja">
              uvjete korištenja
            </Link>{' '}
            i upoznat/a sam s{' '}
            <Link target="_blank" rel="noopener noreferrer" to="/pravila-privatnosti">
              pravilima privatnosti
            </Link>
            .
          </span>
        </label>
        <label className="checkbox">
          <input name="marketing" type="checkbox" />
          Želim primati newsletter, promocije i popuste.
        </label>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <Button disabled={busy}>{busy ? 'Spremanje…' : 'Spremi i nastavi'}</Button>
        <SignOutButton />
      </form>
    </SecurityFrame>
  );
}
export function AccountSecurityBoundary({ children }: { children: ReactNode }) {
  const { session, loading, security, error, refreshSecurity } = useAuth();
  const { pathname } = useLocation();
  if (['/uvjeti-koristenja', '/pravila-privatnosti'].includes(pathname)) return children;
  if (!accountSecurityEnabled || !session) return children;
  if (loading)
    return (
      <SecurityFrame>
        <p role="status">Provjera sigurnosti računa…</p>
      </SecurityFrame>
    );
  if (error || !security)
    return (
      <SecurityFrame>
        <h1>Provjera nije uspjela</h1>
        <p>{error || 'Sigurnost računa nije moguće provjeriti.'}</p>
        <Button onClick={refreshSecurity}>Pokušaj ponovno</Button>
        <SignOutButton />
      </SecurityFrame>
    );
  if (security.requires_mfa) return <MfaChallenge key={session.user.id} />;
  if (security.needs_profile) return <CompleteGoogleProfile key={session.user.id} />;
  if (!security.allowed)
    return (
      <SecurityFrame>
        <h1>Račun nije dostupan</h1>
        <p>Obratite se korisničkoj podršci.</p>
        <SignOutButton />
      </SecurityFrame>
    );
  return children;
}
