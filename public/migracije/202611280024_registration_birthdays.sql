-- FormaPoint: registracija s datumom rođenja i rođendanske čestitke s navršenim godinama.
-- Pokrenuti nakon 023. Postojeće promocije, kodovi i privole ne mijenjaju se.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.aircash_details_ready()')IS NULL OR to_regprocedure('public.enqueue_birthday_promotions()')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnje do 023.';END IF;END$guard$;
-- Novi računi unose puni datum; postojeći profili i njihove odjave ostaju sačuvani.
alter table public.profiles add column if not exists birthday_year smallint;
alter table public.promotion_deliveries add column if not exists birthday_age smallint;
grant update(birthday_year) on public.profiles to authenticated;
do $$begin
 if not exists(select 1 from pg_constraint where conname='promotion_birthday_age_valid' and conrelid='public.promotion_deliveries'::regclass)then
  alter table public.promotion_deliveries add constraint promotion_birthday_age_valid check(birthday_age between 0 and 150);
 end if;
end$$;
create or replace function public.valid_full_birthday(p_day integer,p_month integer,p_year integer)returns boolean language plpgsql stable set search_path=public as $$
begin
 if p_day is null or p_month is null or p_year is null or p_year<1900 then return false;end if;
 return make_date(p_year,p_month,p_day)<=(now()at time zone'Europe/Zagreb')::date;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end$$;
revoke all on function public.valid_full_birthday(integer,integer,integer)from public,anon,authenticated;
create or replace function public.profile_birthday_guard()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.birthday_year is not null and not public.valid_full_birthday(new.birthday_day,new.birthday_month,new.birthday_year)then raise exception 'Unesite valjan dan, mjesec i godinu rođenja; datum ne smije biti u budućnosti.';end if;
 return new;
end$$;
revoke all on function public.profile_birthday_guard()from public,anon,authenticated;
drop trigger if exists profile_full_birthday on public.profiles;
create trigger profile_full_birthday before insert or update of birthday_day,birthday_month,birthday_year on public.profiles for each row execute function public.profile_birthday_guard();

create or replace function public.on_signup()returns trigger language plpgsql security definer set search_path=public as $$
declare d integer;m integer;y integer;guest boolean:=coalesce(new.is_anonymous,false);begin
 if not guest then
  d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer;m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer;y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
  if not public.valid_full_birthday(d,m,y)then raise exception 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.';end if;
 end if;
 insert into public.profiles(id,first_name,last_name,phone,marketing_consent,terms_accepted_at,birthday_day,birthday_month,birthday_year)
 values(new.id,left(coalesce(new.raw_user_meta_data->>'first_name',''),150),left(coalesce(new.raw_user_meta_data->>'last_name',''),150),left(new.raw_user_meta_data->>'phone',40),case when guest then false else coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true)end,now(),d,m,y);
 insert into public.user_roles values(new.id,'CUSTOMER');insert into public.notification_preferences(user_id)values(new.id);return new;
end$$;
revoke all on function public.on_signup()from public,anon,authenticated;
create or replace function public.complete_guest_registration()returns trigger language plpgsql security definer set search_path=public as $$
declare d integer;m integer;y integer;begin
 if old.is_anonymous and not new.is_anonymous then
  d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer;m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer;y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
  if not public.valid_full_birthday(d,m,y)then raise exception 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.';end if;
  update public.profiles set first_name=left(coalesce(new.raw_user_meta_data->>'first_name',''),150),last_name=left(coalesce(new.raw_user_meta_data->>'last_name',''),150),phone=left(new.raw_user_meta_data->>'phone',40),terms_accepted_at=now(),birthday_day=d,birthday_month=m,birthday_year=y,marketing_consent=coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true)where id=new.id;
 end if;
 return new;
end$$;
revoke all on function public.complete_guest_registration()from public,anon,authenticated;
drop trigger if exists birthday_guest_registration on auth.users;
create trigger birthday_guest_registration after update of is_anonymous on auth.users for each row execute function public.complete_guest_registration();

