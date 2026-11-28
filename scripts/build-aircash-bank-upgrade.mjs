import { readFileSync, writeFileSync } from 'node:fs';
const file = '202611280023_aircash_bank_barcode.sql';
const target = `public/migracije/${file}`;
const sourcePath = `supabase/migrations/${file}`;
const original = readFileSync(sourcePath, 'utf8');
const old = readFileSync('supabase/migrations/202611280022_aircash_paypal.sql', 'utf8');
function fn(name) {
  const start = old.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw Error(`Missing ${name}`);
  const end = old.indexOf('end$$;', start);
  return old.slice(start, end + 6);
}
const snapshot =
  "'recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions";
const extended =
  snapshot +
  ",'iban',b.aircash_iban,'model',b.aircash_model,'reference',b.aircash_reference,'bank_recipient',coalesce(nullif(trim(b.aircash_bank_recipient),''),b.aircash_recipient),'barcode_path',b.aircash_barcode_path";
const ready =
  "length(trim(coalesce(aircash_recipient,'')))between 2 and 200 and coalesce(aircash_phone,'')~'^\\+?[0-9 ()/-]{7,40}$'";
let sync = fn('sync_aircash_method')
  .replace(
    `exists(select 1 from public.business_settings where id=true and ${ready})`,
    'public.aircash_details_ready()',
  )
  .replace(
    'Najprije spremite Aircash primatelja i broj telefona',
    'Najprije spremite primatelja i Aircash telefon ili potpune podatke za IBAN uplatu',
  );
if (sync === fn('sync_aircash_method')) throw Error('Aircash guard was not updated');
let options = fn('checkout_options');
const current =
  "length(trim(coalesce(b.aircash_recipient,'')))between 2 and 200 and coalesce(b.aircash_phone,'')~'^\\+?[0-9 ()/-]{7,40}$'";
if (!options.includes(current)) throw Error('Aircash options shape changed');
options = options.replace(current, 'public.aircash_details_ready()');
const checkout = fn('checkout_cart_order_before_scheduled_prices').replace(snapshot, extended);
const choose = fn('choose_order_payment').replace(snapshot, extended);
if (!checkout.includes(extended) || !choose.includes(extended))
  throw Error('Snapshot shape changed');
const adapters = `-- BEGIN TRANSFER ADAPTERS\n${sync}\n${options}\n${checkout}\n${choose}\n-- END TRANSFER ADAPTERS`;
const source = original.replace(
  /-- BEGIN TRANSFER ADAPTERS[\s\S]*?-- END TRANSFER ADAPTERS/,
  () => adapters,
);
const sql = `-- FormaPoint 023: Aircash IBAN, model, obavezni poziv na broj i barkod. Nakon 022.\nBEGIN;
DO $guard$BEGIN IF to_regprocedure('public.configure_aircash_method(boolean)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 022.';END IF;END$guard$;
${source}
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280023','aircash_bank_barcode',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Aircash IBAN i privatni barkod su dostupni u postavkama.'AS rezultat;
`;
if (process.argv.includes('--check')) {
  if (original !== source || readFileSync(target, 'utf8') !== sql)
    throw Error('Pokrenite node scripts/build-aircash-bank-upgrade.mjs');
} else {
  writeFileSync(sourcePath, source);
  writeFileSync(target, sql);
}
