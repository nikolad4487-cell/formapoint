-- FormaPoint 022: Aircash i PayPal. Nakon nadogradnje 020; kompatibilno s 021.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.checkout_cart_order_before_scheduled_prices(uuid,text,text,timestamp with time zone,text,text,jsonb,text)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 020.';END IF;END$guard$;
-- Aircash manual transfers and PayPal through Stripe Checkout.
alter table public.site_settings add column if not exists aircash_enabled boolean not null default false;
alter table public.business_settings add column if not exists aircash_recipient text,add column if not exists aircash_phone text,add column if not exists aircash_instructions text;
alter table public.business_settings drop constraint if exists aircash_details_lengths;
alter table public.business_settings add constraint aircash_details_lengths check(length(coalesce(aircash_recipient,''))<=200 and length(coalesce(aircash_phone,''))<=40 and length(coalesce(aircash_instructions,''))<=2000);
alter table public.orders add column if not exists aircash_instructions jsonb;
alter table public.orders drop constraint orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check(payment_method in('card','google_pay','apple_pay','bank','aircash','paypal'));
alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check check(provider in('stripe','bank','aircash'));
alter table public.payment_methods drop constraint payment_methods_provider_check,drop constraint payment_methods_adapter_check;
alter table public.payment_methods add constraint payment_methods_provider_check check(provider in('stripe','bank','aircash','unconnected'));
alter table public.payment_methods add constraint payment_methods_adapter_check check((provider='stripe'and code in('visa','mastercard','apple_pay','google_pay','paypal'))or(provider='bank'and code='iban')or(provider='aircash'and code='aircash')or(provider='unconnected'and not enabled));

-- Keep existing custom icons and IDs. Aircash stays disabled until its recipient is configured.
do $$declare c text;pid uuid;begin
 foreach c in array array['paypal','aircash']loop
  if not exists(select 1 from public.payment_methods where code=c)then
   select id into pid from public.payment_methods where provider='unconnected'and lower(trim(name))=c order by(icon_url is null),created_at limit 1;
   if pid is not null then update public.payment_methods set code=c,provider=case when c='paypal'then'stripe'else'aircash'end,enabled=false,verified=(c='aircash')where id=pid;
   else insert into public.payment_methods(code,name,provider,verified)values(c,case when c='paypal'then'PayPal'else'Aircash'end,case when c='paypal'then'stripe'else'aircash'end,c='aircash');end if;
  end if;
 end loop;
end$$;

-- Owner confirmed that PayPal is connected to Stripe. Do not undo later manual disabling.
do $$begin
 if not exists(select 1 from supabase_migrations.schema_migrations where version='202611280022')then
  update public.payment_methods set enabled=true,verified=true where code='paypal'and provider='stripe';
 end if;
end$$;

create or replace function public.aircash_method_guard()returns trigger language plpgsql security definer set search_path=public as $$begin
 if tg_op='UPDATE'and old.provider='aircash'and(new.provider<>'aircash'or new.code<>'aircash')then raise exception 'Aircash možete sakriti ili ukloniti; vrsta se ne mijenja';end if;
 if new.provider='aircash'and new.enabled is distinct from(select aircash_enabled from public.site_settings where id=true)then raise exception 'Aircash uključite kroz postavke Aircash uplate';end if;return new;
