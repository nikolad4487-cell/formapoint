import { useEffect } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { portalDestination } from '../lib/portal';
function ExternalRedirect({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return (
    <p className="container section" role="status">
      Preusmjeravanje…
    </p>
  );
}
export function PortalBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const to = portalDestination(
    window.location.hostname,
    location.pathname,
    location.search,
    import.meta.env.VITE_ADMIN_PORTAL_ENABLED === 'true',
  );
  if (!to) return children;
  return to.startsWith('/') ? <Navigate to={to} replace /> : <ExternalRedirect to={to} />;
}
