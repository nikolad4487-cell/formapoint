-- FormaPoint: troškovi obrade plaćanja. Pokrenuti nakon nadogradnje 024.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.registration_profile_ready()')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 024.';END IF;END$guard$;
-- Odvojena procjena troška kupcu; stvarna Stripe naknada ostaje payments.fee_cents.
create table if not exists public.payment_processing_settings(
 id boolean primary key default true check(id),enabled boolean not null default true,
 percent_bps integer not null default 150 check(percent_bps between 0 and 5000),
 fixed_cents integer not null default 25 check(fixed_cents between 0 and 10000),
 updated_at timestamptz not null default now()
);
insert into public.payment_processing_settings(id)values(true)on conflict do nothing;
alter table public.payment_processing_settings enable row level security;
revoke all on public.payment_processing_settings from public,anon,authenticated;
grant select on public.payment_processing_settings to authenticated;
grant all on public.payment_processing_settings to service_role;
drop policy if exists processing_admin_read on public.payment_processing_settings;
create policy processing_admin_read on public.payment_processing_settings for select to authenticated using(public.is_admin());
create or replace function public.save_payment_processing(p_enabled boolean,p_percent numeric,p_fixed integer)returns void language plpgsql security definer set search_path=public as $$begin
 perform public.assert_admin();
 if p_enabled is null or p_percent is null or p_percent<0 or p_percent>50 or p_percent*100<>round(p_percent*100)or p_fixed is null or p_fixed not between 0 and 10000 then raise exception 'Unesite postotak od 0 do 50 (do dvije decimale) i fiksni trošak od 0 do 100 EUR.';end if;
 update public.payment_processing_settings set enabled=p_enabled,percent_bps=(p_percent*100)::integer,fixed_cents=p_fixed,updated_at=now()where id;
 insert into public.audit_logs(actor_id,action,entity_id,details)values(auth.uid(),'payment_processing.updated','settings',jsonb_build_object('enabled',p_enabled,'percent',p_percent,'fixed_cents',p_fixed));
end$$;
revoke all on function public.save_payment_processing(boolean,numeric,integer)from public,anon;
grant execute on function public.save_payment_processing(boolean,numeric,integer)to authenticated;

create or replace function public.processing_gross(p_base integer,p_bps integer,p_fixed integer)returns integer language plpgsql immutable set search_path=public as $$
declare gross bigint;begin
 if p_base is null or p_base not between 1 and 100000000 or p_bps is null or p_bps not between 0 and 5000 or p_fixed is null or p_fixed not between 0 and 10000 then raise exception 'Neispravni parametri izračuna troška obrade.';end if;
 -- Formula se zaokružuje u centima; provjerava se stvarna standardna naknada zaokružena na cent.
 gross:=round((p_base::numeric+p_fixed)*10000/(10000-p_bps));
 while gross-round(gross::numeric*p_bps/10000)-p_fixed<p_base loop gross:=gross+1;end loop;
 return gross::integer;
end$$;
revoke all on function public.processing_gross(integer,integer,integer)from public,anon,authenticated;
create or replace function public.processing_plan(p_base integer,p_method text,p_model text,p_policy jsonb)returns jsonb language plpgsql immutable set search_path=public as $$
declare parts integer[];part integer;gross integer;rows jsonb:='[]';sum_total integer:=0;charge boolean;begin
 if p_base is null then return null;end if;
 if p_method is null or p_method not in('card','google_pay','apple_pay','paypal','bank','aircash')or p_model is null or p_model not in('full','split')then raise exception 'Neispravan način ili model plaćanja.';end if;
 parts:=case when p_model='split'then array[(p_base+1)/2,p_base/2]else array[p_base]end;
 charge:=coalesce((p_policy->>'enabled')::boolean,false)and p_method in('card','google_pay','apple_pay','paypal');
 foreach part in array parts loop
  gross:=case when charge then public.processing_gross(part,(p_policy->>'percent_bps')::integer,(p_policy->>'fixed_cents')::integer)else part end;
  rows:=rows||jsonb_build_array(jsonb_build_object('base',part,'fee',gross-part,'total',gross));sum_total:=sum_total+gross;
 end loop;
 return jsonb_build_object('base',p_base,'fee',sum_total-p_base,'total',sum_total,'installments',rows);
end$$;
revoke all on function public.processing_plan(integer,text,text,jsonb)from public,anon,authenticated;

