import { describe, it, expect } from 'vitest';
import {
  ADMIN_ORIGIN,
  CUSTOMER_ORIGIN,
  isAdminPortal,
  portalDestination,
  loginDestination,
} from '../src/lib/portal';
describe('odvojeni FormaPoint prostori', () => {
  it('poddomena otvara administraciju i zadržava administratorske poveznice', () => {
    expect(portalDestination('admin.formapoint.online', '/')).toBe('/admin');
    expect(portalDestination('admin.formapoint.online', '/admin/narudzbe/123')).toBeNull();
    expect(portalDestination('admin.formapoint.online', '/prijava')).toBeNull();
    expect(portalDestination('admin.formapoint.online', '/reset-lozinke')).toBeNull();
  });
  it('stare poveznice preusmjeravaju se tek nakon aktivacije', () => {
    for (const host of ['formapoint.online', 'www.formapoint.online']) {
      expect(portalDestination(host, '/admin/narudzbe/123', '?q=123', false)).toBeNull();
      expect(portalDestination(host, '/admin/narudzbe/123', '?q=123', true)).toBe(
        ADMIN_ORIGIN + '/admin/narudzbe/123?q=123',
      );
      expect(portalDestination(host, '/app', '', true)).toBeNull();
      expect(portalDestination(host, '/administracija/e-posta', '', true)).toBeNull();
    }
  });
  it('kupnja, registracija i korisnički prostor ostaju na javnoj domeni', () => {
    for (const path of ['/app', '/app/kosarica', '/registracija', '/usluge'])
      expect(portalDestination('admin.formapoint.online', path)).toBe(CUSTOMER_ORIGIN + path);
  });
  it('lokalni razvoj i preview ne preusmjeravaju na produkciju', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      'formapoint-preview.vercel.app',
      'www.formapoint.online.evil.invalid',
    ])
      expect(portalDestination(host, '/admin', '', true)).toBeNull();
    expect(isAdminPortal('admin.formapoint.online.evil.invalid')).toBe(false);
  });
  it('prijava poštuje prostor i odbija vanjske ili pogrešne povratne adrese', () => {
    expect(loginDestination('/admin/narudzbe/123?q=1', true)).toBe('/admin/narudzbe/123?q=1');
    expect(loginDestination('/app/narudzbe/123', false)).toBe('/app/narudzbe/123');
    for (const from of ['//evil.invalid', 'https://evil.invalid', '/administrator', '/app', null])
      expect(loginDestination(from, true)).toBe('/admin');
    expect(loginDestination('/admin', false)).toBe('/app');
  });
});
