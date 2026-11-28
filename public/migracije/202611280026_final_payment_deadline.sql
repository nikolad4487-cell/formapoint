-- FormaPoint: rok druge uplate od predaje rada, uz pomak na sljedeći radni dan.
-- Pokrenuti nakon 025. Postojeći datumi dospijeća ne mijenjaju se.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 025.';END IF;END$guard$;
-- Dospijeće završne uplate računa se od predaje rada na pregled, po kalendaru Hrvatske.
alter table public.site_settings add column if not exists final_payment_workday_adjustment boolean not null default true;
alter table public.site_settings alter column final_payment_days set default 14;
update public.site_settings set final_payment_days=14 where final_payment_days is null;
alter table public.orders add column if not exists work_published_at timestamptz,add column if not exists final_payment_workday_adjustment boolean;

create or replace function public.croatian_easter(p_year integer)returns date language plpgsql immutable strict set search_path=public as $$
declare a integer;b integer;c integer;d integer;e integer;f integer;g integer;h integer;i integer;k integer;l integer;m integer;v integer;begin
 a:=p_year%19;b:=p_year/100;c:=p_year%100;d:=b/4;e:=b%4;f:=(b+8)/25;g:=(b-f+1)/3;h:=(19*a+b-d-g+15)%30;i:=c/4;k:=c%4;l:=(32+2*e+2*i-h-k)%7;m:=(a+11*h+22*l)/451;v:=h+l-7*m+114;
 return make_date(p_year,v/31,v%31+1);
end$$;
create or replace function public.croatian_workday(p_day date)returns boolean language sql immutable strict set search_path=public as $$
 select extract(isodow from p_day)<6
 and to_char(p_day,'MM-DD')not in('01-01','01-06','05-01','05-30','06-22','08-05','08-15','11-01','11-18','12-25','12-26')
 and p_day<>public.croatian_easter(extract(year from p_day)::integer)+1
 and p_day<>public.croatian_easter(extract(year from p_day)::integer)+60
$$;
create or replace function public.final_payment_deadline(p_published timestamptz,p_days integer default 14,p_adjust boolean default true)returns timestamptz language plpgsql stable strict set search_path=public as $$
declare deadline date;begin
 if p_days not between 1 and 365 then raise exception 'Rok završne uplate mora biti od 1 do 365 dana.';end if;
 deadline:=(p_published at time zone'Europe/Zagreb')::date+p_days;
 if p_adjust then while not public.croatian_workday(deadline)loop deadline:=deadline+1;end loop;end if;
 return((deadline+1)::timestamp at time zone'Europe/Zagreb')-interval'1 millisecond';
end$$;
revoke all on function public.croatian_easter(integer),public.croatian_workday(date),public.final_payment_deadline(timestamptz,integer,boolean)from public,anon,authenticated;
grant execute on function public.final_payment_deadline(timestamptz,integer,boolean)to service_role;

create or replace function public.order_policy_snapshot()returns trigger language plpgsql security definer set search_path=public as $$declare s public.site_settings;begin
 if tg_op='INSERT'then
  select * into s from public.site_settings where id=true;
  if s.policies_approved then
   new.cancellation_deadline_at:=case when s.cancellation_days is not null then now()+make_interval(days=>s.cancellation_days)end;
   new.final_payment_window_days:=coalesce(s.final_payment_days,14);
  end if;
  new.final_payment_workday_adjustment:=s.final_payment_workday_adjustment;
 elsif new.payment_model='split'and new.status='final_pending'and old.status<>'final_pending'then
  -- Prva predaja ostaje ista pri ponovljenim pozivima i naknadnim verzijama rada.
  if old.final_payment_due_at is not null then
   new.final_payment_due_at:=old.final_payment_due_at;new.work_published_at:=old.work_published_at;
  else
   new.work_published_at:=coalesce(old.work_published_at,now());
   new.final_payment_workday_adjustment:=coalesce(old.final_payment_workday_adjustment,true);
   if new.final_payment_window_days is not null then
    new.final_payment_due_at:=public.final_payment_deadline(new.work_published_at,new.final_payment_window_days,new.final_payment_workday_adjustment);
   end if;
  end if;
 end if;
 return new;