alter table public.orders add column if not exists base_total_cents integer,add column if not exists processing_fee_cents integer not null default 0,add column if not exists processing_policy jsonb;
alter table public.orders drop constraint if exists orders_total_cents_check;
alter table public.orders add constraint orders_total_cents_check check(total_cents between 100 and 250000000);
alter table public.payment_installments add column if not exists base_amount_cents integer,add column if not exists processing_fee_cents integer not null default 0;
alter table public.payments add column if not exists base_amount_cents integer,add column if not exists processing_fee_cents integer not null default 0;

-- Samo nove narudžbe snimaju postavke. Starim se ne mijenjaju iznosi ni postojeći Stripe pokušaji.
create or replace function public.order_processing_guard()returns trigger language plpgsql security definer set search_path=public as $$
declare policy jsonb;plan jsonb;base integer;begin
 if tg_op='INSERT'then
  select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
  base:=new.total_cents;
 else
  if old.processing_policy is null then return new;end if;
  policy:=old.processing_policy;
  base:=case when new.total_cents is distinct from old.total_cents or(old.status='quote_sent'and new.status='deposit_pending')then new.total_cents else old.base_total_cents end;
 end if;
 new.processing_policy:=policy;new.base_total_cents:=base;
 if base is null then new.processing_fee_cents:=0;return new;end if;
 plan:=public.processing_plan(base,new.payment_method,new.payment_model,policy);
 new.total_cents:=(plan->>'total')::integer;new.processing_fee_cents:=(plan->>'fee')::integer;
 return new;
end$$;
revoke all on function public.order_processing_guard()from public,anon,authenticated;
drop trigger if exists processing_order on public.orders;
create trigger processing_order before insert or update on public.orders for each row execute function public.order_processing_guard();
create or replace function public.installment_processing_guard()returns trigger language plpgsql security definer set search_path=public as $$
declare o public.orders;plan jsonb;part jsonb;begin
 select * into o from public.orders where id=new.order_id;
 if o.processing_policy is null then return new;end if;
 plan:=public.processing_plan(o.base_total_cents,o.payment_method,o.payment_model,o.processing_policy);
 part:=plan->'installments'->(new.installment-1);
 if part is null then raise exception 'Rata nije dio dogovorenog plana plaćanja.';end if;
 new.base_amount_cents:=(part->>'base')::integer;new.processing_fee_cents:=(part->>'fee')::integer;new.amount_cents:=(part->>'total')::integer;
 return new;
end$$;
revoke all on function public.installment_processing_guard()from public,anon,authenticated;
drop trigger if exists processing_installment on public.payment_installments;
create trigger processing_installment before insert or update on public.payment_installments for each row execute function public.installment_processing_guard();
create or replace function public.reprice_order_installments()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.processing_policy is not null and(new.payment_method is distinct from old.payment_method or new.payment_model is distinct from old.payment_model or new.base_total_cents is distinct from old.base_total_cents)then
  if exists(select 1 from public.payments where order_id=new.id and status in('pending','succeeded','partially_refunded','refunded'))then raise exception 'Plan plaćanja je zaključan postojećom uplatom.';end if;
  update public.payment_installments set amount_cents=amount_cents where order_id=new.id;
 end if;return new;
end$$;
revoke all on function public.reprice_order_installments()from public,anon,authenticated;
drop trigger if exists processing_reprice on public.orders;
create trigger processing_reprice after update on public.orders for each row execute function public.reprice_order_installments();
create or replace function public.payment_processing_snapshot()returns trigger language plpgsql security definer set search_path=public as $$begin
 select base_amount_cents,processing_fee_cents into new.base_amount_cents,new.processing_fee_cents from public.payment_installments where order_id=new.order_id and installment=new.installment;
 new.base_amount_cents:=coalesce(new.base_amount_cents,new.amount_cents);new.processing_fee_cents:=coalesce(new.processing_fee_cents,0);
 if new.amount_cents<>new.base_amount_cents+new.processing_fee_cents then raise exception 'Iznos naplate ne odgovara planu plaćanja.';end if;return new;
end$$;
revoke all on function public.payment_processing_snapshot()from public,anon,authenticated;
drop trigger if exists processing_payment on public.payments;
create trigger processing_payment before insert on public.payments for each row execute function public.payment_processing_snapshot();

