import { readFileSync, writeFileSync } from 'node:fs';
const file = '202611280025_payment_processing.sql',
  source = readFileSync(`supabase/migrations/${file}`, 'utf8');
const sql = `-- FormaPoint: troškovi obrade plaćanja. Pokrenuti nakon nadogradnje 024.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.registration_profile_ready()')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 024.';END IF;END$guard$;
${source}
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280025','payment_processing',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Obračun troškova plaćanja spreman. Postojeće narudžbe i cjenik ostaju sačuvani.'AS rezultat;
`;
const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-processing-upgrade.mjs');
} else writeFileSync(target, sql);
