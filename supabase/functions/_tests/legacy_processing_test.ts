import { strict as assert } from 'node:assert';
Deno.test(
  'Obračun stare probne narudžbe zatvara staru Stripe sesiju prije promjene cijene',
  async (t) => {
    const oldServe = Deno.serve,
      oldFetch = globalThis.fetch;
    let handler: (req: Request) => Promise<Response>;
    const uid = 'a2700000-0000-4000-8000-000000000001',
      oid = 'a2700000-0000-4000-8000-000000000002';
    let role = 'ADMIN',
      status = 'open',
      paid = false,
      orderPaid = 0,
      applied = false;
    let sequence: string[] = [],
      saved: any;
    for (const [k, v] of Object.entries({
      SUPABASE_URL: 'https://legacy-checkout.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'fixture-service',
      STRIPE_SECRET_KEY: 'sk_test_fixture',
      APP_URL: 'https://www.formapoint.online',
    }))
      Deno.env.set(k, v);
    Deno.serve = ((fn: typeof handler) => {
      handler = fn;
      return {};
    }) as unknown as typeof Deno.serve;
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init),
        url = new URL(req.url),
        body = req.method === 'GET' ? null : await req.text();
      const json = (d: unknown) =>
        new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } });
      if (url.pathname === '/rest/v1/rpc/fp_auth_security_status') return json({ allowed:true,requires_mfa:false,needs_profile:false });
      if (url.pathname === '/auth/v1/user') return json({ id: uid });
      if (url.pathname === '/rest/v1/rpc/rate_limit') return json(null);
      if (url.pathname === '/rest/v1/orders' && req.method === 'GET')
        return json({
          id: oid,
          user_id: uid,
          payment_method: 'card',
          payment_model: 'full',
          title: 'Probna narudžba',
          status: 'deposit_pending',
          paid_cents: orderPaid,
          total_cents: applied ? 3071 : 3000,
          base_total_cents: applied ? 3000 : null,
          processing_policy: applied ? { enabled: true, percent_bps: 150, fixed_cents: 25 } : null,
        });
      if (url.pathname === '/rest/v1/user_roles') return json(role === 'ADMIN' ? [{ role }] : []);
      if (url.pathname === '/rest/v1/payment_processing_settings')
        return json({ enabled: true, percent_bps: 150, fixed_cents: 25 });
      if (url.pathname === '/rest/v1/rpc/processing_plan')
        return json({ base: 3000, fee: 71, total: 3071 });
      if (url.pathname === '/rest/v1/payments' && req.method === 'GET')
        return json([
          {
            id: 'old-payment',
            status: 'pending',
            provider_session_id: 'cs_old',
            provider_payment_id: null,
          },
        ]);
      if (url.hostname === 'api.stripe.com' && url.pathname === '/v1/checkout/sessions/cs_old')
        return json({ id: 'cs_old', status, payment_status: paid ? 'paid' : 'unpaid' });
      if (
        url.hostname === 'api.stripe.com' &&
        url.pathname === '/v1/checkout/sessions/cs_old/expire'
      ) {
        sequence.push('stripe_expired');
        status = 'expired';
        return json({ id: 'cs_old', status, payment_status: 'unpaid' });
      }
      if (url.pathname === '/rest/v1/payments' && req.method === 'PATCH') {
        assert.equal(status, 'expired');
        sequence.push('payment_expired');
        return json(null);
      }
      if (url.pathname === '/rest/v1/orders' && req.method === 'PATCH') {
        assert.equal(status, 'expired');
        sequence.push('order_updated');
        saved = JSON.parse(body!);
        return json({ id: oid, total_cents: 3071 });
      }
      if (url.pathname === '/rest/v1/audit_logs') {
        sequence.push('audited');
        return json(null);
      }
      throw new Error('Unexpected endpoint ' + url.pathname);
    };
    const request = (expected_total = 3071) =>
      new Request('https://legacy-checkout.invalid/checkout', {
        method: 'POST',
        headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_id: oid,
          action: 'refresh_legacy_processing',
          expected_total,
          amount_cents: 1,
        }),
      });
    try {
      await import('../checkout/index.ts');
      await t.step('neadministrativni račun ne mijenja obračun', async () => {
        role = 'CUSTOMER';
        assert.equal((await handler(request())).status, 403);
        assert.deepEqual(sequence, []);
        role = 'ADMIN';
      });
      await t.step(
        'izmjena cijene traži pregled točnog iznosa prije zatvaranja stare sesije',
        async () => {
          assert.equal((await handler(request(3000))).status, 409);
          assert.deepEqual(sequence, []);
        },
      );
      await t.step('plaćena ili obrađivana Stripe sesija blokira promjenu', async () => {
        status = 'complete';
        paid = true;
        assert.equal((await handler(request())).status, 409);
        assert.deepEqual(sequence, []);
        status = 'open';
        paid = false;
      });
      await t.step('stara sesija se zatvara, a tek zatim usvaja serverski izračun', async () => {
        const r = await handler(request());
        assert.equal(r.status, 200);
        assert.equal((await r.json()).total, 3071);
        assert.deepEqual(sequence, [
          'stripe_expired',
          'payment_expired',
          'order_updated',
          'audited',
        ]);
        assert.equal(saved.total_cents, 3071);
        assert.equal(saved.base_total_cents, 3000);
        assert.equal(saved.processing_fee_cents, 71);
      });
      await t.step(
        'ponavljanje ne dodaje naknadu ponovno i djelomično plaćena narudžba ostaje zaštićena',
        async () => {
          applied = true;
          sequence = [];
          assert.equal((await handler(request())).status, 200);
          assert.deepEqual(sequence, []);
          orderPaid = 100;
          assert.equal((await handler(request())).status, 409);
          assert.deepEqual(sequence, []);
        },
      );
    } finally {
      Deno.serve = oldServe;
      globalThis.fetch = oldFetch;
    }
  },
);