create or replace function public.registration_profile_ready()returns boolean language sql stable set search_path=public as $$select true$$;
revoke all on function public.registration_profile_ready()from public;
grant execute on function public.registration_profile_ready()to anon,authenticated,service_role;

create or replace function public.enqueue_birthday_promotions()returns integer
language plpgsql security definer set search_path=public as $$
declare settings public.birthday_promotion_settings;today date:=(now()at time zone'Europe/Zagreb')::date;yr integer:=extract(year from today);r record;campaign uuid;coupon uuid;v_code text;v_start timestamptz;v_end timestamptz;n integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('birthday-promotions',0));
 select * into settings from public.birthday_promotion_settings where id and active;
 if not found then return 0;end if;
 v_start:=today::timestamp at time zone'Europe/Zagreb';v_end:=(today+settings.validity_days)::timestamp at time zone'Europe/Zagreb';
 for r in select p.id,p.first_name,p.birthday_year,u.email from public.profiles p join auth.users u on u.id=p.id join public.newsletter_subscribers ns on ns.user_id=p.id
 where p.birthday_day is not null and public.birthday_in_year(p.birthday_day,p.birthday_month,yr)=today
 and p.marketing_consent and ns.status='subscribed'and ns.confirmed_at is not null and u.email_confirmed_at is not null and not u.is_anonymous
 and nullif(u.email,'')is not null and lower(ns.email)=lower(u.email)and exists(select 1 from public.newsletter_optouts o where o.subscriber_id=ns.id)
 and not exists(select 1 from public.birthday_promotion_issues i where i.user_id=p.id and i.birthday_year=yr)
 order by p.id limit 1000 loop
  if campaign is null then
   campaign:=gen_random_uuid();
   insert into public.promotion_campaigns(id,name,occasion,kind,value,subject,message,image_url,starts_at,expires_at,request_hash,created_by)
   values(campaign,settings.name||' · '||to_char(today,'DD.MM.YYYY'),'birthday',settings.kind,settings.value,settings.subject,settings.message,settings.image_url,v_start,v_end,'birthday:'||today::text,settings.created_by);
  end if;
  v_code:='RODJENDAN-'||upper(left(replace(gen_random_uuid()::text,'-',''),20));
  insert into public.promo_codes(name,code,kind,value,max_uses,starts_at,expires_at,customer_id)values(settings.name,v_code,settings.kind,settings.value,1,v_start,v_end,r.id)returning id into coupon;
  insert into public.promotion_deliveries(campaign_id,user_id,promo_id,code,recipient_name,email,birthday_age)values(campaign,r.id,coupon,v_code,coalesce(nullif(trim(r.first_name),''),'korisniče'),r.email,case when r.birthday_year is not null then yr-r.birthday_year end);
  insert into public.birthday_promotion_issues(user_id,birthday_year,birthday_date,campaign_id,promo_id)values(r.id,yr,today,campaign,coupon);
  n:=n+1;
 end loop;
 return n;
end$$;
revoke all on function public.enqueue_birthday_promotions()from public,anon,authenticated;
grant execute on function public.enqueue_birthday_promotions()to service_role;


-- Zadržava se provjera privole, godišnjih duplikata i naknadnih promjena rođendana iz 016.
do $$begin if to_regprocedure('public.promotion_delivery_data_016(uuid,uuid)')is null then
 alter function public.promotion_delivery_data(uuid,uuid)rename to promotion_delivery_data_016;
end if;end$$;
revoke all on function public.promotion_delivery_data_016(uuid,uuid)from public,anon,authenticated;
grant execute on function public.promotion_delivery_data_016(uuid,uuid)to service_role;
create or replace function public.promotion_delivery_data(p_id uuid,p_claim uuid)returns jsonb
language plpgsql security definer set search_path=public as $$declare result jsonb;v_age integer;begin
 result:=public.promotion_delivery_data_016(p_id,p_claim);
 if result is not null then
  select birthday_age into v_age from public.promotion_deliveries where id=p_id;
  result:=result||jsonb_build_object('birthday_age',v_age);
 end if;
 return result;