-- Svi modeli su izračunati na poslužitelju: promjena odabira u košarici samo bira gotov plan.
do $$begin if to_regprocedure('public.cart_pricing_before_processing(text)')is null then
 alter function public.cart_pricing(text)rename to cart_pricing_before_processing;
end if;end$$;
revoke all on function public.cart_pricing_before_processing(text)from public,anon,authenticated;
create or replace function public.cart_pricing(p_promo text default null)returns jsonb language plpgsql security definer set search_path=public as $$
declare price jsonb;policy jsonb;plans jsonb;base integer;begin
 price:=public.cart_pricing_before_processing(p_promo);base:=(price->>'total')::integer;
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 plans:=jsonb_build_object('stripe_full',public.processing_plan(base,'card','full',policy),'manual_full',public.processing_plan(base,'bank','full',policy));
 if(price->>'split')::boolean then plans:=plans||jsonb_build_object('stripe_split',public.processing_plan(base,'card','split',policy),'manual_split',public.processing_plan(base,'bank','split',policy));end if;
 return price||jsonb_build_object('processing_ready',true,'processing_plans',plans);
end$$;
revoke all on function public.cart_pricing(text)from public,anon;
grant execute on function public.cart_pricing(text)to authenticated;
create or replace function public.preview_payment_processing(p_base integer,p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$declare policy jsonb;begin
 perform public.assert_admin();
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 return public.processing_plan(p_base,'card',p_model,policy);
end$$;
revoke all on function public.preview_payment_processing(integer,text)from public,anon;
grant execute on function public.preview_payment_processing(integer,text)to authenticated;

create or replace function public.cart_payment_pricing(p_promo text default null,p_method text default 'card',p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$
declare price jsonb;policy jsonb;plan jsonb;begin
 price:=public.cart_pricing(p_promo);
 if p_model='split'and not(price->>'split')::boolean then raise exception 'Plaćanje 50/50 nije dostupno za ovu košaricu.';end if;
 if price->>'payment_restriction'='card_full'and(p_method<>'card'or p_model<>'full')then raise exception 'Kupon vrijedi samo za jednokratno plaćanje karticom.';end if;
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 plan:=public.processing_plan((price->>'total')::integer,p_method,p_model,policy);
 return price||jsonb_build_object('payment_total',(plan->>'total')::integer,'processing_fee',(plan->>'fee')::integer,'payment_installments',plan->'installments','processing_ready',true);
end$$;
revoke all on function public.cart_payment_pricing(text,text,text)from public,anon;
grant execute on function public.cart_payment_pricing(text,text,text)to authenticated;
-- Starom prikazu ne smije se dodati trošak koji nije prikazao prije potvrde.
do $$begin if to_regprocedure('public.checkout_cart_order_before_processing_confirmation(uuid,text,text,timestamptz,text,text,jsonb,text)')is null then
 alter function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)rename to checkout_cart_order_before_processing_confirmation;
end if;end$$;
revoke all on function public.checkout_cart_order_before_processing_confirmation(uuid,text,text,timestamptz,text,text,jsonb,text)from public,anon,authenticated;
create or replace function public.checkout_cart_order(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb default '{}',p_promo text default null)returns uuid language plpgsql security definer set search_path=public as $$declare oid uuid;begin
 perform public.assert_user();
 select id into oid from public.orders where user_id=auth.uid()and checkout_request_id=p_request;if found then return oid;end if;
 if p_method in('card','google_pay','apple_pay','paypal')and exists(select 1 from public.payment_processing_settings where id and enabled)then raise exception 'Obračun plaćanja je nadograđen. Osvježite košaricu, pregledajte ukupni iznos i ponovno potvrdite narudžbu.';end if;
 return public.checkout_cart_order_before_processing_confirmation(p_request,p_title,p_description,p_due,p_method,p_model,p_details,p_promo);
end$$;
revoke all on function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)from public,anon;
grant execute on function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)to authenticated;