end$$;
drop trigger if exists aircash_method_guard on public.payment_methods;
create trigger aircash_method_guard before insert or update on public.payment_methods for each row execute function public.aircash_method_guard();
create or replace function public.sync_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.aircash_enabled then
  if not exists(select 1 from public.business_settings where id=true and length(trim(coalesce(aircash_recipient,'')))between 2 and 200 and coalesce(aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$')then raise exception 'Najprije spremite Aircash primatelja i broj telefona';end if;
  insert into public.payment_methods(code,name,provider,enabled,verified)values('aircash','Aircash','aircash',true,true)on conflict(code)do update set enabled=true,verified=true;
 else update public.payment_methods set enabled=false where code='aircash'and provider='aircash';end if;return new;
end$$;
drop trigger if exists sync_aircash_method on public.site_settings;
create trigger sync_aircash_method after update of aircash_enabled on public.site_settings for each row execute function public.sync_aircash_method();
create or replace function public.removed_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if old.provider='aircash'then update public.site_settings set aircash_enabled=false where id=true;end if;return old;
end$$;
drop trigger if exists removed_aircash_method on public.payment_methods;
create trigger removed_aircash_method after delete on public.payment_methods for each row execute function public.removed_aircash_method();
create or replace function public.configure_aircash_method(p_enabled boolean)returns void language plpgsql security definer set search_path=public as $$begin
 perform public.assert_admin();if p_enabled is null then raise exception 'Odaberite uključivanje ili isključivanje Aircasha';end if;
 insert into public.payment_methods(code,name,provider,enabled,verified)select 'aircash','Aircash','aircash',aircash_enabled,true from public.site_settings where id=true on conflict(code)do nothing;
 update public.site_settings set aircash_enabled=p_enabled where id=true;
end$$;
revoke all on function public.aircash_method_guard(),public.sync_aircash_method(),public.removed_aircash_method(),public.configure_aircash_method(boolean)from public,anon,authenticated;
grant execute on function public.configure_aircash_method(boolean)to authenticated;
drop policy payment_methods_public on public.payment_methods;
create policy payment_methods_public on public.payment_methods for select to anon,authenticated using(enabled and(
 (provider='stripe'and(code in('visa','mastercard')or verified))or(provider='bank'and code='iban'and exists(select 1 from public.site_settings where bank_enabled and not maintenance))or(provider='aircash'and code='aircash'and exists(select 1 from public.site_settings where aircash_enabled and not maintenance))));

create or replace function public.checkout_options()returns jsonb language plpgsql stable security definer set search_path=public as $$
declare s public.site_settings;b public.business_settings;begin
 perform public.assert_user();select * into s from public.site_settings where id=true;select * into b from public.business_settings where id=true;
 return jsonb_build_object('card',s.stripe_enabled and not s.maintenance,
 'google_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='google_pay'and provider='stripe'and enabled and verified),
 'apple_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='apple_pay'and provider='stripe'and enabled and verified),
 'paypal',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified),
 'bank',exists(select 1 from public.payment_methods where provider='bank'and code='iban'and enabled)and s.bank_enabled and not s.maintenance and coalesce(trim(b.iban),'')<>''and coalesce(trim(b.payment_recipient),'')<>'',
 'aircash',exists(select 1 from public.payment_methods where provider='aircash'and code='aircash'and enabled)and s.aircash_enabled and not s.maintenance and length(trim(coalesce(b.aircash_recipient,'')))between 2 and 200 and coalesce(b.aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$');
end$$;
revoke all on function public.checkout_options()from public,anon;
grant execute on function public.checkout_options()to authenticated;

-- BEGIN PAYMENT ADAPTERS
create or replace function public.checkout_cart_order_before_scheduled_prices(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb default '{}',p_promo text default null)returns uuid
language plpgsql security definer set search_path=public as $$
declare u uuid:=public.assert_user();c uuid;oid uuid;price jsonb;options jsonb;b public.business_settings;details jsonb:='{}';k text;v text;promo_id uuid;total integer;
begin
 if p_request is null then raise exception 'Nedostaje identifikator potvrde';end if;
 select id into oid from public.orders where user_id=u and checkout_request_id=p_request;if found then return oid;end if;
 select id into c from public.carts where user_id=u for update;
 select id into oid from public.orders where user_id=u and checkout_request_id=p_request;if found then return oid;end if;
 if c is null then raise exception 'Košarica je prazna';end if;
 perform public.rate_limit('cart-checkout:'||u,20,3600);
 if p_method is null or p_method not in('card','google_pay','apple_pay','bank','aircash','paypal')or p_model is null or p_model not in('full','split')or(p_method in('google_pay','apple_pay','paypal')and p_model<>'full')then raise exception 'Neispravan način plaćanja';end if;
 if p_due is null or p_due<=now()then raise exception 'Unesite budući rok isporuke';end if;
 if length(trim(p_title))not between 3 and 150 or length(trim(p_description))not between 10 and 10000 then raise exception 'Unesite naslov i detaljne upute';end if;
 if jsonb_typeof(p_details)is distinct from 'object'then raise exception 'Neispravni podaci narudžbe';end if;
 foreach k in array array['course','school','mentor','student','year','place']loop
  v:=trim(coalesce(p_details->>k,''));if length(v)>400 then raise exception 'Predugački podaci narudžbe';end if;details:=details||jsonb_build_object(k,v);
 end loop;
 if coalesce(details->>'course','')=''then raise exception 'Unesite predmet ili područje';end if;
 -- Zaključavanje artikala štiti cijene i dostupnost do završetka transakcije.
 perform s.id from public.services s join public.cart_items ci on ci.service_id=s.id where ci.cart_id=c order by s.id for share of s;
 perform v.id from public.service_variants v join public.cart_items ci on ci.variant_id=v.id where ci.cart_id=c order by v.id for share of v;
 if coalesce(trim(p_promo),'')<>''then
  select id into promo_id from public.promo_codes where code=upper(trim(p_promo))for update;
 end if;
 price:=public.cart_pricing(p_promo);total:=(price->>'total')::integer;
 if p_model='split'and not(price->>'split')::boolean then raise exception 'Plaćanje 50/50 nije dostupno za ovu košaricu';end if;
 if p_method in('bank','aircash')then select * into b from public.business_settings where id=true for share;end if;
 options:=public.checkout_options();if not coalesce((options->>p_method)::boolean,false)then raise exception 'Odabrani način plaćanja trenutačno nije dostupan';end if;
 insert into public.orders(user_id,title,description,total_cents,payment_model,due_at,status,payment_method,checkout_details,checkout_request_id,bank_instructions,aircash_instructions)
 values(u,trim(p_title),trim(p_description),total,p_model,p_due,'deposit_pending',p_method,details,p_request,
 case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end)returning id into oid;
 insert into public.order_items(order_id,service_id,variant_id,name,quantity,unit_cents)select oid,s.id,ci.variant_id,s.name,ci.quantity,case when ci.variant_id is null then s.price_cents else v.price_cents end from public.cart_items ci join public.services s on s.id=ci.service_id left join public.service_variants v on v.id=ci.variant_id where ci.cart_id=c;
 insert into public.payment_installments(order_id,installment,amount_cents)values(oid,1,case when p_model='split'then(total+1)/2 else total end);
 if p_model='split'then insert into public.payment_installments(order_id,installment,amount_cents)values(oid,2,total/2);end if;
 if promo_id is not null then insert into public.promo_code_uses(promo_id,user_id,order_id)values(promo_id,u,oid);end if;
 delete from public.cart_items where cart_id=c;
 return oid;
end$$;

create or replace function public.confirm_aircash_payment(p_order uuid,p_amount integer,p_reference text)returns uuid language plpgsql security definer set search_path=public as $$
declare o public.orders;i public.payment_installments;p public.payments;pid uuid;reference text;paid integer;a integer;
begin
 perform public.assert_admin();reference:='aircash:'||trim(p_reference);
 if p_reference is null or length(trim(p_reference))not between 6 and 150 then raise exception 'Unesite jedinstvenu referencu transakcije s Aircash evidencije transakcija (6–150 znakova)';end if;
 select * into o from public.orders where id=p_order for update;
 if not found or o.payment_method<>'aircash'then raise exception 'Narudžba nije za Aircash uplatu';end if;
 select * into p from public.payments where provider_payment_id=reference;
 if found then if p.order_id=p_order and p.amount_cents=p_amount and p.status='succeeded'then return p.id;end if;raise exception 'Ova Aircash transakcija već je evidentirana';end if;
 if o.status not in('deposit_pending','final_pending')then raise exception 'Narudžba trenutačno ne očekuje uplatu';end if;
 select * into i from public.payment_installments where order_id=o.id and installment=case when o.status='final_pending'then 2 else 1 end;
 if not found or p_amount is distinct from i.amount_cents then raise exception 'Iznos mora odgovarati cijelom iznosu trenutačne rate';end if;
 if exists(select 1 from public.payments where order_id=o.id and installment=i.installment and status in('pending','succeeded','refunded','partially_refunded'))then raise exception 'Uplata za ovu ratu već postoji';end if;
 select coalesce(max(attempt),0)+1 into a from public.payments where order_id=o.id and installment=i.installment;
 insert into public.payments(order_id,installment,amount_cents,provider,status,provider_payment_id,attempt)values(o.id,i.installment,p_amount,'aircash','succeeded',reference,a)returning id into pid;
 select coalesce(sum(amount_cents-refunded_cents),0)into paid from public.payments where order_id=o.id and status in('succeeded','refunded','partially_refunded');
 update public.orders set paid_cents=paid,status=case when status='deposit_pending'then 'ready'::public.order_state when status='final_pending'and paid>=total_cents then 'delivered'::public.order_state else status end where id=o.id;
 insert into public.audit_logs(actor_id,action,entity_id,details)values(auth.uid(),'aircash_payment.confirmed',pid::text,jsonb_build_object('order_id',o.id,'amount_cents',p_amount,'reference',trim(p_reference)));
 return pid;
end$$;

create or replace function public.reserve_checkout_payment(p_order uuid,p_user uuid)returns public.payments language plpgsql security definer set search_path=public as $$declare o public.orders;p public.payments;i public.payment_installments;a integer;begin if not exists(select 1 from public.site_settings where stripe_enabled and not maintenance)then raise exception 'Plaćanje nije aktivirano';end if;select * into o from public.orders where id=p_order and user_id=p_user for update;if not found or o.total_cents is null then raise exception 'Narudžba nije dostupna za plaćanje';end if;if o.payment_method in('bank','aircash')then raise exception 'Za ovu narudžbu odabrana je ručna uplata';end if;if o.payment_method='paypal'and not exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified)then raise exception 'PayPal nije aktiviran';end if;if o.status not in('deposit_pending','final_pending')then raise exception 'Uplata trenutačno nije potrebna';end if;select * into i from public.payment_installments where order_id=o.id and installment=case when o.status='final_pending'then 2 else 1 end;if not found or i.amount_cents<1 then raise exception 'Plan plaćanja ne postoji';end if;select * into p from public.payments where order_id=o.id and installment=i.installment and status in('pending','succeeded','partially_refunded','refunded');if found then if p.status<>'pending'then raise exception 'Uplata je već obrađena';end if;return p;end if;select coalesce(max(attempt),0)+1 into a from public.payments where order_id=o.id and installment=i.installment;insert into public.payments(order_id,installment,amount_cents,attempt)values(o.id,i.installment,i.amount_cents,a)returning * into p;return p;end$$;

create or replace function public.reserve_payment(p_order uuid,p_user uuid)returns public.payments language plpgsql security definer set search_path=public as $$begin
 if exists(select 1 from public.orders where id=p_order and user_id=p_user and payment_method='paypal')then raise exception 'PayPal zahtijeva novu funkciju checkout. Objavite nadogradnju naplate.';end if;
 return public.reserve_checkout_payment(p_order,p_user);
end$$;
create or replace function public.choose_order_payment(p_order uuid,p_method text)returns void language plpgsql security definer set search_path=public as $$
declare u uuid:=public.assert_user();o public.orders;b public.business_settings;options jsonb;
begin
 select * into o from public.orders where id=p_order and user_id=u for update;
 if not found or o.status<>'deposit_pending'or o.paid_cents<>0 then raise exception 'Način plaćanja sada se ne može promijeniti';end if;
 if p_method=o.payment_method then return;end if;
 if p_method is null or p_method not in('card','bank','google_pay','apple_pay','aircash','paypal')or(o.payment_model='split'and p_method in('google_pay','apple_pay','paypal'))then raise exception 'Neispravan način plaćanja';end if;
 if exists(select 1 from public.payments where order_id=o.id and status in('pending','succeeded','partially_refunded','refunded'))then raise exception 'Naplata je već pokrenuta. Prvo zatvorite postojeći pokušaj naplate.';end if;
 if p_method in('bank','aircash')then select * into b from public.business_settings where id=true for share;end if;
 options:=public.checkout_options();if not coalesce((options->>p_method)::boolean,false)then raise exception 'Način plaćanja nije dostupan';end if;
 update public.orders set payment_method=p_method,bank_instructions=case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,aircash_instructions=case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end where id=o.id;
end$$;

revoke all on function public.checkout_cart_order_before_scheduled_prices(uuid,text,text,timestamptz,text,text,jsonb,text),public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)from public,anon,authenticated;
grant execute on function public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)to service_role;
revoke all on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)from public,anon;
grant execute on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)to authenticated;
-- END PAYMENT ADAPTERS
NOTIFY pgrst,'reload schema';

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280022','aircash_paypal',ARRAY[$source$-- Aircash manual transfers and PayPal through Stripe Checkout.
alter table public.site_settings add column if not exists aircash_enabled boolean not null default false;
alter table public.business_settings add column if not exists aircash_recipient text,add column if not exists aircash_phone text,add column if not exists aircash_instructions text;
alter table public.business_settings drop constraint if exists aircash_details_lengths;
alter table public.business_settings add constraint aircash_details_lengths check(length(coalesce(aircash_recipient,''))<=200 and length(coalesce(aircash_phone,''))<=40 and length(coalesce(aircash_instructions,''))<=2000);
alter table public.orders add column if not exists aircash_instructions jsonb;
alter table public.orders drop constraint orders_payment_method_check;
alter table public.orders add constraint orders_payment_method_check check(payment_method in('card','google_pay','apple_pay','bank','aircash','paypal'));
alter table public.payments drop constraint payments_provider_check;
alter table public.payments add constraint payments_provider_check check(provider in('stripe','bank','aircash'));
alter table public.payment_methods drop constraint payment_methods_provider_check,drop constraint payment_methods_adapter_check;
alter table public.payment_methods add constraint payment_methods_provider_check check(provider in('stripe','bank','aircash','unconnected'));
alter table public.payment_methods add constraint payment_methods_adapter_check check((provider='stripe'and code in('visa','mastercard','apple_pay','google_pay','paypal'))or(provider='bank'and code='iban')or(provider='aircash'and code='aircash')or(provider='unconnected'and not enabled));