end$$;
revoke all on function public.order_policy_snapshot()from public,anon,authenticated;
NOTIFY pgrst,'reload schema';

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280026','final_payment_deadline',ARRAY[$source$-- Dospijeće završne uplate računa se od predaje rada na pregled, po kalendaru Hrvatske.
alter table public.site_settings add column if not exists final_payment_workday_adjustment boolean not null default true;
alter table public.site_settings alter column final_payment_days set default 14;
update public.site_settings set final_payment_days=14 where final_payment_days is null;
alter table public.orders add column if not exists work_published_at timestamptz,add column if not exists final_payment_workday_adjustment boolean;

create or replace function public.croatian_easter(p_year integer)returns date language plpgsql immutable strict set search_path=public as $$
declare a integer;b integer;c integer;d integer;e integer;f integer;g integer;h integer;i integer;k integer;l integer;m integer;v integer;begin
 a:=p_year%19;b:=p_year/100;c:=p_year%100;d:=b/4;e:=b%4;f:=(b+8)/25;g:=(b-f+1)/3;h:=(19*a+b-d-g+15)%30;i:=c/4;k:=c%4;l:=(32+2*e+2*i-h-k)%7;m:=(a+11*h+22*l)/451;v:=h+l-7*m+114;
 return make_date(p_year,v/31,v%31+1);
end$$;
create or replace function public.croatian_workday(p_day date)returns boolean language sql immutable strict set search_path=public as $$
 select extract(isodow from p_day)<6
 and to_char(p_day,'MM-DD')not in('01-01','01-06','05-01','05-30','06-22','08-05','08-15','11-01','11-18','12-25','12-26')
 and p_day<>public.croatian_easter(extract(year from p_day)::integer)+1
 and p_day<>public.croatian_easter(extract(year from p_day)::integer)+60
$$;
create or replace function public.final_payment_deadline(p_published timestamptz,p_days integer default 14,p_adjust boolean default true)returns timestamptz language plpgsql stable strict set search_path=public as $$
declare deadline date;begin
 if p_days not between 1 and 365 then raise exception 'Rok završne uplate mora biti od 1 do 365 dana.';end if;
 deadline:=(p_published at time zone'Europe/Zagreb')::date+p_days;
 if p_adjust then while not public.croatian_workday(deadline)loop deadline:=deadline+1;end loop;end if;
 return((deadline+1)::timestamp at time zone'Europe/Zagreb')-interval'1 millisecond';
end$$;
revoke all on function public.croatian_easter(integer),public.croatian_workday(date),public.final_payment_deadline(timestamptz,integer,boolean)from public,anon,authenticated;
grant execute on function public.final_payment_deadline(timestamptz,integer,boolean)to service_role;

create or replace function public.order_policy_snapshot()returns trigger language plpgsql security definer set search_path=public as $$declare s public.site_settings;begin
 if tg_op='INSERT'then
  select * into s from public.site_settings where id=true;
  if s.policies_approved then
   new.cancellation_deadline_at:=case when s.cancellation_days is not null then now()+make_interval(days=>s.cancellation_days)end;
   new.final_payment_window_days:=coalesce(s.final_payment_days,14);
  end if;
  new.final_payment_workday_adjustment:=s.final_payment_workday_adjustment;
 elsif new.payment_model='split'and new.status='final_pending'and old.status<>'final_pending'then
  -- Prva predaja ostaje ista pri ponovljenim pozivima i naknadnim verzijama rada.
  if old.final_payment_due_at is not null then
   new.final_payment_due_at:=old.final_payment_due_at;new.work_published_at:=old.work_published_at;
  else
   new.work_published_at:=coalesce(old.work_published_at,now());
   new.final_payment_workday_adjustment:=coalesce(old.final_payment_workday_adjustment,true);
   if new.final_payment_window_days is not null then
    new.final_payment_due_at:=public.final_payment_deadline(new.work_published_at,new.final_payment_window_days,new.final_payment_workday_adjustment);
   end if;
  end if;
 end if;
 return new;
end$$;
revoke all on function public.order_policy_snapshot()from public,anon,authenticated;
NOTIFY pgrst,'reload schema';
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Rok druge uplate spreman: od datuma predaje rada do kraja dana dospijeća, uz pomak za neradne dane.'AS rezultat;