create or replace function public.checkout_cart_payment(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb,p_promo text,p_expected_total integer)returns uuid language plpgsql security definer set search_path=public as $$
declare oid uuid;price jsonb;begin
 perform public.assert_user();
 select id into oid from public.orders where user_id=auth.uid()and checkout_request_id=p_request;if found then return oid;end if;
 -- Zaključavanje istog retka postavki sprječava promjenu naknade između pregleda i snimke.
 perform 1 from public.payment_processing_settings where id for share;
 price:=public.cart_payment_pricing(p_promo,p_method,p_model);
 if p_expected_total is distinct from(price->>'payment_total')::integer then raise exception 'Ukupni iznos je promijenjen. Osvježite sažetak i ponovno potvrdite narudžbu.';end if;
 oid:=public.checkout_cart_order_before_processing_confirmation(p_request,p_title,p_description,p_due,p_method,p_model,p_details,p_promo);
 if(select total_cents from public.orders where id=oid)is distinct from p_expected_total then raise exception 'Cijena je promijenjena tijekom potvrde. Ponovno pregledajte košaricu.';end if;
 return oid;
end$$;
revoke all on function public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)from public,anon;
grant execute on function public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)to authenticated;
NOTIFY pgrst,'reload schema';

-- Konačna cijena individualne ponude vidljiva je prije prihvaćanja, uz njezinu snimku pravila.
create or replace function public.quote_payment_pricing(p_quote uuid,p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$
declare q public.quotes;o public.orders;begin
 perform public.assert_user();select * into q from public.quotes where id=p_quote;
 select * into o from public.orders where id=q.order_id and user_id=auth.uid();
 if o.id is null or o.status<>'quote_sent'or q.accepted_at is not null or q.rejected_at is not null or q.expires_at<=now()or q.version<>(select max(version)from public.quotes where order_id=q.order_id)then raise exception 'Ponuda nije dostupna.';end if;
 if p_model not in('full','split')or(p_model='split'and(not q.split_enabled or q.total_cents<200))then raise exception 'Model plaćanja nije dostupan.';end if;
 return public.processing_plan(q.total_cents,o.payment_method,p_model,o.processing_policy);
end$$;
revoke all on function public.quote_payment_pricing(uuid,text)from public,anon;
grant execute on function public.quote_payment_pricing(uuid,text)to authenticated;
NOTIFY pgrst,'reload schema';

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280025','payment_processing',ARRAY[$source$-- Odvojena procjena troška kupcu; stvarna Stripe naknada ostaje payments.fee_cents.
create table if not exists public.payment_processing_settings(
 id boolean primary key default true check(id),enabled boolean not null default true,
 percent_bps integer not null default 150 check(percent_bps between 0 and 5000),
 fixed_cents integer not null default 25 check(fixed_cents between 0 and 10000),
 updated_at timestamptz not null default now()
);
insert into public.payment_processing_settings(id)values(true)on conflict do nothing;
alter table public.payment_processing_settings enable row level security;
revoke all on public.payment_processing_settings from public,anon,authenticated;
grant select on public.payment_processing_settings to authenticated;
grant all on public.payment_processing_settings to service_role;
drop policy if exists processing_admin_read on public.payment_processing_settings;
create policy processing_admin_read on public.payment_processing_settings for select to authenticated using(public.is_admin());
create or replace function public.save_payment_processing(p_enabled boolean,p_percent numeric,p_fixed integer)returns void language plpgsql security definer set search_path=public as $$begin
 perform public.assert_admin();
 if p_enabled is null or p_percent is null or p_percent<0 or p_percent>50 or p_percent*100<>round(p_percent*100)or p_fixed is null or p_fixed not between 0 and 10000 then raise exception 'Unesite postotak od 0 do 50 (do dvije decimale) i fiksni trošak od 0 do 100 EUR.';end if;
 update public.payment_processing_settings set enabled=p_enabled,percent_bps=(p_percent*100)::integer,fixed_cents=p_fixed,updated_at=now()where id;
 insert into public.audit_logs(actor_id,action,entity_id,details)values(auth.uid(),'payment_processing.updated','settings',jsonb_build_object('enabled',p_enabled,'percent',p_percent,'fixed_cents',p_fixed));
end$$;
revoke all on function public.save_payment_processing(boolean,numeric,integer)from public,anon;
grant execute on function public.save_payment_processing(boolean,numeric,integer)to authenticated;

create or replace function public.processing_gross(p_base integer,p_bps integer,p_fixed integer)returns integer language plpgsql immutable set search_path=public as $$
declare gross bigint;begin
 if p_base is null or p_base not between 1 and 100000000 or p_bps is null or p_bps not between 0 and 5000 or p_fixed is null or p_fixed not between 0 and 10000 then raise exception 'Neispravni parametri izračuna troška obrade.';end if;
 -- Formula se zaokružuje u centima; provjerava se stvarna standardna naknada zaokružena na cent.
 gross:=round((p_base::numeric+p_fixed)*10000/(10000-p_bps));
 while gross-round(gross::numeric*p_bps/10000)-p_fixed<p_base loop gross:=gross+1;end loop;
 return gross::integer;
end$$;
revoke all on function public.processing_gross(integer,integer,integer)from public,anon,authenticated;
create or replace function public.processing_plan(p_base integer,p_method text,p_model text,p_policy jsonb)returns jsonb language plpgsql immutable set search_path=public as $$
declare parts integer[];part integer;gross integer;rows jsonb:='[]';sum_total integer:=0;charge boolean;begin
 if p_base is null then return null;end if;
 if p_method is null or p_method not in('card','google_pay','apple_pay','paypal','bank','aircash')or p_model is null or p_model not in('full','split')then raise exception 'Neispravan način ili model plaćanja.';end if;
 parts:=case when p_model='split'then array[(p_base+1)/2,p_base/2]else array[p_base]end;
 charge:=coalesce((p_policy->>'enabled')::boolean,false)and p_method in('card','google_pay','apple_pay','paypal');
 foreach part in array parts loop
  gross:=case when charge then public.processing_gross(part,(p_policy->>'percent_bps')::integer,(p_policy->>'fixed_cents')::integer)else part end;
  rows:=rows||jsonb_build_array(jsonb_build_object('base',part,'fee',gross-part,'total',gross));sum_total:=sum_total+gross;
 end loop;
 return jsonb_build_object('base',p_base,'fee',sum_total-p_base,'total',sum_total,'installments',rows);
end$$;
revoke all on function public.processing_plan(integer,text,text,jsonb)from public,anon,authenticated;

alter table public.orders add column if not exists base_total_cents integer,add column if not exists processing_fee_cents integer not null default 0,add column if not exists processing_policy jsonb;
alter table public.orders drop constraint if exists orders_total_cents_check;
alter table public.orders add constraint orders_total_cents_check check(total_cents between 100 and 250000000);
alter table public.payment_installments add column if not exists base_amount_cents integer,add column if not exists processing_fee_cents integer not null default 0;
alter table public.payments add column if not exists base_amount_cents integer,add column if not exists processing_fee_cents integer not null default 0;

-- Samo nove narudžbe snimaju postavke. Starim se ne mijenjaju iznosi ni postojeći Stripe pokušaji.
create or replace function public.order_processing_guard()returns trigger language plpgsql security definer set search_path=public as $$
declare policy jsonb;plan jsonb;base integer;begin
 if tg_op='INSERT'then
  select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
  base:=new.total_cents;
 else
  if old.processing_policy is null then return new;end if;
  policy:=old.processing_policy;
  base:=case when new.total_cents is distinct from old.total_cents or(old.status='quote_sent'and new.status='deposit_pending')then new.total_cents else old.base_total_cents end;
 end if;
 new.processing_policy:=policy;new.base_total_cents:=base;
 if base is null then new.processing_fee_cents:=0;return new;end if;
 plan:=public.processing_plan(base,new.payment_method,new.payment_model,policy);
 new.total_cents:=(plan->>'total')::integer;new.processing_fee_cents:=(plan->>'fee')::integer;
 return new;
end$$;
revoke all on function public.order_processing_guard()from public,anon,authenticated;
drop trigger if exists processing_order on public.orders;
create trigger processing_order before insert or update on public.orders for each row execute function public.order_processing_guard();
create or replace function public.installment_processing_guard()returns trigger language plpgsql security definer set search_path=public as $$
declare o public.orders;plan jsonb;part jsonb;begin
 select * into o from public.orders where id=new.order_id;
 if o.processing_policy is null then return new;end if;
 plan:=public.processing_plan(o.base_total_cents,o.payment_method,o.payment_model,o.processing_policy);
 part:=plan->'installments'->(new.installment-1);
 if part is null then raise exception 'Rata nije dio dogovorenog plana plaćanja.';end if;
 new.base_amount_cents:=(part->>'base')::integer;new.processing_fee_cents:=(part->>'fee')::integer;new.amount_cents:=(part->>'total')::integer;
 return new;
end$$;
revoke all on function public.installment_processing_guard()from public,anon,authenticated;
drop trigger if exists processing_installment on public.payment_installments;
create trigger processing_installment before insert or update on public.payment_installments for each row execute function public.installment_processing_guard();
create or replace function public.reprice_order_installments()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.processing_policy is not null and(new.payment_method is distinct from old.payment_method or new.payment_model is distinct from old.payment_model or new.base_total_cents is distinct from old.base_total_cents)then
  if exists(select 1 from public.payments where order_id=new.id and status in('pending','succeeded','partially_refunded','refunded'))then raise exception 'Plan plaćanja je zaključan postojećom uplatom.';end if;
  update public.payment_installments set amount_cents=amount_cents where order_id=new.id;
 end if;return new;
end$$;
revoke all on function public.reprice_order_installments()from public,anon,authenticated;
drop trigger if exists processing_reprice on public.orders;
create trigger processing_reprice after update on public.orders for each row execute function public.reprice_order_installments();
create or replace function public.payment_processing_snapshot()returns trigger language plpgsql security definer set search_path=public as $$begin
 select base_amount_cents,processing_fee_cents into new.base_amount_cents,new.processing_fee_cents from public.payment_installments where order_id=new.order_id and installment=new.installment;
 new.base_amount_cents:=coalesce(new.base_amount_cents,new.amount_cents);new.processing_fee_cents:=coalesce(new.processing_fee_cents,0);
 if new.amount_cents<>new.base_amount_cents+new.processing_fee_cents then raise exception 'Iznos naplate ne odgovara planu plaćanja.';end if;return new;
end$$;
revoke all on function public.payment_processing_snapshot()from public,anon,authenticated;
drop trigger if exists processing_payment on public.payments;
create trigger processing_payment before insert on public.payments for each row execute function public.payment_processing_snapshot();

-- Svi modeli su izračunati na poslužitelju: promjena odabira u košarici samo bira gotov plan.
do $$begin if to_regprocedure('public.cart_pricing_before_processing(text)')is null then
 alter function public.cart_pricing(text)rename to cart_pricing_before_processing;
end if;end$$;
revoke all on function public.cart_pricing_before_processing(text)from public,anon,authenticated;
create or replace function public.cart_pricing(p_promo text default null)returns jsonb language plpgsql security definer set search_path=public as $$
declare price jsonb;policy jsonb;plans jsonb;base integer;begin
 price:=public.cart_pricing_before_processing(p_promo);base:=(price->>'total')::integer;
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 plans:=jsonb_build_object('stripe_full',public.processing_plan(base,'card','full',policy),'manual_full',public.processing_plan(base,'bank','full',policy));
 if(price->>'split')::boolean then plans:=plans||jsonb_build_object('stripe_split',public.processing_plan(base,'card','split',policy),'manual_split',public.processing_plan(base,'bank','split',policy));end if;
 return price||jsonb_build_object('processing_ready',true,'processing_plans',plans);
end$$;
revoke all on function public.cart_pricing(text)from public,anon;
grant execute on function public.cart_pricing(text)to authenticated;
create or replace function public.preview_payment_processing(p_base integer,p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$declare policy jsonb;begin
 perform public.assert_admin();
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 return public.processing_plan(p_base,'card',p_model,policy);
end$$;
revoke all on function public.preview_payment_processing(integer,text)from public,anon;
grant execute on function public.preview_payment_processing(integer,text)to authenticated;

create or replace function public.cart_payment_pricing(p_promo text default null,p_method text default 'card',p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$
declare price jsonb;policy jsonb;plan jsonb;begin
 price:=public.cart_pricing(p_promo);
 if p_model='split'and not(price->>'split')::boolean then raise exception 'Plaćanje 50/50 nije dostupno za ovu košaricu.';end if;
 if price->>'payment_restriction'='card_full'and(p_method<>'card'or p_model<>'full')then raise exception 'Kupon vrijedi samo za jednokratno plaćanje karticom.';end if;
 select jsonb_build_object('enabled',enabled,'percent_bps',percent_bps,'fixed_cents',fixed_cents)into policy from public.payment_processing_settings where id;
 plan:=public.processing_plan((price->>'total')::integer,p_method,p_model,policy);
 return price||jsonb_build_object('payment_total',(plan->>'total')::integer,'processing_fee',(plan->>'fee')::integer,'payment_installments',plan->'installments','processing_ready',true);
end$$;
revoke all on function public.cart_payment_pricing(text,text,text)from public,anon;
grant execute on function public.cart_payment_pricing(text,text,text)to authenticated;
-- Starom prikazu ne smije se dodati trošak koji nije prikazao prije potvrde.
do $$begin if to_regprocedure('public.checkout_cart_order_before_processing_confirmation(uuid,text,text,timestamptz,text,text,jsonb,text)')is null then
 alter function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)rename to checkout_cart_order_before_processing_confirmation;
end if;end$$;
revoke all on function public.checkout_cart_order_before_processing_confirmation(uuid,text,text,timestamptz,text,text,jsonb,text)from public,anon,authenticated;
create or replace function public.checkout_cart_order(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb default '{}',p_promo text default null)returns uuid language plpgsql security definer set search_path=public as $$declare oid uuid;begin
 perform public.assert_user();
 select id into oid from public.orders where user_id=auth.uid()and checkout_request_id=p_request;if found then return oid;end if;
 if p_method in('card','google_pay','apple_pay','paypal')and exists(select 1 from public.payment_processing_settings where id and enabled)then raise exception 'Obračun plaćanja je nadograđen. Osvježite košaricu, pregledajte ukupni iznos i ponovno potvrdite narudžbu.';end if;
 return public.checkout_cart_order_before_processing_confirmation(p_request,p_title,p_description,p_due,p_method,p_model,p_details,p_promo);
end$$;
revoke all on function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)from public,anon;
grant execute on function public.checkout_cart_order(uuid,text,text,timestamptz,text,text,jsonb,text)to authenticated;

create or replace function public.checkout_cart_payment(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb,p_promo text,p_expected_total integer)returns uuid language plpgsql security definer set search_path=public as $$
declare oid uuid;price jsonb;begin
 perform public.assert_user();
 select id into oid from public.orders where user_id=auth.uid()and checkout_request_id=p_request;if found then return oid;end if;
 -- Zaključavanje istog retka postavki sprječava promjenu naknade između pregleda i snimke.
 perform 1 from public.payment_processing_settings where id for share;
 price:=public.cart_payment_pricing(p_promo,p_method,p_model);
 if p_expected_total is distinct from(price->>'payment_total')::integer then raise exception 'Ukupni iznos je promijenjen. Osvježite sažetak i ponovno potvrdite narudžbu.';end if;
 oid:=public.checkout_cart_order_before_processing_confirmation(p_request,p_title,p_description,p_due,p_method,p_model,p_details,p_promo);
 if(select total_cents from public.orders where id=oid)is distinct from p_expected_total then raise exception 'Cijena je promijenjena tijekom potvrde. Ponovno pregledajte košaricu.';end if;
 return oid;
end$$;
revoke all on function public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)from public,anon;
grant execute on function public.checkout_cart_payment(uuid,text,text,timestamptz,text,text,jsonb,text,integer)to authenticated;
NOTIFY pgrst,'reload schema';

