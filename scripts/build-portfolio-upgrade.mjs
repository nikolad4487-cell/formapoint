import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const file = '202612070029_portfolio_any_file_type.sql';
const migration = readFileSync('supabase/migrations/' + file, 'utf8');
const sql = `-- FormaPoint, projekt heseilggogbtmqeuwlku. Nije za AdmiNova bazu.
-- Pokrenite CIJELU skriptu. Potom objavite admin-tools i portfolio-download funkcije.
BEGIN;
${migration}
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,statements text[],name text);
INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('202612070029','portfolio_any_file_type',ARRAY[$portfolio_source$${migration}$portfolio_source$]) ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT not public AS private_storage, file_size_limit=20971520 AS limit_20_mib, allowed_mime_types IS NULL AS all_file_types FROM storage.buckets WHERE id='portfolio-files';
`;
const target = 'public/migracije/' + file;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw Error('Pokrenite node scripts/build-portfolio-upgrade.mjs');
} else {
  mkdirSync('public/migracije', { recursive: true });
  writeFileSync(target, sql);
  console.log('Pripremljeno: ' + target);
}
