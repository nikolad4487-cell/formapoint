import { strict as assert } from 'node:assert';
Deno.test(
  'Portfolio download retains publication/admin checks and forces an expiring download',
  async (t) => {
    const oldServe = Deno.serve,
      oldFetch = globalThis.fetch;
    let handler: (req: Request) => Promise<Response>;
    let role = 'CUSTOMER',
      published = false;
    let signatures = 0;
    Deno.env.set('SUPABASE_URL', 'https://portfolio-test.supabase.invalid');
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-key');
    Deno.env.set('APP_URL', 'https://formapoint.online');
    Deno.serve = ((fn: typeof handler) => {
      handler = fn;
      return {};
    }) as unknown as typeof Deno.serve;
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init),
        url = new URL(request.url);
      const json = (data: unknown) => Response.json(data);
      if (url.pathname === '/rest/v1/portfolio_items')
        return json({
          file_path: 'fixture.zip',
          published,
          publication_rights: published,
          scan_status: published ? 'clean' : 'quarantined',
        });
      if (url.pathname === '/rest/v1/rpc/fp_auth_security_status') return json({ allowed:true,requires_mfa:false,needs_profile:false });
      if (url.pathname === '/auth/v1/user')
        return json({
          id: '33333333-3333-4333-8333-333333333333',
          aud: 'authenticated',
          role: 'authenticated',
        });
      if (url.pathname === '/rest/v1/user_roles') return json(role === 'ADMIN' ? [{ role }] : []);
      if (url.pathname === '/storage/v1/object/sign/portfolio-files/fixture.zip') {
        assert.equal((await request.json()).expiresIn, 60);
        signatures++;
        return json({ signedURL: '/object/sign/portfolio-files/fixture.zip?token=synthetic' });
      }
      throw Error('Unexpected mocked endpoint');
    };
    try {
      await import('../portfolio-download/index.ts');
      const request = () =>
        handler(
          new Request('https://portfolio-test.supabase.invalid/functions/v1/portfolio-download', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer synthetic-token',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ id: '22222222-2222-4222-8222-222222222222' }),
          }),
        );
      await t.step(
        'customers cannot download quarantined or unpublished portfolio files',
        async () => {
          assert.equal((await request()).status, 403);
          assert.equal(signatures, 0);
        },
      );
      await t.step(
        'administrators can review arbitrary private formats as attachments',
        async () => {
          role = 'ADMIN';
          const r = await request();
          assert.equal(r.status, 200);
          assert.equal(new URL((await r.json()).url).searchParams.has('download'), true);
        },
      );
      await t.step('only clean published files with publication rights are public', async () => {
        role = 'CUSTOMER';
        published = true;
        const r = await request();
        assert.equal(r.status, 200);
        assert.equal(new URL((await r.json()).url).searchParams.has('download'), true);
      });
    } finally {
      Deno.serve = oldServe;
      globalThis.fetch = oldFetch;
    }
  },
);