end$$;
revoke all on function public.promotion_delivery_data(uuid,uuid)from public,anon,authenticated;
grant execute on function public.promotion_delivery_data(uuid,uuid)to service_role;
NOTIFY pgrst, 'reload schema';

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280024','registration_birthdays',ARRAY[$source$-- Novi računi unose puni datum; postojeći profili i njihove odjave ostaju sačuvani.
alter table public.profiles add column if not exists birthday_year smallint;
alter table public.promotion_deliveries add column if not exists birthday_age smallint;
grant update(birthday_year) on public.profiles to authenticated;
do $$begin
 if not exists(select 1 from pg_constraint where conname='promotion_birthday_age_valid' and conrelid='public.promotion_deliveries'::regclass)then
  alter table public.promotion_deliveries add constraint promotion_birthday_age_valid check(birthday_age between 0 and 150);
 end if;
end$$;
create or replace function public.valid_full_birthday(p_day integer,p_month integer,p_year integer)returns boolean language plpgsql stable set search_path=public as $$
begin
 if p_day is null or p_month is null or p_year is null or p_year<1900 then return false;end if;
 return make_date(p_year,p_month,p_day)<=(now()at time zone'Europe/Zagreb')::date;
exception when datetime_field_overflow or invalid_datetime_format then return false;
end$$;
revoke all on function public.valid_full_birthday(integer,integer,integer)from public,anon,authenticated;
create or replace function public.profile_birthday_guard()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.birthday_year is not null and not public.valid_full_birthday(new.birthday_day,new.birthday_month,new.birthday_year)then raise exception 'Unesite valjan dan, mjesec i godinu rođenja; datum ne smije biti u budućnosti.';end if;
 return new;
end$$;
revoke all on function public.profile_birthday_guard()from public,anon,authenticated;
drop trigger if exists profile_full_birthday on public.profiles;
create trigger profile_full_birthday before insert or update of birthday_day,birthday_month,birthday_year on public.profiles for each row execute function public.profile_birthday_guard();

create or replace function public.on_signup()returns trigger language plpgsql security definer set search_path=public as $$
declare d integer;m integer;y integer;guest boolean:=coalesce(new.is_anonymous,false);begin
 if not guest then
  d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer;m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer;y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
  if not public.valid_full_birthday(d,m,y)then raise exception 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.';end if;
 end if;
 insert into public.profiles(id,first_name,last_name,phone,marketing_consent,terms_accepted_at,birthday_day,birthday_month,birthday_year)
 values(new.id,left(coalesce(new.raw_user_meta_data->>'first_name',''),150),left(coalesce(new.raw_user_meta_data->>'last_name',''),150),left(new.raw_user_meta_data->>'phone',40),case when guest then false else coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true)end,now(),d,m,y);
 insert into public.user_roles values(new.id,'CUSTOMER');insert into public.notification_preferences(user_id)values(new.id);return new;
end$$;
revoke all on function public.on_signup()from public,anon,authenticated;
create or replace function public.complete_guest_registration()returns trigger language plpgsql security definer set search_path=public as $$
declare d integer;m integer;y integer;begin
 if old.is_anonymous and not new.is_anonymous then
  d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer;m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer;y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
  if not public.valid_full_birthday(d,m,y)then raise exception 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.';end if;
  update public.profiles set first_name=left(coalesce(new.raw_user_meta_data->>'first_name',''),150),last_name=left(coalesce(new.raw_user_meta_data->>'last_name',''),150),phone=left(new.raw_user_meta_data->>'phone',40),terms_accepted_at=now(),birthday_day=d,birthday_month=m,birthday_year=y,marketing_consent=coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true)where id=new.id;
 end if;
 return new;
end$$;
revoke all on function public.complete_guest_registration()from public,anon,authenticated;
drop trigger if exists birthday_guest_registration on auth.users;
create trigger birthday_guest_registration after update of is_anonymous on auth.users for each row execute function public.complete_guest_registration();

create or replace function public.registration_profile_ready()returns boolean language sql stable set search_path=public as $$select true$$;
revoke all on function public.registration_profile_ready()from public;
grant execute on function public.registration_profile_ready()to anon,authenticated,service_role;

