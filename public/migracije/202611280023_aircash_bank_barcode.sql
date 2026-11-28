-- FormaPoint 023: Aircash IBAN, model, obavezni poziv na broj i barkod. Nakon 022.
BEGIN;
DO $guard$BEGIN IF to_regprocedure('public.configure_aircash_method(boolean)')IS NULL THEN RAISE EXCEPTION 'Prvo primijenite nadogradnju 022.';END IF;END$guard$;
-- Aircash account top-up by bank transfer or a private uploaded barcode.
alter table public.business_settings
 add column if not exists aircash_iban text,
 add column if not exists aircash_model text,
 add column if not exists aircash_reference text,
 add column if not exists aircash_bank_recipient text,
 add column if not exists aircash_barcode_path text;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('payment-barcodes','payment-barcodes',false,5242880,array['image/png','image/jpeg','image/webp'])
 on conflict(id)do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists payment_barcodes_admin_insert on storage.objects;
create policy payment_barcodes_admin_insert on storage.objects for insert to authenticated with check(bucket_id='payment-barcodes'and public.is_admin()and name~'^aircash/[0-9a-f-]{36}\.(png|jpg|webp)$');
drop policy if exists payment_barcodes_read on storage.objects;
create policy payment_barcodes_read on storage.objects for select to authenticated using(bucket_id='payment-barcodes'and(public.is_admin()or exists(select 1 from public.orders o where o.user_id=auth.uid()and o.payment_method='aircash'and o.aircash_instructions->>'barcode_path'=storage.objects.name)));
drop policy if exists payment_barcodes_admin_delete on storage.objects;
create policy payment_barcodes_admin_delete on storage.objects for delete to authenticated using(bucket_id='payment-barcodes'and public.is_admin());

