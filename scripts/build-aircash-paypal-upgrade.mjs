import { readFileSync, writeFileSync } from 'node:fs';
const file = '202611280022_aircash_paypal.sql';
const sourcePath = `supabase/migrations/${file}`;
const original = readFileSync(sourcePath, 'utf8');
const checkoutSource = readFileSync(
  'supabase/migrations/202611120019_service_packages.sql',
  'utf8',
);
const cartSource = readFileSync('supabase/migrations/202610250010_cart_checkout.sql', 'utf8');
function extract(sql, name) {
  const start = sql.search(new RegExp(`create (?:or replace )?function public\\.${name}\\(`));
  if (start < 0) throw Error(`Missing function: ${name}`);
  return sql
    .slice(start, sql.indexOf('end$$;', start) + 7)
    .replace(/^create function/, 'create or replace function');
}
let checkout = extract(checkoutSource, 'checkout_cart_order')
  .replace('public.checkout_cart_order(', 'public.checkout_cart_order_before_scheduled_prices(')
  .replace("'apple_pay','bank')", "'apple_pay','bank','aircash','paypal')")
  .replace(
    "p_method in('google_pay','apple_pay')",
    "p_method in('google_pay','apple_pay','paypal')",
  )
  .replace("if p_method='bank'then", "if p_method in('bank','aircash')then")
  .replace(
    'checkout_request_id,bank_instructions)',
    'checkout_request_id,bank_instructions,aircash_instructions)',
  )
  .replace(
    "'bank',b.bank_name)end)returning",
    "'bank',b.bank_name)end,case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end)returning",
  );
let confirm = extract(cartSource, 'confirm_bank_payment')
  .replaceAll('confirm_bank_payment', 'confirm_aircash_payment')
  .replaceAll("'bank'", "'aircash'")
  .replaceAll("'bank:'", "'aircash:'")
  .replaceAll('bank_payment.confirmed', 'aircash_payment.confirmed')
  .replaceAll('IBAN', 'Aircash')
  .replaceAll('bankovne', 'Aircash')
  .replaceAll('bankovnog izvoda', 'Aircash evidencije transakcija')
  .replaceAll('bankovna', 'Aircash');
let reserve = extract(cartSource, 'reserve_payment')
  .replace("o.payment_method='bank'", "o.payment_method in('bank','aircash')")
  .replace('Za ovu narudžbu odabrana je IBAN uplata', 'Za ovu narudžbu odabrana je ručna uplata');
// PayPal availability must also be enforced when reopening an existing order.
reserve = reserve.replace(
  'if o.status not in',
  "if o.payment_method='paypal'and not coalesce((public.checkout_options()->>'paypal')::boolean,false)then raise exception 'PayPal nije aktiviran';end if;if o.status not in",
);
// reserve_payment is service-only; checkout_options requires an authenticated JWT subject.
reserve = reserve.replace(
  "not coalesce((public.checkout_options()->>'paypal')::boolean,false)",
  "not exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified)",
);
let choose = extract(cartSource, 'choose_order_payment')
  .replace("'google_pay','apple_pay')", "'google_pay','apple_pay','aircash','paypal')")
  .replace(
    "p_method in('google_pay','apple_pay')",
    "p_method in('google_pay','apple_pay','paypal')",
  )
  .replace("if p_method='bank'then", "if p_method in('bank','aircash')then")
  .replace(
    "'bank',b.bank_name)end where",
    "'bank',b.bank_name)end,aircash_instructions=case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end where",
  );
// The broad method-list replacement above must not allow split PayPal or disallow split Aircash.
choose = choose.replace(
  "o.payment_model='split'and p_method in('google_pay','apple_pay','aircash','paypal')",
  "o.payment_model='split'and p_method in('google_pay','apple_pay','paypal')",
);
reserve = reserve.replace('public.reserve_payment(', 'public.reserve_checkout_payment(');
const legacyReserve = `create or replace function public.reserve_payment(p_order uuid,p_user uuid)returns public.payments language plpgsql security definer set search_path=public as $$begin
 if exists(select 1 from public.orders where id=p_order and user_id=p_user and payment_method='paypal')then raise exception 'PayPal zahtijeva novu funkciju checkout. Objavite nadogradnju naplate.';end if;
 return public.reserve_checkout_payment(p_order,p_user);
end$$;`;
const functions = `-- BEGIN PAYMENT ADAPTERS\n${checkout}\n${confirm}\n${reserve}\n${legacyReserve}\n${choose}
revoke all on function public.checkout_cart_order_before_scheduled_prices(uuid,text,text,timestamptz,text,text,jsonb,text),public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)from public,anon,authenticated;
grant execute on function public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)to service_role;
revoke all on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)from public,anon;
grant execute on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)to authenticated;
-- END PAYMENT ADAPTERS`;
const source = original.replace(
  /-- BEGIN PAYMENT ADAPTERS[\s\S]*?-- END PAYMENT ADAPTERS/,
  () => functions,
);
const sql = `-- FormaPoint 022: Aircash i PayPal. Nakon nadogradnje 020; kompatibilno s 021.\nBEGIN;
DO $guard$BEGIN IF to_regprocedure('public.checkout_cart_order_before_scheduled_prices(uuid,text,text,timestamp with time zone,text,text,jsonb,text)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 020.';END IF;END$guard$;
${source}
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280022','aircash_paypal',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT code,name,provider,enabled FROM public.payment_methods WHERE code IN('aircash','paypal');
`;
const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (original !== source || readFileSync(target, 'utf8') !== sql)
    throw Error('Pokrenite node scripts/build-aircash-paypal-upgrade.mjs');
} else {
  writeFileSync(sourcePath, source);
  writeFileSync(target, sql);
}
