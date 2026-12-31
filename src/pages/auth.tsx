import {
  accountSecurityEnabled,
  authContinuation,
  beginOAuth,
  clearOAuthContext,
  readAccountSecurity,
} from '../lib/account-security';
import { useAuth } from '../hooks/use-auth';
import { isAdminPortal, loginDestination } from '../lib/portal';
import { validBirthday } from '../lib/birthday';
import { BirthdayFields } from '../components/birthday-fields';
import { useQueryClient } from '@tanstack/react-query';
import {
  readCartSelection,
  cartSelectionSearch,
  cartSelectionRequest,
} from '../lib/cart-selection';
import { validSharedPassword, sharedPasswordHint } from '../lib/password';
import { WorkspaceIllustration, BrandBenefit } from '../components/brand';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Zap,
  ChartNoAxesColumnIncreasing,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Logo, Unavailable } from '../components/common';
import { configured, requireDb, rpc } from '../lib/supabase';
const schema = z.object({
  email: z.string(),
  password: z.string(),
  confirm: z.string(),
  first: z.string(),
  last: z.string(),
  phone: z.string(),
  terms: z.boolean(),
  marketing: z.boolean(),
});
type Fields = z.infer<typeof schema>;
export function AuthPage({
  mode = 'login',
}: {
  mode?: 'login' | 'register' | 'forgot' | 'reset' | 'confirm';
}) {
  const adminPortal = isAdminPortal();
  const { session } = useAuth();
  const [googleBusy, setGoogleBusy] = useState(false);
  const [birthdayError, setBirthdayError] = useState('');
  const [needsUpgrade, setNeedsUpgrade] = useState(false);
  const [birthday, setBirthday] = useState({ day: 0, month: 0, year: 0 });
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const cache = useQueryClient();
  const [params] = useSearchParams();
  const selection = readCartSelection(params);
  const selectionSearch = cartSelectionSearch(selection);
  const [cartFailure, setCartFailure] = useState(false);
  const [retryingCart, setRetryingCart] = useState(false);
  async function continuePurchase() {
    if (accountSecurityEnabled && !(await readAccountSecurity()).allowed) {
      navigate(authContinuation(location.state?.from, adminPortal, selection), {
        replace: true,
      });
      return;
    }
    if (adminPortal) {
      navigate(loginDestination(location.state?.from, true), { replace: true });
      return;
    }
    if (params.has('service') && !selection) {
      setError(
        'Prijava je uspjela, ali odabrani artikal ili paket nije ispravan. Ponovno ga odaberite u katalogu.',
      );
      return;
    }
    if (selection) {
      try {
        const request = cartSelectionRequest(selection);
        await rpc(request.name, request.args);
        await cache.invalidateQueries({ queryKey: ['cart'] });
        setCartFailure(false);
        navigate('/app/kosarica', { replace: true });
      } catch (e) {
        setCartFailure(true);
        setError(
          `Prijava je uspjela, ali dodavanje u košaricu nije uspjelo. ${e instanceof Error ? e.message : 'Pokušajte ponovno.'}`,
        );
      }
      return;
    }
    navigate(loginDestination(location.state?.from, adminPortal), {
      replace: true,
    });
  }
  const registerMode = mode === 'register';
  const passwordMode = ['login', 'register', 'reset'].includes(mode);
  const {
    register,
    handleSubmit,
    setError: fieldError,
    formState: { errors, isSubmitting },
  } = useForm<Fields>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: '',
      password: '',
      confirm: '',
      first: '',
      last: '',
      phone: '',
      terms: false,
      marketing: true,
    },
  });
  const title = {
    login: adminPortal ? 'Prijava u administraciju.' : 'Dobro došli natrag.',
    register: 'Vaše ideje počinju ovdje.',
    forgot: 'Zaboravili ste lozinku?',
    reset: 'Postavite novu lozinku.',
    confirm: 'Provjerite svoju e-poštu.',
  }[mode];
  async function submit(v: Fields) {
    setError('');
    setNotice('');
    setBirthdayError('');
    if (mode !== 'reset' && !z.email().safeParse(v.email).success) {
      fieldError('email', { message: 'Unesite ispravnu e-mail adresu.' });
      return;
    }
    if (
      passwordMode &&
      (mode === 'login' ? !v.password.length : !validSharedPassword(v.password))
    ) {
      fieldError('password', {
        message: mode === 'login' ? 'Unesite lozinku.' : sharedPasswordHint,
      });
      return;
    }
    if ((registerMode || mode === 'reset') && v.password !== v.confirm) {
      fieldError('confirm', { message: 'Lozinke se ne podudaraju.' });
      return;
    }
    if (registerMode && (!v.first.trim() || !v.last.trim() || !v.terms)) {
      setError('Unesite ime i prezime te prihvatite uvjete korištenja.');
      return;
    }
    if (registerMode && !validBirthday(birthday.day, birthday.month, birthday.year)) {
      setBirthdayError(
        'Unesite valjan datum rođenja: dan, mjesec i godinu. Datum ne smije biti u budućnosti.',
      );
      return;
    }
    try {
      if (registerMode) {
        const ready = await requireDb().rpc('registration_profile_ready');
        if (ready.error || ready.data !== true) {
          setNeedsUpgrade(true);
          setError('Registracija čeka nadogradnju 024 za spremanje datuma rođenja.');
          return;
        }
      }
      const auth = requireDb().auth;
      if (mode === 'login') {
        const { error } = await auth.signInWithPassword({
          email: v.email,
          password: v.password,
        });
        if (error) throw error;
        await continuePurchase();
      }
      if (registerMode) {
        const metadata = {
          first_name: v.first.trim(),
          last_name: v.last.trim(),
          phone: v.phone.trim() || null,
          marketing_consent: v.marketing,
          birthday_day: birthday.day,
          birthday_month: birthday.month,
          birthday_year: birthday.year,
          terms_accepted_at: new Date().toISOString(),
        };
        const current = await auth.getSession();
        if (current.error) throw current.error;
        if (current.data.session?.user.is_anonymous) {
          // Add credentials to this guest, preserving ownership of existing orders.
          const updated = await auth.updateUser({
            email: v.email,
            password: v.password,
            data: metadata,
          });
          if (updated.error) throw updated.error;
          const signed = await auth.signInWithPassword({
            email: v.email,
            password: v.password,
          });
          if (signed.error) throw signed.error;
        } else {
          const { data, error } = await auth.signUp({
            email: v.email,
            password: v.password,
            options: { data: metadata },
          });
          if (error) throw error;
          if (!data.session)
            throw new Error(
              'Račun je kreiran, ali automatska prijava nije dostupna. Pokušajte se prijaviti ili se obratite podršci.',
            );
        }
        await continuePurchase();
      }
      if (mode === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(v.email, {
          redirectTo: `${window.location.origin}/reset-lozinke`,
        });
        if (error) throw error;
        setNotice('Ako račun postoji, poslana je poveznica za promjenu lozinke.');
      }
      if (mode === 'reset') {
        const { error } = await auth.updateUser({ password: v.password });
        if (error) throw error;
        setNotice('Lozinka je promijenjena. Možete nastaviti u svoj radni prostor.');
      }
    } catch {
      setError(
        'Zahtjev nije uspio. Provjerite podatke ili poveznicu i pokušajte ponovno. Previše pokušaja može privremeno ograničiti pristup.',
      );
    }
  }
  return (
    <div className="container auth-layout section">
      <aside className="auth-aside">
        <Logo />
        <h2>
          {adminPortal ? 'FormaPoint administracija' : 'Digitalne usluge'}
          <br />
          <span>{adminPortal ? 'Poslovanje na jednom mjestu' : 'na jednom mjestu'}</span>
        </h2>
        <p>
          Profesionalni dokumenti, prezentacije i digitalna administracija. Sve narudžbe i dogovori
          u jednom radnom prostoru.
        </p>
        <div className="auth-benefits">
          <BrandBenefit icon={Zap} title="Brza i jednostavna narudžba" color="violet">
            Opišite zadatak i dogovorite izradu u nekoliko koraka.
          </BrandBenefit>
          <BrandBenefit icon={ShieldCheck} title="Privatni dokumenti" color="green">
            Vaše datoteke dostupne su ovlaštenim osobama.
          </BrandBenefit>
          <BrandBenefit icon={ChartNoAxesColumnIncreasing} title="Sve na jednom mjestu">
            Organizacija, komunikacija i praćenje narudžbi.
          </BrandBenefit>
        </div>
        <WorkspaceIllustration compact />
      </aside>
      <section className="auth-form">
        <div className="auth-mobile-logo">
          <Logo />
        </div>
        {!adminPortal && (mode === 'login' || registerMode) && (
          <nav className="auth-tabs" aria-label="Korisnički račun">
            <Link
              aria-current={mode === 'login' ? 'page' : undefined}
              className={mode === 'login' ? 'active' : ''}
              to={`/prijava${selectionSearch}`}
              state={location.state}
            >
              Prijava
            </Link>
            <Link
              aria-current={registerMode ? 'page' : undefined}
              className={registerMode ? 'active' : ''}
              to={`/registracija${selectionSearch}`}
              state={location.state}
            >
              Registracija
            </Link>
          </nav>
        )}
        <h1>{title}</h1>
        <p>
          {registerMode
            ? 'Registrirajte se i odmah nastavite u aplikaciju, bez potvrde e-maila.'
            : mode === 'login'
              ? adminPortal
                ? 'Prijavite se računom s administratorskim ovlastima.'
                : 'Prijavite se u svoj FormaPoint radni prostor.'
              : 'Nastavite sigurno upravljati svojim računom.'}
        </p>
        {!adminPortal && (mode === 'login' || registerMode) && (
          <p>
            <Link to={`/kupnja-kao-gost${selectionSearch}`} state={location.state}>
              Nastavi kupnju kao gost, bez računa
            </Link>
          </p>
        )}
        {!configured && <Unavailable />}
        {accountSecurityEnabled &&
          !adminPortal &&
          (mode === 'login' || registerMode) &&
          (session?.user.is_anonymous ? (
            <p className="notice">
              Prvo spremite postojeći račun gosta e-mailom i lozinkom kako biste zadržali narudžbe.
              Google možete povezati nakon registracije.
            </p>
          ) : (
            <>
              <Button
                className="fp-google-button"
                type="button"
                variant="outline"
                disabled={!configured || googleBusy || isSubmitting}
                onClick={async () => {
                  if (googleBusy) return;
                  setGoogleBusy(true);
                  setError('');
                  try {
                    const { error } = await requireDb().auth.signInWithOAuth({
                      provider: 'google',
                      options: {
                        redirectTo: beginOAuth(location.state?.from, selection),
                        queryParams: { prompt: 'select_account' },
                      },
                    });
                    if (error) throw error;
                  } catch {
                    clearOAuthContext();
                    setError(
                      'Google prijava nije dostupna. Pokušajte ponovno ili se prijavite e-mailom.',
                    );
                    setGoogleBusy(false);
                  }
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ fontWeight: 700, color: '#4285F4', fontSize: 19 }}
                >
                  G
                </span>{' '}
                Nastavi s Googleom
              </Button>
              <p className="auth-switch">ili nastavite e-mailom</p>
            </>
          ))}
        {mode === 'confirm' ? (
          <>
            <div className="notice">
              <CheckCircle2 />
              <p>
                Otvorite poveznicu za potvrdu poslanu e-poštom. Ako poruka nije stigla, provjerite
                neželjenu poštu.
              </p>
            </div>
            <Button asChild>
              <Link to={`/prijava${selectionSearch}`} state={location.state}>
                Na prijavu
              </Link>
            </Button>
          </>
        ) : (
          <form onSubmit={handleSubmit(submit)} noValidate>
            {registerMode && (
              <div className="form-row">
                <label>
                  Ime
                  <input autoComplete="given-name" {...register('first')} />
                </label>
                <label>
                  Prezime
                  <input autoComplete="family-name" {...register('last')} />
                </label>
              </div>
            )}
            {mode !== 'reset' && (
              <label>
                E-mail adresa
                <input
                  type="email"
                  autoComplete="email"
                  {...register('email')}
                  aria-invalid={!!errors.email}
                />
                {errors.email && <span className="field-error">{errors.email.message}</span>}
              </label>
            )}
            {passwordMode && (
              <label>
                Lozinka
                <div className="password-field">
                  <input
                    type={show ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    minLength={mode === 'login' ? 1 : 8}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    aria-label={show ? 'Sakrij lozinku' : 'Prikaži lozinku'}
                    onClick={() => setShow(!show)}
                  >
                    {show ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {errors.password && <span className="field-error">{errors.password.message}</span>}
              </label>
            )}
            {(registerMode || mode === 'reset') && (
              <label>
                Potvrda lozinke
                <input type="password" autoComplete="new-password" {...register('confirm')} />
                {errors.confirm && <span className="field-error">{errors.confirm.message}</span>}
              </label>
            )}
            {registerMode && (
              <>
                <fieldset
                  onChange={(e) => {
                    const element = e.target as unknown as HTMLInputElement | HTMLSelectElement;
                    const key = element.name.replace('birthday_', '') as 'day' | 'month' | 'year';
                    if (['day', 'month', 'year'].includes(key))
                      setBirthday((previous) => ({
                        ...previous,
                        [key]: Number(element.value),
                      }));
                  }}
                >
                  <legend>Datum rođenja (obavezno)</legend>
                  <BirthdayFields />
                  <small>Datum koristimo za osobni rođendanski popust. Nije javno vidljiv.</small>
                  {birthdayError && (
                    <p className="field-error" role="alert">
                      {birthdayError}
                    </p>
                  )}
                </fieldset>
                <label>
                  Telefon (neobvezno)
                  <input type="tel" autoComplete="tel" {...register('phone')} />
                </label>
                <label className="checkbox">
                  <input type="checkbox" {...register('terms')} />
                  <span>
                    Prihvaćam <Link to="/uvjeti-koristenja">uvjete korištenja</Link> i upoznat/a sam
                    s <Link to="/pravila-privatnosti">pravilima privatnosti</Link>.
                  </span>
                </label>
                <label className="checkbox">
                  <input type="checkbox" {...register('marketing')} />
                  <span>
                    Želim primati newsletter, promocije i popuste. Opciju mogu isključiti sada ili
                    kasnije u postavkama profila.
                  </span>
                </label>
              </>
            )}
            {mode === 'login' && (
              <Link className="forgot-link" to="/zaboravljena-lozinka">
                Zaboravljena lozinka?
              </Link>
            )}
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            {needsUpgrade && (
              <a
                href="/migracije/202611280024_registration_birthdays.sql"
                target="_blank"
                rel="noreferrer"
              >
                Otvori SQL nadogradnju 024
              </a>
            )}
            {cartFailure && (
              <Button
                type="button"
                variant="outline"
                disabled={retryingCart || isSubmitting}
                onClick={async () => {
                  setRetryingCart(true);
                  try {
                    await continuePurchase();
                  } finally {
                    setRetryingCart(false);
                  }
                }}
              >
                Pokušaj ponovno dodati u košaricu
              </Button>
            )}
            {notice && (
              <p className="notice" role="status">
                {notice}
              </p>
            )}
            <Button disabled={!configured || isSubmitting || googleBusy} type="submit">
              {isSubmitting
                ? 'Slanje…'
                : {
                    login: 'Prijavi se',
                    register: 'Kreiraj račun',
                    forgot: 'Pošalji poveznicu',
                    reset: 'Spremi lozinku',
                    confirm: 'Nastavi',
                  }[mode]}
              <ArrowRight size={17} />
            </Button>
            {adminPortal ? null : mode === 'login' ? (
              <p className="auth-switch">
                Nemate račun?{' '}
                <Link to={`/registracija${selectionSearch}`} state={location.state}>
                  Registrirajte se
                </Link>
              </p>
            ) : (
              <p className="auth-switch">
                Već imate račun?{' '}
                <Link to={`/prijava${selectionSearch}`} state={location.state}>
                  Prijavite se
                </Link>
              </p>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
