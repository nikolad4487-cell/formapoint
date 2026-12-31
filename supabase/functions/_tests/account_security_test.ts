import { strict as assert } from 'node:assert';
import { user } from '../_shared/http.ts';
Deno.test(
  'Privileged Edge requests verify current account security with the caller token',
  async () => {
    const savedFetch = globalThis.fetch;
    Deno.env.set('SUPABASE_URL', 'https://security-test.supabase.invalid');
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service-key');
    let security: unknown = {
      allowed: true,
      requires_mfa: false,
      needs_profile: false,
    };
    let requests = 0;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init),
        path = new URL(request.url).pathname;
      if (path === '/auth/v1/user')
        return Response.json({
          id: '11111111-1111-4111-8111-111111111111',
          aud: 'authenticated',
        });
      if (path === '/rest/v1/rpc/fp_auth_security_status') {
        requests++;
        assert.equal(request.headers.get('authorization'), 'Bearer fixture-caller');
        assert.equal(request.headers.get('apikey'), 'fixture-service-key');
        return Response.json(security);
      }
      throw new Error('Unexpected request');
    };
    try {
      const req = new Request('https://security-test.supabase.invalid', {
        headers: { authorization: 'Bearer fixture-caller' },
      });
      assert.equal((await user(req)).id, '11111111-1111-4111-8111-111111111111');
      for (const state of [
        { allowed: false, requires_mfa: true, needs_profile: false },
        { allowed: false, requires_mfa: false, needs_profile: true },
        null,
        { allowed: true, requires_mfa: true, needs_profile: false },
      ]) {
        security = state;
        await assert.rejects(() => user(req));
      }
      assert.equal(requests, 5);
    } finally {
      globalThis.fetch = savedFetch;
    }
  },
);
