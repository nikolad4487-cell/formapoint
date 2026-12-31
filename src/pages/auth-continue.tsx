import { useState, useEffect } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../hooks/use-auth';
import { isAdminPortal, loginDestination } from '../lib/portal';
import {
  cartSelectionRequest,
  readCartSelection,
  cartSelectionSearch,
} from '../lib/cart-selection';
import { rpc } from '../lib/supabase';
import { readOAuthContext, clearOAuthContext } from '../lib/account-security';
import { Button } from '../components/ui/button';
export function AuthContinuePage() {
  const { session, loading } = useAuth();
  const [urlParams] = useSearchParams();
  const [context] = useState(() => readOAuthContext());
  const params =
    urlParams.has('from') || !context ? urlParams : new URLSearchParams(context.path.split('?')[1]);
  const selection = readCartSelection(params);
  const admin = isAdminPortal(),
    destination = loginDestination(params.get('from'), admin);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const navigate = useNavigate(),
    cache = useQueryClient();
  useEffect(() => {
    if (!loading) clearOAuthContext();
  }, [loading]);
  if (loading)
    return (
      <main className="container section" role="status">
        Provjera prijave…
      </main>
    );
  if (
    !session ||
    urlParams.has('error') ||
    (!urlParams.has('from') &&
      context?.expectedUserId &&
      context.expectedUserId !== session.user.id)
  )
    return (
      <main className="container section">
        <section className="panel">
          <h1>Prijava nije dovršena</h1>
          <p>Pokušajte ponovno ili koristite e-mail i lozinku.</p>
          <Button asChild>
            <Link to={'/prijava' + cartSelectionSearch(selection)} state={{ from: destination }}>
              Na prijavu
            </Link>
          </Button>
        </section>
      </main>
    );
  if (!selection || admin) return <Navigate to={destination} replace />;
  // Explicit confirmation prevents duplicate cart mutations on callback reload.
  return (
    <main className="container section">
      <section className="panel">
        <h1>Prijava je uspjela</h1>
        <p>Želite li dodati prethodno odabranu uslugu u košaricu?</p>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <Button
            disabled={busy}
            onClick={async () => {
              if (busy) return;
              setBusy(true);
              setError('');
              try {
                const request = cartSelectionRequest(selection);
                await rpc(request.name, request.args);
                await cache.invalidateQueries({ queryKey: ['cart'] });
                navigate('/app/kosarica', { replace: true });
              } catch {
                setError('Uslugu nije moguće dodati. Pokušajte ponovno.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Dodavanje…' : 'Dodaj i nastavi'}
          </Button>
          <Button asChild variant="outline">
            <Link to={destination} replace>
              Nastavi bez dodavanja
            </Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
