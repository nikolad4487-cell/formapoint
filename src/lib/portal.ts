export const ADMIN_ORIGIN = 'https://admin.formapoint.online';
export const CUSTOMER_ORIGIN = 'https://www.formapoint.online';
const customerHosts = new Set(['formapoint.online', 'www.formapoint.online']);
const authPaths = new Set([
  '/prijava',
  '/zaboravljena-lozinka',
  '/reset-lozinke',
  '/potvrda-emaila',
]);
export function isAdminPortal(hostname = window.location.hostname) {
  return hostname === 'admin.formapoint.online';
}
export function isAdminPath(path: string) {
  return path === '/admin' || path.startsWith('/admin/');
}
/** Only named production hosts participate; previews and local development stay usable. */
export function portalDestination(
  hostname: string,
  pathname: string,
  search = '',
  enabled = false,
): string | null {
  if (customerHosts.has(hostname) && enabled && isAdminPath(pathname))
    return ADMIN_ORIGIN + pathname + search;
  if (!isAdminPortal(hostname)) return null;
  if (pathname === '/') return '/admin';
  if (isAdminPath(pathname) || authPaths.has(pathname.replace(/\/$/, ''))) return null;
  return CUSTOMER_ORIGIN + pathname + search;
}
export function loginDestination(from: unknown, admin: boolean) {
  const base = admin ? '/admin' : '/app';
  return typeof from === 'string' &&
    (from === base || from.startsWith(base + '/') || from.startsWith(base + '?'))
    ? from
    : base;
}
