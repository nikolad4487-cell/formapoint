-- FormaPoint, projekt heseilggogbtmqeuwlku. Nije za AdmiNova bazu.
-- Pokrenite CIJELU skriptu, objavite admin-tools i portfolio-download.
-- Povijesni DB/bucket strop: 1 GB. Efektivni globalni i aplikacijski limit: 50 MiB.
BEGIN;
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY,statements text[],name text);
DO $portfolio_migration$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='202612070029') THEN
 EXECUTE '-- Portfolio accepts any file format. Keep the existing private bucket and 20 MiB limit.
do $$ begin
 if not exists(select 1 from storage.buckets where id=''portfolio-files'') then
  raise exception ''Nedostaje postojece FormaPoint portfolio spremiste. Pokrenite u FormaPoint bazi.'';
 end if;
 update storage.buckets set public=false,file_size_limit=20971520,allowed_mime_types=null where id=''portfolio-files'';
end $$;
';
 INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('202612070029','portfolio_any_file_type',ARRAY['-- Portfolio accepts any file format. Keep the existing private bucket and 20 MiB limit.
do $$ begin
 if not exists(select 1 from storage.buckets where id=''portfolio-files'') then
  raise exception ''Nedostaje postojece FormaPoint portfolio spremiste. Pokrenite u FormaPoint bazi.'';
 end if;
 update storage.buckets set public=false,file_size_limit=20971520,allowed_mime_types=null where id=''portfolio-files'';
end $$;
']);
 END IF;
END $portfolio_migration$;
DO $portfolio_migration$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='202612070030') THEN
 EXECUTE '-- Files bypass Edge memory through object-scoped signed TUS uploads.
do $$begin
 if not exists(select 1 from storage.buckets where id=''portfolio-files'') then raise exception ''FormaPoint portfolio bucket required'';end if;
 update storage.buckets set public=false,file_size_limit=1073741824,allowed_mime_types=null where id=''portfolio-files'';
end$$;
create table public.portfolio_uploads(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users on delete cascade,
 path text not null unique,title text not null check(length(title) between 3 and 150),description text not null check(length(description) between 10 and 10000),
 expected_size bigint not null check(expected_size between 1 and 1073741824),
 status text not null default ''pending'' check(status in(''pending'',''completed'',''cancelled'')),
 portfolio_id uuid references public.portfolio_items on delete cascade,expires_at timestamptz not null default now()+interval ''2 hours'',created_at timestamptz not null default now(),cleaned_at timestamptz,
 check((status=''completed'')=(portfolio_id is not null))
);
alter table public.portfolio_uploads enable row level security;
revoke all on public.portfolio_uploads from public,anon,authenticated;
grant all on public.portfolio_uploads to service_role;
create index portfolio_pending_by_owner on public.portfolio_uploads(user_id,status,expires_at);
create function public.begin_portfolio_upload(p_user uuid,p_title text,p_description text,p_extension text,p_size bigint) returns public.portfolio_uploads language plpgsql security definer set search_path=pg_catalog,public as $$
declare result public.portfolio_uploads;
begin
 perform pg_advisory_xact_lock(hashtextextended(''portfolio.upload:''||p_user::text,0));
 if not exists(select 1 from public.user_roles where user_id=p_user and role=''ADMIN'') then raise exception ''Administrator required'';end if;
 if p_extension is null or p_extension!~''^(\.[a-z0-9]{1,16})?$'' then raise exception ''Invalid extension'';end if;
 if (select count(*) from public.portfolio_uploads where user_id=p_user and status=''pending'' and expires_at>now())>=3 then raise exception ''Too many pending uploads'';end if;
 insert into public.portfolio_uploads(user_id,path,title,description,expected_size) values(p_user,gen_random_uuid()::text||p_extension,trim(p_title),trim(p_description),p_size) returning * into result;
 return result;
end$$;
create function public.complete_portfolio_upload(p_id uuid,p_user uuid,p_size bigint) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.portfolio_uploads;result uuid;
begin
 select * into item from public.portfolio_uploads where id=p_id and user_id=p_user for update;
 if not found or not exists(select 1 from public.user_roles where user_id=p_user and role=''ADMIN'') then raise exception ''Upload unavailable'';end if;
 if item.status=''completed'' then return item.portfolio_id;end if;
 if item.status<>''pending'' or item.expires_at<=clock_timestamp() or p_size is null or p_size<>item.expected_size then raise exception ''Upload not complete'';end if;
 insert into public.portfolio_items(title,description,file_path,scan_status,publication_rights,published) values(item.title,item.description,item.path,''quarantined'',false,false) returning id into result;
 update public.portfolio_uploads set status=''completed'',portfolio_id=result where id=item.id;
 insert into public.audit_logs(actor_id,action,entity_id,details) values(p_user,''portfolio.upload.completed'',result::text,''{}'');
 return result;
end$$;
create function public.cancel_portfolio_upload(p_id uuid,p_user uuid) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.portfolio_uploads;
begin
 select * into item from public.portfolio_uploads where id=p_id and user_id=p_user for update;
 if not found or item.status=''completed'' then return null;end if;
 update public.portfolio_uploads set status=''cancelled'' where id=item.id;
 return item.path;
end$$;
revoke all on function public.begin_portfolio_upload(uuid,text,text,text,bigint),public.complete_portfolio_upload(uuid,uuid,bigint),public.cancel_portfolio_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.begin_portfolio_upload(uuid,text,text,text,bigint),public.complete_portfolio_upload(uuid,uuid,bigint),public.cancel_portfolio_upload(uuid,uuid) to service_role;
NOTIFY pgrst,''reload schema'';
';
 INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('202612070030','portfolio_resumable_1gb',ARRAY['-- Files bypass Edge memory through object-scoped signed TUS uploads.
do $$begin
 if not exists(select 1 from storage.buckets where id=''portfolio-files'') then raise exception ''FormaPoint portfolio bucket required'';end if;
 update storage.buckets set public=false,file_size_limit=1073741824,allowed_mime_types=null where id=''portfolio-files'';
end$$;
create table public.portfolio_uploads(
 id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users on delete cascade,
 path text not null unique,title text not null check(length(title) between 3 and 150),description text not null check(length(description) between 10 and 10000),
 expected_size bigint not null check(expected_size between 1 and 1073741824),
 status text not null default ''pending'' check(status in(''pending'',''completed'',''cancelled'')),
 portfolio_id uuid references public.portfolio_items on delete cascade,expires_at timestamptz not null default now()+interval ''2 hours'',created_at timestamptz not null default now(),cleaned_at timestamptz,
 check((status=''completed'')=(portfolio_id is not null))
);
alter table public.portfolio_uploads enable row level security;
revoke all on public.portfolio_uploads from public,anon,authenticated;
grant all on public.portfolio_uploads to service_role;
create index portfolio_pending_by_owner on public.portfolio_uploads(user_id,status,expires_at);
create function public.begin_portfolio_upload(p_user uuid,p_title text,p_description text,p_extension text,p_size bigint) returns public.portfolio_uploads language plpgsql security definer set search_path=pg_catalog,public as $$
declare result public.portfolio_uploads;
begin
 perform pg_advisory_xact_lock(hashtextextended(''portfolio.upload:''||p_user::text,0));
 if not exists(select 1 from public.user_roles where user_id=p_user and role=''ADMIN'') then raise exception ''Administrator required'';end if;
 if p_extension is null or p_extension!~''^(\.[a-z0-9]{1,16})?$'' then raise exception ''Invalid extension'';end if;
 if (select count(*) from public.portfolio_uploads where user_id=p_user and status=''pending'' and expires_at>now())>=3 then raise exception ''Too many pending uploads'';end if;
 insert into public.portfolio_uploads(user_id,path,title,description,expected_size) values(p_user,gen_random_uuid()::text||p_extension,trim(p_title),trim(p_description),p_size) returning * into result;
 return result;
end$$;
create function public.complete_portfolio_upload(p_id uuid,p_user uuid,p_size bigint) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.portfolio_uploads;result uuid;
begin
 select * into item from public.portfolio_uploads where id=p_id and user_id=p_user for update;
 if not found or not exists(select 1 from public.user_roles where user_id=p_user and role=''ADMIN'') then raise exception ''Upload unavailable'';end if;
 if item.status=''completed'' then return item.portfolio_id;end if;
 if item.status<>''pending'' or item.expires_at<=clock_timestamp() or p_size is null or p_size<>item.expected_size then raise exception ''Upload not complete'';end if;
 insert into public.portfolio_items(title,description,file_path,scan_status,publication_rights,published) values(item.title,item.description,item.path,''quarantined'',false,false) returning id into result;
 update public.portfolio_uploads set status=''completed'',portfolio_id=result where id=item.id;
 insert into public.audit_logs(actor_id,action,entity_id,details) values(p_user,''portfolio.upload.completed'',result::text,''{}'');
 return result;
end$$;
create function public.cancel_portfolio_upload(p_id uuid,p_user uuid) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.portfolio_uploads;
begin
 select * into item from public.portfolio_uploads where id=p_id and user_id=p_user for update;
 if not found or item.status=''completed'' then return null;end if;
 update public.portfolio_uploads set status=''cancelled'' where id=item.id;
 return item.path;
end$$;
revoke all on function public.begin_portfolio_upload(uuid,text,text,text,bigint),public.complete_portfolio_upload(uuid,uuid,bigint),public.cancel_portfolio_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.begin_portfolio_upload(uuid,text,text,text,bigint),public.complete_portfolio_upload(uuid,uuid,bigint),public.cancel_portfolio_upload(uuid,uuid) to service_role;
NOTIFY pgrst,''reload schema'';
']);
 END IF;
END $portfolio_migration$;
COMMIT;
SELECT not public AS private_storage, file_size_limit=1073741824 AS limit_1_gb, allowed_mime_types IS NULL AS all_file_types, to_regclass('public.portfolio_uploads') IS NOT NULL AS resumable_ready FROM storage.buckets WHERE id='portfolio-files';
