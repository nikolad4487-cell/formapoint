import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/supabase', () => ({ requireDb: vi.fn() }));
import { authContinuation, parseAccountSecurity, validTotp } from '../src/lib/account-security';
const ready = {
  requires_mfa: false,
  needs_profile: false,
  has_mfa: false,
  has_password: true,
  allowed: true,
};
describe('account security', () => {
  it('fails closed for missing or inconsistent server status', () => {
    expect(parseAccountSecurity(ready)).toEqual(ready);
    expect(() => parseAccountSecurity(null)).toThrow();
    expect(() => parseAccountSecurity({ ...ready, allowed: 'true' })).toThrow();
    expect(() => parseAccountSecurity({ ...ready, requires_mfa: true })).toThrow();
    expect(() => parseAccountSecurity({ ...ready, needs_profile: true })).toThrow();
    expect(parseAccountSecurity({ ...ready, requires_mfa: true, allowed: false }).allowed).toBe(
      false,
    );
  });
  it('accepts only six decimal digits including a leading zero', () => {
    expect(validTotp('012345')).toBe(true);
    for (const value of ['12345', '1234567', '12a456', '123 45', ' 123456', '１２３４５６'])
      expect(validTotp(value)).toBe(false);
  });
  it('uses a same-portal destination instead of an external URL', () => {
    for (const unsafe of [
      'https://example.test',
      '//example.test',
      '/admin',
      '/not-app',
      '/app/../../admin',
      '/app/\\evil.test',
    ]) {
      const query = new URLSearchParams(authContinuation(unsafe, false).split('?')[1]);
      expect(query.get('from')).toBe('/app');
    }
    expect(
      new URLSearchParams(authContinuation('/admin/narudzbe', true).split('?')[1]).get('from'),
    ).toBe('/admin/narudzbe');
  });
  it('retains a service selection without storing price or other personal data', () => {
    const service = '11111111-1111-4111-8111-111111111111';
    const query = new URLSearchParams(
      authContinuation('/app/kosarica', false, { service, quantity: 2 }).split('?')[1],
    );
    expect([...query.entries()]).toEqual([
      ['service', service],
      ['quantity', '2'],
      ['from', '/app/kosarica'],
    ]);
  });
});
