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
  const order = await checked(
    db.from('orders').select('*').eq('id', body.order_id).eq('user_id', u.id).maybeSingle(),
  );
  if (!order)
    return json(
      req,
      {
        code: 'checkout_not_owner',
        error:
          'Narudžba nije povezana s računom iz kojeg pokušavate platiti. Otvorite je iz izvornog računa ili gostujuće kupnje, odnosno obratite se podršci.',
      },
      403,
    );
  if (body.action === 'refresh_legacy_processing') {
    const roles = await checked(
      db.from('user_roles').select('role').eq('user_id', u.id).eq('role', 'ADMIN'),
    );
    if (!roles?.length)
      return json(
        req,
        {
          code: 'checkout_admin_required',
          error: 'Ovaj obračun može promijeniti samo administrator i vlasnik narudžbe.',
        },
        403,
      );
    if (order.paid_cents !== 0 || order.status !== 'deposit_pending')
      return json(
        req,
        {
          code: 'checkout_reprice_blocked',
          error: 'Obračun je moguće promijeniti samo prije prve potvrđene uplate.',
        },
        409,
      );
    if (order.processing_policy != null)
      return json(req, {
        ok: true,
        repriced: true,
        already_applied: true,
        total: order.total_cents,
      });
    const settings = await checked(
      db
        .from('payment_processing_settings')
        .select('enabled,percent_bps,fixed_cents')
        .eq('id', true)
        .single(),
    );
    const base = order.base_total_cents ?? order.total_cents;
    const plan = await checked(
      db.rpc('processing_plan', {
        p_base: base,
        p_method: order.payment_method,
        p_model: order.payment_model,
        p_policy: settings,
      }),
    );
    if (!Number.isSafeInteger(body.expected_total) || body.expected_total !== plan.total)
      return json(
        req,
        {
          code: 'checkout_price_changed',
          error: 'Ukupni iznos je promijenjen. Pregledajte aktualni obračun i ponovno potvrdite.',
        },
        409,
      );
    const attempts = await checked(
      db
        .from('payments')
        .select('id,status,provider_session_id,provider_payment_id')
        .eq('order_id', body.order_id),
    );
    if (!attempts) throw new Error('Pokušaji naplate nisu dostupni za provjeru.');
    if (
      attempts.some((p: { status: string }) =>
        ['succeeded', 'refunded', 'partially_refunded'].includes(p.status),
      )
    )
      return json(
        req,
        {
          code: 'checkout_reprice_blocked',
          error: 'Narudžba već ima obrađenu uplatu i njezin se obračun ne mijenja ovim postupkom.',
        },
        409,
      );
    for (const p of attempts.filter((p: { status: string }) => p.status === 'pending')) {
      if (!p.provider_session_id)
        return json(
          req,
          {
            code: 'checkout_processing',
            error: 'Postoji nedovršen pokušaj naplate. Potrebna je provjera prije promjene iznosa.',
          },
          409,
        );
      let session = await provider.checkout.sessions.retrieve(p.provider_session_id);
      if (session.status === 'open' && session.payment_status !== 'paid')
        session = await provider.checkout.sessions.expire(session.id);
      if (session.status !== 'expired' || session.payment_status === 'paid')
        return json(
          req,
          {
            code: 'checkout_processing',
            error: 'Prethodna uplata se obrađuje ili je potvrđena. Iznos se ne mijenja.',
          },
          409,
        );
      await checked(
        db
          .from('payments')
          .update({ status: 'expired' })
          .eq('id', p.id)
          .eq('status', 'pending')
          .eq('provider_session_id', session.id),
      );
    }
    // A single update and the database installment trigger form one transaction.
    // The trigger refuses repricing if another checkout has reserved a new payment.
    const saved = await checked(
      db
        .from('orders')
        .update({
          base_total_cents: base,
          processing_fee_cents: plan.fee,
          total_cents: plan.total,
          processing_policy: settings,
        })
        .eq('id', body.order_id)
        .eq('user_id', u.id)
        .eq('paid_cents', 0)
        .eq('status', 'deposit_pending')
        .is('processing_policy', null)
        .select('id,total_cents')
        .maybeSingle(),
    );
    if (!saved)
      return json(
        req,
        {
          code: 'checkout_retry',
          error: 'Narudžba je u međuvremenu promijenjena. Osvježite je i provjerite iznos.',
        },
        409,
      );
    await checked(
      db.from('audit_logs').insert({
        actor_id: u.id,
        action: 'order.processing_adopted',
        entity_id: order.id,
        details: { old_total: order.total_cents, new_total: plan.total, base, fee: plan.fee },
      }),
    );
    return json(req, { ok: true, repriced: true, total: saved.total_cents });
  }
  let payment = await checked(
    db.rpc('reserve_checkout_payment', { p_order: body.order_id, p_user: u.id }),
  );
  for (let retries = 0; payment.provider_session_id; retries++) {
    if (retries >= 2)
      return json(
        req,
        {
          code: 'checkout_retry',
          error: 'Naplatu trenutačno nije moguće obnoviti. Pokušajte ponovno za trenutak.',
        },
        409,
      );
    const existing = await provider.checkout.sessions.retrieve(payment.provider_session_id);
    if (existing.status === 'open' && existing.url) return json(req, { url: existing.url });
    if (existing.status === 'expired' && existing.payment_status !== 'paid') {
      // Stripe je potvrdio istek: ovaj se pokušaj više ne može naplatiti.
      // Ne ovisimo o tome je li webhook za istek već stigao.
      await checked(
        db
          .from('payments')
          .update({ status: 'expired' })
          .eq('id', payment.id)
          .eq('status', 'pending')
          .eq('provider_session_id', existing.id),
      );
      payment = await checked(
        db.rpc('reserve_checkout_payment', { p_order: body.order_id, p_user: u.id }),
      );
      continue;
    }
    return json(
      req,
      {
        code: 'checkout_processing',
        error:
          'Uplata se obrađuje. Pričekajte potvrdu i osvježite narudžbu; nemojte ponovno uplaćivati.',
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