create or replace function public.validate_aircash_transfer()returns trigger language plpgsql security definer set search_path=public as $$
declare chars text;digit text;i integer;rest integer:=0;begin
 new.aircash_iban:=upper(regexp_replace(coalesce(new.aircash_iban,''),'[[:space:]]','','g'));
 new.aircash_model:=upper(trim(coalesce(new.aircash_model,'')));
 if new.aircash_model~'^[0-9]{2}$'then new.aircash_model:='HR'||new.aircash_model;end if;
 new.aircash_reference:=trim(coalesce(new.aircash_reference,''));
 if length(new.aircash_model)>4 or length(new.aircash_reference)>35 or new.aircash_reference~'[[:cntrl:]]'then raise exception 'Provjerite model i poziv na broj Aircash uplate';end if;
 if length(coalesce(new.aircash_bank_recipient,''))>200 then raise exception 'Predugačak primatelj Aircash IBAN uplate';end if;
 if new.aircash_iban<>''then
  if length(new.aircash_iban)>34 or new.aircash_iban!~'^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'then raise exception 'Unesite valjan Aircash IBAN';end if;
  chars:=substr(new.aircash_iban,5)||substr(new.aircash_iban,1,4);
  for i in 1..length(chars)loop
   digit:=substr(chars,i,1);
   if digit~'[A-Z]'then digit:=(ascii(digit)-55)::text;end if;
   rest:=((rest::text||digit)::integer)%97;
  end loop;
  if rest<>1 then raise exception 'Unesite valjan Aircash IBAN';end if;
  if new.aircash_model!~'^HR[0-9]{2}$'then raise exception 'Unesite model Aircash uplate, npr. HR00';end if;
  if length(new.aircash_reference)not between 1 and 35 or new.aircash_reference~'[[:cntrl:]]'then raise exception 'Poziv na broj Aircash uplate je obavezan (do 35 znakova)';end if;
 end if;
 if nullif(new.aircash_barcode_path,'')is not null then
  if new.aircash_iban=''then raise exception 'Uz barkod unesite Aircash IBAN, model i obavezni poziv na broj';end if;
  if new.aircash_barcode_path!~'^aircash/[0-9a-f-]{36}\.(png|jpg|webp)$'or not exists(select 1 from storage.objects where bucket_id='payment-barcodes'and name=new.aircash_barcode_path)then raise exception 'Najprije učitajte sliku Aircash barkoda';end if;
 end if;
 if exists(select 1 from public.site_settings where id=true and aircash_enabled)and not(
  length(trim(coalesce(new.aircash_recipient,'')))between 2 and 200 and(
   coalesce(new.aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$'or new.aircash_iban<>''))then
  raise exception 'Za aktivni Aircash sačuvajte primatelja i barem telefon ili potpune podatke za IBAN uplatu';
 end if;
 return new;
end$$;
drop trigger if exists validate_aircash_transfer on public.business_settings;
create trigger validate_aircash_transfer before insert or update on public.business_settings for each row execute function public.validate_aircash_transfer();
revoke all on function public.validate_aircash_transfer()from public,anon,authenticated;

create or replace function public.aircash_details_ready()returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.business_settings where id=true and length(trim(coalesce(aircash_recipient,'')))between 2 and 200 and(
 coalesce(aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$'or(coalesce(aircash_iban,'')<>''and coalesce(aircash_model,'')~'^HR[0-9]{2}$'and length(trim(coalesce(aircash_reference,'')))between 1 and 35)))
$$;
revoke all on function public.aircash_details_ready()from public,anon,authenticated;

-- BEGIN TRANSFER ADAPTERS
create or replace function public.sync_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.aircash_enabled then
  if not public.aircash_details_ready()then raise exception 'Najprije spremite primatelja i Aircash telefon ili potpune podatke za IBAN uplatu';end if;
  insert into public.payment_methods(code,name,provider,enabled,verified)values('aircash','Aircash','aircash',true,true)on conflict(code)do update set enabled=true,verified=true;
 else update public.payment_methods set enabled=false where code='aircash'and provider='aircash';end if;return new;
end$$;
create or replace function public.checkout_options()returns jsonb language plpgsql stable security definer set search_path=public as $$
declare s public.site_settings;b public.business_settings;begin
 perform public.assert_user();select * into s from public.site_settings where id=true;select * into b from public.business_settings where id=true;
 return jsonb_build_object('card',s.stripe_enabled and not s.maintenance,
 'google_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='google_pay'and provider='stripe'and enabled and verified),
 'apple_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='apple_pay'and provider='stripe'and enabled and verified),
 'paypal',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified),
 'bank',exists(select 1 from public.payment_methods where provider='bank'and code='iban'and enabled)and s.bank_enabled and not s.maintenance and coalesce(trim(b.iban),'')<>''and coalesce(trim(b.payment_recipient),'')<>'',
 'aircash',exists(select 1 from public.payment_methods where provider='aircash'and code='aircash'and enabled)and s.aircash_enabled and not s.maintenance and public.aircash_details_ready());
end$$;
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
 case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions,'iban',b.aircash_iban,'model',b.aircash_model,'reference',b.aircash_reference,'bank_recipient',coalesce(nullif(trim(b.aircash_bank_recipient),''),b.aircash_recipient),'barcode_path',b.aircash_barcode_path)end)returning id into oid;
 insert into public.order_items(order_id,service_id,variant_id,name,quantity,unit_cents)select oid,s.id,ci.variant_id,s.name,ci.quantity,case when ci.variant_id is null then s.price_cents else v.price_cents end from public.cart_items ci join public.services s on s.id=ci.service_id left join public.service_variants v on v.id=ci.variant_id where ci.cart_id=c;
 insert into public.payment_installments(order_id,installment,amount_cents)values(oid,1,case when p_model='split'then(total+1)/2 else total end);
 if p_model='split'then insert into public.payment_installments(order_id,installment,amount_cents)values(oid,2,total/2);end if;
 if promo_id is not null then insert into public.promo_code_uses(promo_id,user_id,order_id)values(promo_id,u,oid);end if;
 delete from public.cart_items where cart_id=c;
 return oid;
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
 update public.orders set payment_method=p_method,bank_instructions=case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,aircash_instructions=case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions,'iban',b.aircash_iban,'model',b.aircash_model,'reference',b.aircash_reference,'bank_recipient',coalesce(nullif(trim(b.aircash_bank_recipient),''),b.aircash_recipient),'barcode_path',b.aircash_barcode_path)end where id=o.id;
end$$;
-- END TRANSFER ADAPTERS
NOTIFY pgrst,'reload schema';

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202611280023','aircash_bank_barcode',ARRAY[$source$-- Aircash account top-up by bank transfer or a private uploaded barcode.
alter table public.business_settings
 add column if not exists aircash_iban text,
 add column if not exists aircash_model text,
 add column if not exists aircash_reference text,
 add column if not exists aircash_bank_recipient text,
 add column if not exists aircash_barcode_path text;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('payment-barcodes','payment-barcodes',false,5242880,array['image/png','image/jpeg','image/webp'])
 on conflict(id)do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists payment_barcodes_admin_insert on storage.objects;
create policy payment_barcodes_admin_insert on storage.objects for insert to authenticated with check(bucket_id='payment-barcodes'and public.is_admin()and name~'^aircash/[0-9a-f-]{36}\.(png|jpg|webp)$');
drop policy if exists payment_barcodes_read on storage.objects;
create policy payment_barcodes_read on storage.objects for select to authenticated using(bucket_id='payment-barcodes'and(public.is_admin()or exists(select 1 from public.orders o where o.user_id=auth.uid()and o.payment_method='aircash'and o.aircash_instructions->>'barcode_path'=storage.objects.name)));
drop policy if exists payment_barcodes_admin_delete on storage.objects;
create policy payment_barcodes_admin_delete on storage.objects for delete to authenticated using(bucket_id='payment-barcodes'and public.is_admin());

create or replace function public.validate_aircash_transfer()returns trigger language plpgsql security definer set search_path=public as $$
declare chars text;digit text;i integer;rest integer:=0;begin
 new.aircash_iban:=upper(regexp_replace(coalesce(new.aircash_iban,''),'[[:space:]]','','g'));
 new.aircash_model:=upper(trim(coalesce(new.aircash_model,'')));
 if new.aircash_model~'^[0-9]{2}$'then new.aircash_model:='HR'||new.aircash_model;end if;
 new.aircash_reference:=trim(coalesce(new.aircash_reference,''));
 if length(new.aircash_model)>4 or length(new.aircash_reference)>35 or new.aircash_reference~'[[:cntrl:]]'then raise exception 'Provjerite model i poziv na broj Aircash uplate';end if;
 if length(coalesce(new.aircash_bank_recipient,''))>200 then raise exception 'Predugačak primatelj Aircash IBAN uplate';end if;
 if new.aircash_iban<>''then
  if length(new.aircash_iban)>34 or new.aircash_iban!~'^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'then raise exception 'Unesite valjan Aircash IBAN';end if;
  chars:=substr(new.aircash_iban,5)||substr(new.aircash_iban,1,4);
  for i in 1..length(chars)loop
   digit:=substr(chars,i,1);
   if digit~'[A-Z]'then digit:=(ascii(digit)-55)::text;end if;
   rest:=((rest::text||digit)::integer)%97;
  end loop;
  if rest<>1 then raise exception 'Unesite valjan Aircash IBAN';end if;
  if new.aircash_model!~'^HR[0-9]{2}$'then raise exception 'Unesite model Aircash uplate, npr. HR00';end if;
  if length(new.aircash_reference)not between 1 and 35 or new.aircash_reference~'[[:cntrl:]]'then raise exception 'Poziv na broj Aircash uplate je obavezan (do 35 znakova)';end if;
 end if;
 if nullif(new.aircash_barcode_path,'')is not null then
  if new.aircash_iban=''then raise exception 'Uz barkod unesite Aircash IBAN, model i obavezni poziv na broj';end if;
  if new.aircash_barcode_path!~'^aircash/[0-9a-f-]{36}\.(png|jpg|webp)$'or not exists(select 1 from storage.objects where bucket_id='payment-barcodes'and name=new.aircash_barcode_path)then raise exception 'Najprije učitajte sliku Aircash barkoda';end if;
 end if;
 if exists(select 1 from public.site_settings where id=true and aircash_enabled)and not(
  length(trim(coalesce(new.aircash_recipient,'')))between 2 and 200 and(
   coalesce(new.aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$'or new.aircash_iban<>''))then
  raise exception 'Za aktivni Aircash sačuvajte primatelja i barem telefon ili potpune podatke za IBAN uplatu';
 end if;
 return new;
end$$;
drop trigger if exists validate_aircash_transfer on public.business_settings;
create trigger validate_aircash_transfer before insert or update on public.business_settings for each row execute function public.validate_aircash_transfer();
revoke all on function public.validate_aircash_transfer()from public,anon,authenticated;

create or replace function public.aircash_details_ready()returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.business_settings where id=true and length(trim(coalesce(aircash_recipient,'')))between 2 and 200 and(
 coalesce(aircash_phone,'')~'^\+?[0-9 ()/-]{7,40}$'or(coalesce(aircash_iban,'')<>''and coalesce(aircash_model,'')~'^HR[0-9]{2}$'and length(trim(coalesce(aircash_reference,'')))between 1 and 35)))
$$;
revoke all on function public.aircash_details_ready()from public,anon,authenticated;

-- BEGIN TRANSFER ADAPTERS
create or replace function public.sync_aircash_method()returns trigger language plpgsql security definer set search_path=public as $$begin
 if new.aircash_enabled then
  if not public.aircash_details_ready()then raise exception 'Najprije spremite primatelja i Aircash telefon ili potpune podatke za IBAN uplatu';end if;
  insert into public.payment_methods(code,name,provider,enabled,verified)values('aircash','Aircash','aircash',true,true)on conflict(code)do update set enabled=true,verified=true;
 else update public.payment_methods set enabled=false where code='aircash'and provider='aircash';end if;return new;
end$$;
create or replace function public.checkout_options()returns jsonb language plpgsql stable security definer set search_path=public as $$
declare s public.site_settings;b public.business_settings;begin
 perform public.assert_user();select * into s from public.site_settings where id=true;select * into b from public.business_settings where id=true;
 return jsonb_build_object('card',s.stripe_enabled and not s.maintenance,
 'google_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='google_pay'and provider='stripe'and enabled and verified),
 'apple_pay',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='apple_pay'and provider='stripe'and enabled and verified),
 'paypal',s.stripe_enabled and not s.maintenance and exists(select 1 from public.payment_methods where code='paypal'and provider='stripe'and enabled and verified),
 'bank',exists(select 1 from public.payment_methods where provider='bank'and code='iban'and enabled)and s.bank_enabled and not s.maintenance and coalesce(trim(b.iban),'')<>''and coalesce(trim(b.payment_recipient),'')<>'',
 'aircash',exists(select 1 from public.payment_methods where provider='aircash'and code='aircash'and enabled)and s.aircash_enabled and not s.maintenance and public.aircash_details_ready());
end$$;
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
 case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions,'iban',b.aircash_iban,'model',b.aircash_model,'reference',b.aircash_reference,'bank_recipient',coalesce(nullif(trim(b.aircash_bank_recipient),''),b.aircash_recipient),'barcode_path',b.aircash_barcode_path)end)returning id into oid;
 insert into public.order_items(order_id,service_id,variant_id,name,quantity,unit_cents)select oid,s.id,ci.variant_id,s.name,ci.quantity,case when ci.variant_id is null then s.price_cents else v.price_cents end from public.cart_items ci join public.services s on s.id=ci.service_id left join public.service_variants v on v.id=ci.variant_id where ci.cart_id=c;
 insert into public.payment_installments(order_id,installment,amount_cents)values(oid,1,case when p_model='split'then(total+1)/2 else total end);
 if p_model='split'then insert into public.payment_installments(order_id,installment,amount_cents)values(oid,2,total/2);end if;
 if promo_id is not null then insert into public.promo_code_uses(promo_id,user_id,order_id)values(promo_id,u,oid);end if;
 delete from public.cart_items where cart_id=c;
 return oid;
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
 update public.orders set payment_method=p_method,bank_instructions=case when p_method='bank'then jsonb_build_object('recipient',b.payment_recipient,'iban',b.iban,'bank',b.bank_name)end,aircash_instructions=case when p_method='aircash'then jsonb_build_object('recipient',b.aircash_recipient,'phone',b.aircash_phone,'instructions',b.aircash_instructions,'iban',b.aircash_iban,'model',b.aircash_model,'reference',b.aircash_reference,'bank_recipient',coalesce(nullif(trim(b.aircash_bank_recipient),''),b.aircash_recipient),'barcode_path',b.aircash_barcode_path)end where id=o.id;
end$$;
-- END TRANSFER ADAPTERS
NOTIFY pgrst,'reload schema';
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
SELECT 'Aircash IBAN i privatni barkod su dostupni u postavkama.'AS rezultat;
