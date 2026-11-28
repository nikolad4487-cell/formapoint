import { readFileSync, writeFileSync } from 'node:fs';
const file = '202611280026_final_payment_deadline.sql',
  source = readFileSync(`supabase/migrations/${file}`, 'utf8');
const sql = `-- FormaPoint: rok druge uplate od predaje rada, uz pomak na sljedeći radni dan.
-- Pokrenuti nakon 025. Postojeći datumi dospijeća ne mijenjaju se.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 025.';END IF;END$guard$;
${source}
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280026','final_payment_deadline',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Rok druge uplate spreman: od datuma predaje rada do kraja dana dospijeća, uz pomak za neradne dane.'AS rezultat;
`;
const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-final-payment-deadline-upgrade.mjs');
} else writeFileSync(target, sql);