-- Keep existing custom icons and IDs. Aircash stays disabled until its recipient is configured.
do $$declare c text;pid uuid;begin
 foreach c in array array['paypal','aircash']loop
  if not exists(select 1 from public.payment_methods where code=c)then
   select id into pid from public.payment_methods where provider='unconnected'and lower(trim(name))=c order by(icon_url is null),created_at limit 1;
   if pid is not null then update public.payment_methods set code=c,provider=case when c='paypal'then'stripe'else'aircash'end,enabled=false,verified=(c='aircash')where id=pid;
   else insert into public.payment_methods(code,name,provider,verified)values(c,case when c='paypal'then'PayPal'else'Aircash'end,case when c='paypal'then'stripe'else'aircash'end,c='aircash');end if;
  end if;
 end loop;
end$$;

-- Owner confirmed that PayPal is connected to Stripe. Do not undo later manual disabling.
do $$begin
 if not exists(select 1 from supabase_migrations.schema_migrations where version='202611280022')then
  update public.payment_methods set enabled=true,verified=true where code='paypal'and provider='stripe';
 end if;
end$$;

create or replace function public.aircash_method_guard()returns trigger language plpgsql security definer set search_path=public as $$begin
 if tg_op='UPDATE'and old.provider='aircash'and(new.provider<>'aircash'or new.code<>'aircash')then raise exception 'Aircash možete sakriti ili ukloniti; vrsta se ne mijenja';end if;
 if new.provider='aircash'and new.enabled is distinct from(select aircash_enabled from public.site_settings where id=true)then raise exception 'Aircash uključite kroz postavke Aircash uplate';end if;return new;
