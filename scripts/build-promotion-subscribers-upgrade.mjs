import { readFileSync, writeFileSync } from 'node:fs';
const file = '202612010028_promotion_new_subscribers.sql',
  source = readFileSync('supabase/migrations/' + file, 'utf8');
if (source.includes('$fp_source$')) throw new Error('Neočekivan razdjelnik SQL izvora.');
const sql = `-- FormaPoint 028: novi korisnici dobivaju kod za aktivnu opću promociju.
-- Postojeće isporuke ne šalju se ponovno. Za ovaj ispravak nije potreban deploy Edge funkcija.
BEGIN;
DO $fp_install$BEGIN
 IF to_regprocedure('public.promotion_new_subscribers_ready()') IS NULL THEN
  IF to_regprocedure('public.claim_promotions(uuid,integer)')IS NULL OR to_regprocedure('public.promotion_schedule_ready()')IS NULL THEN RAISE EXCEPTION 'Najprije primijenite nadogradnje promocija 014 i 015.';END IF;
  EXECUTE $fp_source$
${source}
$fp_source$;
  -- Izričito zatražena postojeća božićna promocija. Druge stare kampanje zadržavaju publiku.
  UPDATE public.promotion_campaigns SET include_new_subscribers=true
  WHERE id='6db87ed4-38df-4dee-8fe6-af4d9b5db44e' AND occasion='christmas' AND expires_at>now();
 ELSE
  RAISE NOTICE 'Nadogradnja 028 već postoji; postojeće postavke i isporuke ostaju sačuvane.';
 END IF;
END $fp_install$;
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
VALUES('202612010028','promotion_new_subscribers',ARRAY['-- Izvor: supabase/migrations/202612010028_promotion_new_subscribers.sql.'])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Aktivne promocije spremne su za nove korisnike s uključenim newsletterom.' AS rezultat;
`;
const target = 'public/migracije/' + file;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-promotion-subscribers-upgrade.mjs');
} else writeFileSync(target, sql);
