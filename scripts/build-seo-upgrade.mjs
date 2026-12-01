import { readFileSync, writeFileSync } from 'node:fs';
const file = '202612010027_seo_center.sql',
  source = readFileSync(`supabase/migrations/${file}`, 'utf8');
// Keep the migration source only once. A repeated copy in schema_migrations
// needlessly enlarged pastes and could be truncated by the dashboard/editor.
if (source.includes('$fp_seo_source$')) throw new Error('Neočekivan SQL razdjelnik.');
const sql = `-- FormaPoint SEO & GEO centar, ispravljena kratka instalacija 027.
-- Kopirajte cijelu datoteku, uključujući COMMIT i završni SELECT.
BEGIN;
DO $fp_seo_install$
BEGIN
 IF to_regclass('public.seo_pages') IS NULL THEN
  EXECUTE $fp_seo_source$
${source}
$fp_seo_source$;
 ELSIF to_regclass('public.seo_articles') IS NOT NULL
   AND to_regclass('public.seo_reviews') IS NOT NULL
   AND to_regclass('public.seo_redirects') IS NOT NULL
   AND to_regclass('public.seo_integrations') IS NOT NULL
   AND to_regclass('public.seo_observations') IS NOT NULL
   AND to_regclass('public.seo_indexnow_jobs') IS NOT NULL
   AND to_regprocedure('public.seo_public_data()') IS NOT NULL THEN
  RAISE NOTICE 'SEO nadogradnja 027 već postoji. Postojeći podaci ostaju sačuvani.';
 ELSE
  RAISE EXCEPTION 'SEO moduli su djelomično postavljeni. Potrebna je provjera prije nastavka; podaci nisu obrisani.';
 END IF;
END $fp_seo_install$;
INSERT INTO supabase_migrations.schema_migrations(version,name,statements)
VALUES('202612010027','seo_center',ARRAY['-- Izvor: supabase/migrations/202612010027_seo_center.sql; instalirano javnom SEO nadogradnjom 027.'])
ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT 'SEO nadogradnja 027 je spremna. Osvježite SEO & GEO centar u administraciji.' AS rezultat;
`;

const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-seo-upgrade.mjs');
} else writeFileSync(target, sql);
