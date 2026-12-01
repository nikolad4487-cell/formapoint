import { readFileSync, writeFileSync } from 'node:fs';
const file = '202612010027_seo_center.sql',
  source = readFileSync(`supabase/migrations/${file}`, 'utf8');
const sql = `-- FormaPoint SEO & GEO centar. Pokrenuti nakon osnovne administracije (006).\nBEGIN;\nDO $guard$BEGIN IF to_regclass('public.seo_pages') IS NOT NULL THEN RAISE EXCEPTION 'Nadogradnja 027 već je primijenjena; nije je potrebno ponavljati.'; END IF; END$guard$;\n${source}\nINSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202612010027','seo_center',ARRAY[$source$${source}$source$])ON CONFLICT(version)DO NOTHING;\nCOMMIT;\n`;
const target = `public/migracije/${file}`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw new Error('Pokrenite node scripts/build-seo-upgrade.mjs');
} else writeFileSync(target, sql);