create or replace function public.enqueue_birthday_promotions()returns integer
language plpgsql security definer set search_path=public as $$
declare settings public.birthday_promotion_settings;today date:=(now()at time zone'Europe/Zagreb')::date;yr integer:=extract(year from today);r record;campaign uuid;coupon uuid;v_code text;v_start timestamptz;v_end timestamptz;n integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('birthday-promotions',0));
 select * into settings from public.birthday_promotion_settings where id and active;
 if not found then return 0;end if;
 v_start:=today::timestamp at time zone'Europe/Zagreb';v_end:=(today+settings.validity_days)::timestamp at time zone'Europe/Zagreb';
 for r in select p.id,p.first_name,p.birthday_year,u.email from public.profiles p join auth.users u on u.id=p.id join public.newsletter_subscribers ns on ns.user_id=p.id
 where p.birthday_day is not null and public.birthday_in_year(p.birthday_day,p.birthday_month,yr)=today
 and p.marketing_consent and ns.status='subscribed'and ns.confirmed_at is not null and u.email_confirmed_at is not null and not u.is_anonymous
 and nullif(u.email,'')is not null and lower(ns.email)=lower(u.email)and exists(select 1 from public.newsletter_optouts o where o.subscriber_id=ns.id)
 and not exists(select 1 from public.birthday_promotion_issues i where i.user_id=p.id and i.birthday_year=yr)
 order by p.id limit 1000 loop
  if campaign is null then
   campaign:=gen_random_uuid();
   insert into public.promotion_campaigns(id,name,occasion,kind,value,subject,message,image_url,starts_at,expires_at,request_hash,created_by)
   values(campaign,settings.name||' · '||to_char(today,'DD.MM.YYYY'),'birthday',settings.kind,settings.value,settings.subject,settings.message,settings.image_url,v_start,v_end,'birthday:'||today::text,settings.created_by);
  end if;
  v_code:='RODJENDAN-'||upper(left(replace(gen_random_uuid()::text,'-',''),20));
  insert into public.promo_codes(name,code,kind,value,max_uses,starts_at,expires_at,customer_id)values(settings.name,v_code,settings.kind,settings.value,1,v_start,v_end,r.id)returning id into coupon;
  insert into public.promotion_deliveries(campaign_id,user_id,promo_id,code,recipient_name,email,birthday_age)values(campaign,r.id,coupon,v_code,coalesce(nullif(trim(r.first_name),''),'korisniče'),r.email,case when r.birthday_year is not null then yr-r.birthday_year end);
  insert into public.birthday_promotion_issues(user_id,birthday_year,birthday_date,campaign_id,promo_id)values(r.id,yr,today,campaign,coupon);
  n:=n+1;
 end loop;
 return n;
end$$;
revoke all on function public.enqueue_birthday_promotions()from public,anon,authenticated;
grant execute on function public.enqueue_birthday_promotions()to service_role;


-- Zadržava se provjera privole, godišnjih duplikata i naknadnih promjena rođendana iz 016.
do $$begin if to_regprocedure('public.promotion_delivery_data_016(uuid,uuid)')is null then
 alter function public.promotion_delivery_data(uuid,uuid)rename to promotion_delivery_data_016;
end if;end$$;
revoke all on function public.promotion_delivery_data_016(uuid,uuid)from public,anon,authenticated;
grant execute on function public.promotion_delivery_data_016(uuid,uuid)to service_role;
create or replace function public.promotion_delivery_data(p_id uuid,p_claim uuid)returns jsonb
language plpgsql security definer set search_path=public as $$declare result jsonb;v_age integer;begin
 result:=public.promotion_delivery_data_016(p_id,p_claim);
 if result is not null then
  select birthday_age into v_age from public.promotion_deliveries where id=p_id;
  result:=result||jsonb_build_object('birthday_age',v_age);
 end if;
 return result;
end$$;
revoke all on function public.promotion_delivery_data(uuid,uuid)from public,anon,authenticated;
grant execute on function public.promotion_delivery_data(uuid,uuid)to service_role;
NOTIFY pgrst, 'reload schema';
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Registracija i rođendanske čestitke s godinama spremne.'AS rezultat;
