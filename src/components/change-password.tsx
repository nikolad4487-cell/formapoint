import { useState } from 'react';
import { Link } from 'react-router-dom';
import { validSharedPassword, sharedPasswordHint } from '../lib/password';
import { useAuth } from '../hooks/use-auth';
import { requireDb } from '../lib/supabase';
import { changeSharedPassword } from '../lib/password';
import { Button } from './ui/button';

export function ChangePassword() {
  const { session, security } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  if (!session || session.user.is_anonymous) return null;
  if (security && !security.has_password)
    return (
      <section className="panel">
        <h2>Postavite lozinku</h2>
        <p>
          Vaš Google račun još nema lozinku za klasičnu prijavu ili povezani WebmailHR sandučić.
        </p>
        <Button asChild variant="outline">
          <Link to="/zaboravljena-lozinka">Postavi lozinku putem e-pošte</Link>
        </Button>
      </section>
    );
  return (
    <form
      className="panel"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        const form = event.currentTarget,
          data = new FormData(form);
        setError('');
        setNotice('');
        const current = String(data.get('current') || ''),
          next = String(data.get('next') || '');
        if (next !== data.get('confirm')) {
          setError('Nove lozinke se ne podudaraju.');
          return;
        }
        setBusy(true);
        try {
          if (security?.has_mfa) {
            // Do not create a new AAL1 session in the middle of a verified change.
            if (!current || !validSharedPassword(next) || current === next)
              throw new Error(sharedPasswordHint);
            const updated = await requireDb().auth.updateUser({
              password: next,
              current_password: current,
            });
            if (updated.error || updated.data.user?.id !== session.user.id)
              throw new Error('Lozinka nije promijenjena. Provjerite trenutačnu lozinku.');
          } else await changeSharedPassword(requireDb().auth, session.user.id, current, next);
          form.reset();
          setNotice(
            'Lozinka je promijenjena. Nova lozinka vrijedi za FormaPoint i povezani WebmailHR sandučić.',
          );
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : 'Lozinku trenutačno nije moguće promijeniti.',
          );
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Promjena lozinke</h2>
      <p>
        Ista lozinka vrijedi za FormaPoint i povezani WebmailHR sandučić. Najmanje 8 znakova, malo i
        veliko slovo te broj.
      </p>
      <label>
        Trenutačna lozinka
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
          maxLength={512}
          disabled={busy}
        />
      </label>
      <label>
        Nova lozinka
        <input
          name="next"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={512}
          disabled={busy}
        />
      </label>
      <label>
        Potvrdite novu lozinku
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={512}
          disabled={busy}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <Button disabled={busy}>{busy ? 'Spremanje…' : 'Promijeni lozinku'}</Button>
    </form>
  );
}
