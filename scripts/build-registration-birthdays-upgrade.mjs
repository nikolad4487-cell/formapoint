import { readFileSync, writeFileSync } from 'node:fs';
const file = '202611280024_registration_birthdays.sql';
const source = readFileSync(`supabase/migrations/${file}`, 'utf8');
const sql = `-- FormaPoint: registracija s datumom rođenja i rođendanske čestitke s navršenim godinama.
-- Pokrenuti nakon 023. Postojeće promocije, kodovi i privole ne mijenjaju se.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.aircash_details_ready()')IS NULL OR to_regprocedure('public.enqueue_birthday_promotions()')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnje do 023.';END IF;END$guard$;
${source}
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280024','registration_birthdays',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Registracija i rođendanske čestitke s godinama spremne.'AS rezultat;
`;
const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-registration-birthdays-upgrade.mjs');
} else writeFileSync(target, sql);
