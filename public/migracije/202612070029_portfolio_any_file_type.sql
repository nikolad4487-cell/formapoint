-- FormaPoint, projekt heseilggogbtmqeuwlku. Nije za AdmiNova bazu.
-- Pokrenite CIJELU skriptu. Potom objavite admin-tools i portfolio-download funkcije.
BEGIN;
-- Portfolio accepts any file format. Keep the existing private bucket and 20 MiB limit.
do $$ begin
 if not exists(select 1 from storage.buckets where id='portfolio-files') then
  raise exception 'Nedostaje postojece FormaPoint portfolio spremiste. Pokrenite u FormaPoint bazi.';
 end if;
 update storage.buckets set public=false,file_size_limit=20971520,allowed_mime_types=null where id='portfolio-files';
end $$;

CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,statements text[],name text);
INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('202612070029','portfolio_any_file_type',ARRAY[$portfolio_source$-- Portfolio accepts any file format. Keep the existing private bucket and 20 MiB limit.
do $$ begin
 if not exists(select 1 from storage.buckets where id='portfolio-files') then
  raise exception 'Nedostaje postojece FormaPoint portfolio spremiste. Pokrenite u FormaPoint bazi.';
 end if;
 update storage.buckets set public=false,file_size_limit=20971520,allowed_mime_types=null where id='portfolio-files';
end $$;
$portfolio_source$]) ON CONFLICT(version) DO NOTHING;
COMMIT;
SELECT not public AS private_storage, file_size_limit=20971520 AS limit_20_mib, allowed_mime_types IS NULL AS all_file_types FROM storage.buckets WHERE id='portfolio-files';
