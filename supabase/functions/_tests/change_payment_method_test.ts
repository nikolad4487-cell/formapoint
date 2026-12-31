import { strict as assert } from 'node:assert';
Deno.test('Promjena načina plaćanja sigurno zatvara Stripe naplatu', async (t) => {
  const oldServe = Deno.serve,
    oldFetch = globalThis.fetch;
  let handler: (req: Request) => Promise<Response>;
  const uid = 'a2800000-0000-4000-8000-000000000001',
    oid = 'a2800000-0000-4000-8000-000000000002';
  let sessionStatus = 'open',
    paymentStatus = 'unpaid',
    pending = true,
    sessionId: string | null = 'cs_old',
    enabled = true,
    coupon = false,
    race = false;
  let sequence: string[] = [];
  for (const [k, v] of Object.entries({
    SUPABASE_URL: 'https://change.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'service',
    SUPABASE_ANON_KEY: 'anon',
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
      url = new URL(req.url);
    const json = (d: unknown, status = 200) =>
      new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/rest/v1/rpc/fp_auth_security_status') return json({ allowed:true,requires_mfa:false,needs_profile:false });
    if (url.pathname === '/auth/v1/user') return json({ id: uid });
    if (url.pathname === '/rest/v1/rpc/rate_limit') return json(null);
    if (url.pathname === '/rest/v1/orders')
      return json({
        id: oid,
        user_id: uid,
        payment_method: 'card',
        payment_model: 'full',
        status: 'deposit_pending',
        paid_cents: 0,
        checkout_details: { coupon_card_full: coupon },
      });
    if (url.pathname === '/rest/v1/rpc/checkout_options')
      return json({ bank: enabled, aircash: enabled, card: true });
    if (url.pathname === '/rest/v1/payments' && req.method === 'GET')
      return json(
        pending
          ? [{ id: 'p1', status: 'pending', provider: 'stripe', provider_session_id: sessionId }]
          : [],
      );
    if (url.hostname === 'api.stripe.com' && url.pathname.endsWith('/expire')) {
      assert.equal(paymentStatus, 'unpaid');
      sequence.push('stripe_expired');
      sessionStatus = 'expired';
      return json({ id: 'cs_old', status: sessionStatus, payment_status: paymentStatus });
    }
    if (url.hostname === 'api.stripe.com')
      return json({ id: 'cs_old', status: sessionStatus, payment_status: paymentStatus });
    if (url.pathname === '/rest/v1/payments' && req.method === 'PATCH') {
      assert.equal(sessionStatus, 'expired');
      sequence.push('payment_expired');
      return json(null);
    }
    if (url.pathname === '/rest/v1/rpc/choose_order_payment') {
      assert.equal(req.headers.get('authorization'), 'Bearer fixture-user');
      assert.deepEqual(await req.json(), { p_order: oid, p_method: 'bank' });
      sequence.push('method_changed');
      return race ? json({ code: 'P0001', message: 'New payment pending' }, 400) : json(null);
    }
    throw new Error('Unexpected endpoint ' + url.pathname);
  };
  const request = () =>
    new Request('https://change.invalid/checkout', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-user', 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: oid, action: 'change_payment_method', method: 'bank' }),
    });
  try {
    await import('../checkout/index.ts');
    await t.step(
      'zatvorena kartica: otvorena sesija istječe prije promjene, bez nove naplate',
      async () => {
        const response = await handler(request());
        assert.equal(response.status, 200);
        assert.equal((await response.json()).method_changed, true);
        assert.deepEqual(sequence, ['stripe_expired', 'payment_expired', 'method_changed']);
      },
    );
    await t.step('potvrđena i obrađivana uplata ne dopuštaju promjenu', async () => {
      for (const state of ['paid', 'unpaid']) {
        sequence = [];
        sessionStatus = 'complete';
        paymentStatus = state;
        assert.equal((await handler(request())).status, 409);
        assert.deepEqual(sequence, []);
      }
    });
    await t.step('nepoznata sesija ne oslobađa zaštitu naplate', async () => {
      sequence = [];
      sessionId = null;
      assert.equal((await handler(request())).status, 409);
      assert.deepEqual(sequence, []);
      sessionId = 'cs_old';
    });
    await t.step('nedostupna metoda i kupon se provjeravaju prije zatvaranja', async () => {
      sequence = [];
      enabled = false;
      assert.equal((await handler(request())).status, 409);
      enabled = true;
      coupon = true;
      assert.equal((await handler(request())).status, 409);
      coupon = false;
      assert.deepEqual(sequence, []);
    });
    await t.step('zakašnjeli webhook za istek nije potreban', async () => {
      sequence = [];
      sessionStatus = 'expired';
      paymentStatus = 'unpaid';
      assert.equal((await handler(request())).status, 200);
      assert.deepEqual(sequence, ['payment_expired', 'method_changed']);
    });
    await t.step('paralelna nova naplata ostaje blokirana postojećom transakcijom', async () => {
      race = true;
      assert.equal((await handler(request())).status, 409);
      race = false;
    });
    await t.step('bez aktivne naplate promjena ne zahtijeva Stripe ključ', async () => {
      sequence = [];
      pending = false;
      Deno.env.delete('STRIPE_SECRET_KEY');
      assert.equal((await handler(request())).status, 200);
      assert.deepEqual(sequence, ['method_changed']);
    });
  } finally {
    Deno.serve = oldServe;
    globalThis.fetch = oldFetch;
    Deno.env.set('STRIPE_SECRET_KEY', 'sk_test_fixture');
  }
});
