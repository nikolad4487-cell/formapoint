import { strict as assert } from 'node:assert';
Deno.test(
  'Checkout normalizira APP_URL i odbija neispravnu konfiguraciju prije rezervacije',
  async (t) => {
    const originalServe = Deno.serve,
      originalFetch = globalThis.fetch;
    let handler: (req: Request) => Promise<Response>;
    let reservations = 0;
    let checkoutMethod = 'card';
    let ownsOrder = true;
    let sessionScenario = 'new';
    let expiredUpdates = 0;
    let charge: {
      amount_cents: number;
      base_amount_cents?: number;
      processing_fee_cents?: number;
    } = { amount_cents: 100 };
    let sessionForm: URLSearchParams | null = null;
    const orderId = '11111111-1111-4111-8111-111111111111';
    for (const [key, value] of Object.entries({
      SUPABASE_URL: 'https://test.supabase.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      STRIPE_SECRET_KEY: 'sk_test_local_fixture',
      APP_URL: 'https://www.formapoint.online/',
    }))
      Deno.env.set(key, value);
    Deno.serve = ((fn: (req: Request) => Promise<Response>) => {
      handler = fn;
      return {};
    }) as unknown as typeof Deno.serve;
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init),
        url = new URL(req.url);
      const json = (data: unknown) =>
        new Response(JSON.stringify(data), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (url.pathname === '/rest/v1/rpc/fp_auth_security_status') return json({ allowed:true,requires_mfa:false,needs_profile:false });
      if (url.pathname === '/auth/v1/user')
        return json({
          id: orderId,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'test@example.invalid',
        });
      if (url.pathname === '/rest/v1/orders')
        return json(
          ownsOrder
            ? { payment_method: checkoutMethod, payment_model: 'full', title: 'Narudžba' }
            : [],
        );
      if (url.pathname === '/rest/v1/order_items')
        return json([{ name: 'Završni rad - izrada', quantity: 1 }]);
      if (url.pathname === '/rest/v1/rpc/rate_limit') return json(null);
      if (url.pathname === '/rest/v1/rpc/reserve_checkout_payment') {
        reservations++;
        return json({
          id:
            sessionScenario === 'expired' && reservations === 1
              ? '33333333-3333-4333-8333-333333333333'
              : '22222222-2222-4222-8222-222222222222',
          ...charge,
          installment: 1,
          provider_session_id:
            sessionScenario === 'expired' && reservations === 1
              ? 'cs_expired_fixture'
              : sessionScenario === 'complete'
                ? 'cs_complete_fixture'
                : null,
          created_at: new Date().toISOString(),
        });
      }
      if (url.hostname === 'api.stripe.com' && url.pathname === '/v1/checkout/sessions') {
        sessionForm = new URLSearchParams(await req.text());
        return json({
          id: 'cs_test_fixture',
          object: 'checkout.session',
          url: 'https://checkout.stripe.com/c/pay/cs_test_fixture',
        });
      }
      if (url.hostname === 'api.stripe.com' && url.pathname.startsWith('/v1/checkout/sessions/'))
        return json({
          id: url.pathname.endsWith('cs_expired_fixture')
            ? 'cs_expired_fixture'
            : 'cs_complete_fixture',
          object: 'checkout.session',
          status: sessionScenario === 'expired' ? 'expired' : 'complete',
          payment_status: sessionScenario === 'expired' ? 'unpaid' : 'paid',
        });
      if (url.pathname === '/rest/v1/payments' && req.method === 'PATCH') {
        if ((await req.json()).status === 'expired') expiredUpdates++;
        return json(null);
      }
      throw new Error(`Unexpected test endpoint ${url.pathname}`);
    };
    try {
      await import('../checkout/index.ts');
      await t.step('PayPal otvara isključivo PayPal metodu, kartica ostaje kartica', async () => {
        for (const method of ['paypal', 'card']) {
          checkoutMethod = method;
          const response = await handler!(
            new Request('https://test.supabase.invalid/functions/v1/checkout', {
              method: 'POST',
              headers: {
                authorization: 'Bearer fixture',
                origin: 'https://www.formapoint.online',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ order_id: orderId }),
            }),
          );
          assert.equal(response.status, 200);
          assert.equal(sessionForm!.get('payment_method_types[0]'), method);
          assert.equal(
            sessionForm!.get('payment_intent_data[description]'),
            'Završni rad - izrada',
          );
          assert.equal(
            sessionForm!.get('line_items[0][price_data][product_data][name]')!,
            'Završni rad - izrada',
          );
        }
        checkoutMethod = 'card';
        reservations = 0;
      });

      await t.step(
        'Stripe odvojeno prikazuje uslugu i trošak te odbija neusklađen plan',
        async () => {
          const request = () =>
            new Request('https://test.invalid/checkout', {
              method: 'POST',
              headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
              body: JSON.stringify({ order_id: orderId, amount_cents: 1, processing_fee_cents: 0 }),
            });
          charge = { amount_cents: 3071, base_amount_cents: 3000, processing_fee_cents: 71 };
          assert.equal((await handler(request())).status, 200);
          assert.equal(sessionForm!.get('line_items[0][price_data][unit_amount]'), '3000');
          assert.equal(sessionForm!.get('line_items[1][price_data][unit_amount]'), '71');
          assert.equal(
            sessionForm!.get('line_items[1][price_data][product_data][name]'),
            'Trošak obrade plaćanja',
          );
          sessionForm = null;
          charge = { amount_cents: 3072, base_amount_cents: 3000, processing_fee_cents: 71 };
          assert.equal((await handler(request())).status, 400);
          assert.equal(sessionForm, null);
          charge = { amount_cents: 100 };
          reservations = 0;
        },
      );

      await t.step(
        'tuđi račun dobiva jasnu poruku prije rezervacije, a istek sesije se sigurno obnavlja',
        async () => {
          const request = () =>
            new Request('https://test.invalid/checkout', {
              method: 'POST',
              headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json' },
              body: JSON.stringify({ order_id: orderId }),
            });
          ownsOrder = false;
          const denied = await handler(request());
          assert.equal(denied.status, 403);
          assert.equal((await denied.json()).code, 'checkout_not_owner');
          assert.equal(reservations, 0);
          ownsOrder = true;
          sessionScenario = 'expired';
          assert.equal((await handler(request())).status, 200);
          assert.equal(reservations, 2);
          assert.equal(expiredUpdates, 1);
          reservations = 0;
          sessionForm = null;
          sessionScenario = 'complete';
          const processing = await handler(request());
          assert.equal(processing.status, 409);
          assert.equal((await processing.json()).code, 'checkout_processing');
          assert.equal(reservations, 1);
          assert.equal(sessionForm, null);
          sessionScenario = 'new';
          reservations = 0;
        },
      );

      await t.step('OPTIONS dopušta obje stvarne domene i ne pokreće naplatu', async () => {
        for (const origin of ['https://www.formapoint.online', 'https://formapoint.online']) {
          const response = await handler(
            new Request('https://test.invalid/checkout', {
              method: 'OPTIONS',
              headers: { Origin: origin },
            }),
          );
          assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
          assert.equal(response.status, 200);
        }
        assert.equal(reservations, 0);
      });
      await t.step('uspješan zahtjev ima ispravnu povratnu adresu i iznos', async () => {
        const response = await handler(
          new Request('https://test.invalid/checkout', {
            method: 'POST',
            headers: {
              Authorization: 'Bearer test-token',
              Origin: 'https://formapoint.online',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ order_id: orderId }),
          }),
        );
        assert.equal(response.status, 200);
        assert.equal(
          response.headers.get('Access-Control-Allow-Origin'),
          'https://formapoint.online',
        );
        assert.deepEqual(await response.json(), {
          url: 'https://checkout.stripe.com/c/pay/cs_test_fixture',
        });
        assert.equal(reservations, 1);
        assert.ok(sessionForm);
        assert.equal(
          sessionForm!.get('success_url'),
          `https://www.formapoint.online/app/narudzbe/${orderId}?uplata=obrada`,
        );
        assert.equal(sessionForm!.get('line_items[0][price_data][unit_amount]'), '100');
      });
      await t.step('neispravan APP_URL ne rezervira novu uplatu', async () => {
        Deno.env.set('APP_URL', 'https://www.formapoint.online/neispravna-putanja');
        const response = await handler(
          new Request('https://test.invalid/checkout', {
            method: 'POST',
            headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
            body: JSON.stringify({ order_id: orderId }),
          }),
        );
        assert.equal(response.status, 400);
        assert.equal(reservations, 1);
      });
    } finally {
      Deno.serve = originalServe;
      globalThis.fetch = originalFetch;
    }
  },
);
