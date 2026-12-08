import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const files = [
  '202612070029_portfolio_any_file_type.sql',
  '202612070030_portfolio_resumable_1gb.sql',
];
const quote = (value) => "'" + value.replaceAll("'", "''") + "'";
let sql = `-- FormaPoint, projekt heseilggogbtmqeuwlku. Nije za AdmiNova bazu.
-- Pokrenite CIJELU skriptu, objavite admin-tools i portfolio-download.
-- Povijesni DB/bucket strop: 1 GB. Efektivni globalni i aplikacijski limit: 50 MiB.
BEGIN;
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,statements text[],name text);
`;
for (const file of files) {
  const migration = readFileSync('supabase/migrations/' + file, 'utf8'),
    version = file.split('_')[0],
    name = file.slice(version.length + 1, -4);
  sql += `DO $portfolio_migration$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version=${quote(version)}) THEN
 EXECUTE ${quote(migration)};
 INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES(${quote(version)},${quote(name)},ARRAY[${quote(migration)}]);
 END IF;
END $portfolio_migration$;\n`;
}
sql += `COMMIT;
SELECT not public AS private_storage, file_size_limit=1073741824 AS limit_1_gb, allowed_mime_types IS NULL AS all_file_types, to_regclass('public.portfolio_uploads') IS NOT NULL AS resumable_ready FROM storage.buckets WHERE id='portfolio-files';\n`;
// Keep the original downloadable URL compatible; its generated bundle now includes both upgrades.
const target = 'public/migracije/' + files[0];
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== sql)
    throw Error('Pokrenite node scripts/build-portfolio-upgrade.mjs');
} else {
  mkdirSync('public/migracije', { recursive: true });
  writeFileSync(target, sql);
  console.log('Pripremljeno: ' + target);
}