-- Konačna cijena individualne ponude vidljiva je prije prihvaćanja, uz njezinu snimku pravila.
create or replace function public.quote_payment_pricing(p_quote uuid,p_model text default 'full')returns jsonb language plpgsql security definer set search_path=public as $$
declare q public.quotes;o public.orders;begin
 perform public.assert_user();select * into q from public.quotes where id=p_quote;
 select * into o from public.orders where id=q.order_id and user_id=auth.uid();
 if o.id is null or o.status<>'quote_sent'or q.accepted_at is not null or q.rejected_at is not null or q.expires_at<=now()or q.version<>(select max(version)from public.quotes where order_id=q.order_id)then raise exception 'Ponuda nije dostupna.';end if;
 if p_model not in('full','split')or(p_model='split'and(not q.split_enabled or q.total_cents<200))then raise exception 'Model plaćanja nije dostupan.';end if;
 return public.processing_plan(q.total_cents,o.payment_method,p_model,o.processing_policy);
end$$;
revoke all on function public.quote_payment_pricing(uuid,text)from public,anon;
grant execute on function public.quote_payment_pricing(uuid,text)to authenticated;
NOTIFY pgrst,'reload schema';
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Obračun troškova plaćanja spreman. Postojeće narudžbe i cjenik ostaju sačuvani.'AS rezultat;