end$$;
drop trigger if exists aircash_method_guard on public.payment_methods;
create trigger aircash_method_guard before insert or update on public.payment_methods for each row execute function public.aircash_method_guard();
create or replace function public.sync_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.aircash_enabled then
  if not exists(select 1 from public.business_settings where id=true and length(trim(coalesce(aircash_recipient,'')))between 2 and 200 and coalesce(aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$')then raise exception 'Najprije spremite Aircash primatelja i broj telefona';end if;
  insert into public.payment_methods(code,name,provider,enabled,verified)values('aircash','Aircash','aircash',true,true)on conflict(code)do update set enabled=true,verified=true;
 else update public.payment_methods set enabled=false where code='aircash'and provider='aircash';end if;return new;
end$$;
drop trigger if exists sync_aircash_method on public.site_settings;
create trigger sync_aircash_method after update of aircash_enabled on public.site_settings for each row execute function public.sync_aircash_method();
create or replace function public.removed_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if old.provider='aircash'then update public.site_settings set aircash_enabled=false where id=true;end if;return old;
end$$;
drop trigger if exists removed_aircash_method on public.payment_methods;
create trigger removed_aircash_method after delete on public.payment_methods for each row execute function public.removed_aircash_method();
create or replace function public.configure_aircash_method(p_enabled boolean)returns void language plpgsql security definer set search_path=public as $$begin
 perform public.assert_admin();if p_enabled is null then raise exception 'Odaberite uključivanje ili isključivanje Aircasha';end if;
 insert into public.payment_methods(code,name,provider,enabled,verified)select 'aircash','Aircash','aircash',aircash_enabled,true from public.site_settings where id=true on conflict(code)do nothing;
 update public.site_settings set aircash_enabled=p_enabled where id=true;
end$$;
revoke all on function public.aircash_method_guard(),public.sync_aircash_method(),public.removed_aircash_method(),public.configure_aircash_method(boolean)from public,anon,authenticated;
grant execute on function public.configure_aircash_method(boolean)to authenticated;
drop policy payment_methods_public on public.payment_methods;
create policy payment_methods_public on public.payment_methods for select to anon,authenticated using(enabled and(
 (provider='stripe'and(code in('visa','mastercard')or verified))or(provider='bank'and code='iban'and exists(select 1 from public.site_settings where bank_enabled and not maintenance))or(provider='aircash'and code='aircash'and exists(select 1 from public.site_settings where aircash_enabled and not maintenance))));

create or replace function public.checkout_options()returns jsonb language plpgsql stable security definer set search_path=public as $$
declare s public.site_settings;b public.business_settings;begin
 perform public.assert_user();select * into s from public.site_settings where id=true;select * into b from public.business_settings where id=true;
 return jsonb_build_object('card',s.stripe_enabled and not s.maintenance,
 'google_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='google_pay'and provider='stripe'and enabled and verified),
 'apple_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='apple_pay'and provider='stripe'and enabled and verified),
 'paypal',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified),
 'bank',exists(select 1 from public.payment_methods where provider='bank'and code='iban'and enabled)and s.bank_enabled and not s.maintenance and coalesce(trim(b.iban),'')<>''and coalesce(trim(b.payment_recipient),'')<>'',
 'aircash',exists(select 1 from public.payment_methods where provider='aircash'and code='aircash'and enabled)and s.aircash_enabled and not s.maintenance and length(trim(coalesce(b.aircash_recipient,'')))between 2 and 200 and coalesce(b.aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$');
end$$;
revoke all on function public.checkout_options()from public,anon;
grant execute on function public.checkout_options()to authenticated;

-- BEGIN PAYMENT ADAPTERS
create or replace function public.checkout_cart_order_before_scheduled_prices(p_request uuid,p_title text,p_description text,p_due timestamptz,p_method text,p_model text,p_details jsonb default '{}',p_promo text default null)returns uuid
language plpgsql security definer set search_path=public as $$
declare u uuid:=public.assert_user();c uuid;oid uuid;price jsonb;options jsonb;b public.business_settings;details jsonb:='{}';k text;v text;promo_id uuid;total integer;
begin
 if p_request is null then raise exception 'Nedostaje identifikator potvrde';end if;
 select id into oid from public.orders where user_id=u and checkout_request_id=p_request;if found then return oid;end if;
 select id into c from public.carts where user_id=u for update;
 select id into oid from public.orders where user_id=u and checkout_request_id=p_request;if found then return oid;end if;
 if c is null then raise exception 'Košarica je prazna';end if;
 perform public.rate_limit('cart-checkout:'||u,20,3600);
 if p_method is null or p_method not in('card','google_pay','apple_pay','bank','aircash','paypal')or p_model is null or p_model not in('full','split')or(p_method in('google_pay','apple_pay','paypal')and p_model<>'full')then raise exception 'Neispravan način plaćanja';end if;
 if p_due is null or p_due<=now()then raise exception 'Unesite budući rok isporuke';end if;
 if length(trim(p_title))not between 3 and 150 or length(trim(p_description))not between 10 and 10000 then raise exception 'Unesite naslov i detaljne upute';end if;
 if jsonb_typeof(p_details)is distinct from 'object'then raise exception 'Neispravni podaci narudžbe';end if;
 foreach k in array array['course','school','mentor','student','year','place']loop
  v:=trim(coalesce(p_details->>k,''));if length(v)>400 then raise exception 'Predugački podaci narudžbe';end if;details:=details||jsonb_build_object(k,v);
 end loop;
 if coalesce(details->>'course','')=''then raise exception 'Unesite predmet ili područje';end if;
 -- Zaključavanje artikala štiti cijene i dostupnost do završetka transakcije.
 perform s.id from public.services s join public.cart_items ci on ci.service_id=s.id where ci.cart_id=c order by s.id for share of s;
 perform v.id from public.service_variants v join public.cart_items ci on ci.variant_id=v.id where ci.cart_id=c order by v.id for share of v;
 if coalesce(trim(p_promo),'')<>''then
  select id into promo_id from public.promo_codes where code=upper(trim(p_promo))for update;
 end if;
 price:=public.cart_pricing(p_promo);total:=(price->>'total')::integer;
 if p_model='split'and not(price->>'split')::boolean then raise exception 'Plaćanje 50/50 nije dostupno za ovu košaricu';end if;
 if p_method in('bank','aircash')then select * into b from public.business_settings where id=true for share;end if;
 options:=public.checkout_options();if not coalesce((options->>p_method)::boolean,false)then raise exception 'Odabrani način plaćanja trenutačno nije dostupan';end if;
 insert into public.orders(user_id,title,description,total_cents,payment_model,due_at,status,payment_method,checkout_details,checkout_request_id,bank_instructions,aircash_instructions)
 values(u,trim(p_title),trim(p_description),total,p_model,p_due,'deposit_pending',p_method,details,p_request,
 case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end)returning id into oid;
 insert into public.order_items(order_id,service_id,variant_id,name,quantity,unit_cents)select oid,s.id,ci.variant_id,s.name,ci.quantity,case when ci.variant_id is null then s.price_cents else v.price_cents end from public.cart_items ci join public.services s on s.id=ci.service_id left join public.service_variants v on v.id=ci.variant_id where ci.cart_id=c;
 insert into public.payment_installments(order_id,installment,amount_cents)values(oid,1,case when p_model='split'then(total+1)/2 else total end);
 if p_model='split'then insert into public.payment_installments(order_id,installment,amount_cents)values(oid,2,total/2);end if;
 if promo_id is not null then insert into public.promo_code_uses(promo_id,user_id,order_id)values(promo_id,u,oid);end if;
 delete from public.cart_items where cart_id=c;
 return oid;
end$$;

create or replace function public.confirm_aircash_payment(p_order uuid,p_amount integer,p_reference text)returns uuid language plpgsql security definer set search_path=public as $$
declare o public.orders;i public.payment_installments;p public.payments;pid uuid;reference text;paid integer;a integer;
begin
 perform public.assert_admin();reference:='aircash:'||trim(p_reference);
 if p_reference is null or length(trim(p_reference))not between 6 and 150 then raise exception 'Unesite jedinstvenu referencu transakcije s Aircash evidencije transakcija (6–150 znakova)';end if;
 select * into o from public.orders where id=p_order for update;
 if not found or o.payment_method<>'aircash'then raise exception 'Narudžba nije za Aircash uplatu';end if;
 select * into p from public.payments where provider_payment_id=reference;
 if found then if p.order_id=p_order and p.amount_cents=p_amount and p.status='succeeded'then return p.id;end if;raise exception 'Ova Aircash transakcija već je evidentirana';end if;
 if o.status not in('deposit_pending','final_pending')then raise exception 'Narudžba trenutačno ne očekuje uplatu';end if;
 select * into i from public.payment_installments where order_id=o.id and installment=case when o.status='final_pending'then 2 else 1 end;
 if not found or p_amount is distinct from i.amount_cents then raise exception 'Iznos mora odgovarati cijelom iznosu trenutačne rate';end if;
 if exists(select 1 from public.payments where order_id=o.id and installment=i.installment and status in('pending','succeeded','refunded','partially_refunded'))then raise exception 'Uplata za ovu ratu već postoji';end if;
 select coalesce(max(attempt),0)+1 into a from public.payments where order_id=o.id and installment=i.installment;
 insert into public.payments(order_id,installment,amount_cents,provider,status,provider_payment_id,attempt)values(o.id,i.installment,p_amount,'aircash','succeeded',reference,a)returning id into pid;
 select coalesce(sum(amount_cents-refunded_cents),0)into paid from public.payments where order_id=o.id and status in('succeeded','refunded','partially_refunded');
 update public.orders set paid_cents=paid,status=case when status='deposit_pending'then 'ready'::public.order_state when status='final_pending'and paid>=total_cents then 'delivered'::public.order_state else status end where id=o.id;
 insert into public.audit_logs(actor_id,action,entity_id,details)values(auth.uid(),'aircash_payment.confirmed',pid::text,jsonb_build_object('order_id',o.id,'amount_cents',p_amount,'reference',trim(p_reference)));
 return pid;
end$$;

create or replace function public.reserve_checkout_payment(p_order uuid,p_user uuid)returns public.payments language plpgsql security definer set search_path=public as $$declare o public.orders;p public.payments;i public.payment_installments;a integer;begin if not exists(select 1 from public.site_settings where stripe_enabled and not maintenance)then raise exception 'Plaćanje nije aktivirano';end if;select * into o from public.orders where id=p_order and user_id=p_user for update;if not found or o.total_cents is null then raise exception 'Narudžba nije dostupna za plaćanje';end if;if o.payment_method in('bank','aircash')then raise exception 'Za ovu narudžbu odabrana je ručna uplata';end if;if o.payment_method='paypal'and not exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified)then raise exception 'PayPal nije aktiviran';end if;if o.status not in('deposit_pending','final_pending')then raise exception 'Uplata trenutačno nije potrebna';end if;select * into i from public.payment_installments where order_id=o.id and installment=case when o.status='final_pending'then 2 else 1 end;if not found or i.amount_cents<1 then raise exception 'Plan plaćanja ne postoji';end if;select * into p from public.payments where order_id=o.id and installment=i.installment and status in('pending','succeeded','partially_refunded','refunded');if found then if p.status<>'pending'then raise exception 'Uplata je već obrađena';end if;return p;end if;select coalesce(max(attempt),0)+1 into a from public.payments where order_id=o.id and installment=i.installment;insert into public.payments(order_id,installment,amount_cents,attempt)values(o.id,i.installment,i.amount_cents,a)returning * into p;return p;end$$;

create or replace function public.reserve_payment(p_order uuid,p_user uuid)returns public.payments language plpgsql security definer set search_path=public as $$begin
 if exists(select 1 from public.orders where id=p_order and user_id=p_user and payment_method='paypal')then raise exception 'PayPal zahtijeva novu funkciju checkout. Objavite nadogradnju naplate.';end if;
 return public.reserve_checkout_payment(p_order,p_user);
end$$;
create or replace function public.choose_order_payment(p_order uuid,p_method text)returns void language plpgsql security definer set search_path=public as $$
declare u uuid:=public.assert_user();o public.orders;b public.business_settings;options jsonb;
begin
 select * into o from public.orders where id=p_order and user_id=u for update;
 if not found or o.status<>'deposit_pending'or o.paid_cents<>0 then raise exception 'Način plaćanja sada se ne može promijeniti';end if;
 if p_method=o.payment_method then return;end if;
 if p_method is null or p_method not in('card','bank','google_pay','apple_pay','aircash','paypal')or(o.payment_model='split'and p_method in('google_pay','apple_pay','paypal'))then raise exception 'Neispravan način plaćanja';end if;
 if exists(select 1 from public.payments where order_id=o.id and status in('pending','succeeded','partially_refunded','refunded'))then raise exception 'Naplata je već pokrenuta. Prvo zatvorite postojeći pokušaj naplate.';end if;
 if p_method in('bank','aircash')then select * into b from public.business_settings where id=true for share;end if;
 options:=public.checkout_options();if not coalesce((options->>p_method)::boolean,false)then raise exception 'Način plaćanja nije dostupan';end if;
 update public.orders set payment_method=p_method,bank_instructions=case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,aircash_instructions=case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions)end where id=o.id;
end$$;

revoke all on function public.checkout_cart_order_before_scheduled_prices(uuid,text,text,timestamptz,text,text,jsonb,text),public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)from public,anon,authenticated;
grant execute on function public.reserve_payment(uuid,uuid),public.reserve_checkout_payment(uuid,uuid)to service_role;
revoke all on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)from public,anon;
grant execute on function public.confirm_aircash_payment(uuid,integer,text),public.choose_order_payment(uuid,text)to authenticated;
-- END PAYMENT ADAPTERS
NOTIFY pgrst,'reload schema';
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT code,name,provider,enabled FROM public.payment_methods WHERE code IN('aircash','paypal');
