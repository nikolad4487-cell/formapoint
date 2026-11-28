import { paymentDescription } from '../_shared/payment-description.ts';
import { normalizeAppUrl } from '../_shared/app-url.ts';
import { admin, checked, env, json, serve, user, uuid } from '../_shared/http.ts';
import { stripe } from '../_shared/stripe.ts';
serve(async (req) => {
  const u = await user(req);
  const body = await req.json();
  if (!uuid(body.order_id)) throw new Error('Neispravna narudžba');
  // Validate provider configuration before reserving a payment attempt.
  const app = normalizeAppUrl(env('APP_URL'));
  const provider = stripe();
  const db = admin();
  await checked(db.rpc('rate_limit', { k: `checkout:${u.id}`, max_hits: 20, seconds: 60 }));
  const payment = await checked(
    db.rpc('reserve_checkout_payment', { p_order: body.order_id, p_user: u.id }),
  );
  const order = await checked(
    db
      .from('orders')
      .select('payment_method,payment_model,title')
      .eq('id', body.order_id)
      .eq('user_id', u.id)
      .single(),
  );
  if (!order) throw new Error('Narudžba nije dostupna za plaćanje');
  if (payment.provider_session_id) {
    const existing = await provider.checkout.sessions.retrieve(payment.provider_session_id);
    if (existing.status === 'open' && existing.url) return json(req, { url: existing.url });
    return json(
      req,
      {
        error:
          'Plaćanje se obrađuje ili je sesija istekla. Osvježite narudžbu nakon potvrde pružatelja.',
      },
      409,
    );
  }
  const items = await checked(
    db
      .from('order_items')
      .select('name,variant_name,quantity')
      .eq('order_id', body.order_id)
      .order('name'),
  );
  const description = paymentDescription(items || [], order.title);
  const baseAmount = payment.base_amount_cents ?? payment.amount_cents;
  const processingFee = payment.processing_fee_cents ?? 0;
  if (
    !Number.isSafeInteger(baseAmount) ||
    !Number.isSafeInteger(processingFee) ||
    baseAmount < 1 ||
    processingFee < 0 ||
    baseAmount + processingFee !== payment.amount_cents
  )
    throw new Error('Iznos naplate ne odgovara spremljenom planu plaćanja.');
  const session = await provider.checkout.sessions.create(
    {
      mode: 'payment',
      payment_method_types: order.payment_method === 'paypal' ? ['paypal'] : ['card'],
      client_reference_id: payment.id,
      metadata: { payment_id: payment.id },
      payment_intent_data: {
        description: Array.from(description).slice(0, 1000).join(''),
        metadata: { payment_id: payment.id },
      },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'eur',
            unit_amount: baseAmount,
            product_data: {
              name: Array.from(description).slice(0, 240).join(''),
            },
          },
        },
        ...(processingFee > 0
          ? [
              {
                quantity: 1,
                price_data: {
                  currency: 'eur',
                  unit_amount: processingFee,
                  product_data: { name: 'Trošak obrade plaćanja' },
                },
              },
            ]
          : []),
      ],
      success_url: `${app}/app/narudzbe/${body.order_id}?uplata=obrada`,
      cancel_url: `${app}/app/narudzbe/${body.order_id}`,
      expires_at: Math.floor(new Date(payment.created_at).getTime() / 1000) + 3600,
    },
    { idempotencyKey: `checkout-${payment.id}` },
  );
  await checked(
    db.from('payments').update({ provider_session_id: session.id }).eq('id', payment.id),
  );
  return json(req, { url: session.url });
});
