create function pg_temp.assert_true(value boolean,label text)returns void language plpgsql as $$begin if value is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function pg_temp.expect_error(command text,label text)returns void language plpgsql as $$declare failed boolean:=false;begin begin execute command;exception when others then failed:=true;end;perform pg_temp.assert_true(failed,label);end$$;
set role authenticated;select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.create_personal_promotion('e2800000-0000-4000-8000-000000000001','Opći Božić test','christmas','percent',15,'Sretan Božić','Pozdrav {ime}, osobni poklon vrijedi do isteka promocije.','https://example.invalid/christmas.png',null,now()-interval'1 day',now()+interval'7 days');
select public.create_personal_promotion('e2800000-0000-4000-8000-000000000002','Odabrani test','custom','percent',12,'Posebna ponuda','Pozdrav {ime}, ova je ponuda samo za odabrane korisnike.','https://example.invalid/custom.png',array['11111111-1111-4111-8111-111111111111']::uuid[],null,null);
select public.create_personal_promotion('e2800000-0000-4000-8000-000000000003','Budući test','easter','percent',10,'Buduća ponuda','Pozdrav {ime}, poruka se šalje tek nakon početka valjanosti.','https://example.invalid/easter.png',null,now()+interval'1 day',now()+interval'31 days');
reset role;
select pg_temp.assert_true((select include_new_subscribers from public.promotion_campaigns where id='e2800000-0000-4000-8000-000000000001'),'Nova opća kampanja uključuje nove korisnike');
select pg_temp.assert_true(not(select include_new_subscribers from public.promotion_campaigns where id='e2800000-0000-4000-8000-000000000002'),'Odabrana publika se ne proširuje automatski');
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values
('e2800000-0000-4000-8000-000000000011','late@example.invalid',now(),'{"birthday_day":1,"birthday_month":1,"birthday_year":2000,"first_name":"Novi"}'),
('e2800000-0000-4000-8000-000000000012','optout@example.invalid',now(),'{"birthday_day":1,"birthday_month":1,"birthday_year":2000,"marketing_consent":false}'),
('e2800000-0000-4000-8000-000000000013','unconfirmed@example.invalid',null,'{"birthday_day":1,"birthday_month":1,"birthday_year":2000}');
insert into auth.users(id,email,email_confirmed_at,is_anonymous)values('e2800000-0000-4000-8000-000000000014','guest@example.invalid',now(),true);
set role service_role;
select public.claim_promotions('e2800000-0000-4000-8000-000000000001',20);
reset role;
select pg_temp.assert_true((select count(*)=1 from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000011'),'Postojeći worker automatski pronalazi kasnije registriranog korisnika');
select pg_temp.assert_true((select count(*)=0 from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id in('e2800000-0000-4000-8000-000000000012','e2800000-0000-4000-8000-000000000013','e2800000-0000-4000-8000-000000000014')),'Odjavljeni, nepotvrđeni korisnik i gost ne dobivaju novi kod');
select pg_temp.assert_true((select pc.customer_id=d.user_id and pc.max_uses=1 and pc.starts_at=c.starts_at and pc.expires_at=c.expires_at from public.promotion_deliveries d join public.promo_codes pc on pc.id=d.promo_id join public.promotion_campaigns c on c.id=d.campaign_id where d.campaign_id='e2800000-0000-4000-8000-000000000001'and d.user_id='e2800000-0000-4000-8000-000000000011'),'Novi kod pripada korisniku i zadržava izvorni datum isteka kampanje');
set role service_role;
select public.enqueue_active_promotions(null,1000);
select pg_temp.assert_true(public.enqueue_active_promotions('e2800000-0000-4000-8000-000000000001',1000)=0,'Ponovljena obrada ne stvara nove kodove istom korisniku');
reset role;
select pg_temp.assert_true((select count(*)=0 from public.promotion_deliveries where user_id='e2800000-0000-4000-8000-000000000011'and campaign_id in('e2800000-0000-4000-8000-000000000002','e2800000-0000-4000-8000-000000000003')),'Kasniji korisnik ne ulazi u odabranu ili još nevažeću kampanju');
-- Confirmed later: registration must not depend on the ordering of newsletter synchronization.
update auth.users set email_confirmed_at=now()where id='e2800000-0000-4000-8000-000000000013';
set role service_role;select public.enqueue_active_promotions('e2800000-0000-4000-8000-000000000001',1000);reset role;
select pg_temp.assert_true((select count(*)=1 from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000013'),'Naknadna potvrda e-maila pronalazi se u idućoj obradi');
-- Never recreate a coupon that an administrator deleted, and never reset a skipped/sent delivery.
update public.promotion_deliveries set status='sent',sent_at=now(),provider_id='test-receipt'where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000011';
delete from public.promo_codes where id=(select promo_id from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000011');
set role service_role;select public.enqueue_active_promotions('e2800000-0000-4000-8000-000000000001',1000);reset role;
select pg_temp.assert_true((select count(*)=1 and bool_and(status='sent'and promo_id is null)from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000011'),'Obrisani kupon i već poslani e-mail ne generiraju se ponovno');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.expect_error($q$select public.set_promotion_new_subscribers('e2800000-0000-4000-8000-000000000001',false)$q$,'Kupac ne mijenja publiku promocije');
select pg_temp.expect_error($q$select public.enqueue_active_promotions(null,1000)$q$,'Kupac ne može pokrenuti izdavanje kodova');
reset role;set role anon;
select pg_temp.expect_error($q$select public.enqueue_active_promotions(null,1000)$q$,'Anonimni korisnik ne može pokrenuti izdavanje kodova');reset role;
set role authenticated;select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.set_promotion_new_subscribers('e2800000-0000-4000-8000-000000000001',false);
reset role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values('e2800000-0000-4000-8000-000000000015','after-disable@example.invalid',now(),'{"birthday_day":1,"birthday_month":1,"birthday_year":2000}');
set role service_role;select public.enqueue_active_promotions('e2800000-0000-4000-8000-000000000001',1000);reset role;
select pg_temp.assert_true(not exists(select 1 from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000015'),'Administrator može zaustaviti uključivanje novih korisnika');
-- Stop at expiration, and keep birthday issuance under its separate annual guard.
update public.promotion_campaigns set starts_at=now()-interval'2 days',expires_at=now()-interval'1 day'where id='e2800000-0000-4000-8000-000000000003';
insert into public.promotion_campaigns(id,name,occasion,kind,value,subject,message,image_url,starts_at,expires_at,request_hash,created_by,include_new_subscribers)
values('e2800000-0000-4000-8000-000000000004','Rođendan zasebno','birthday','percent',10,'Rođendan','Poruka rođendanske promocije','https://example.invalid/birthday.png',now()-interval'1 day',now()+interval'1 day','birthday-isolation-test','33333333-3333-4333-8333-333333333333',true);
set role service_role;select public.enqueue_active_promotions(null,1000);reset role;
select pg_temp.assert_true(not exists(select 1 from public.promotion_deliveries where user_id='e2800000-0000-4000-8000-000000000015'and campaign_id in('e2800000-0000-4000-8000-000000000003','e2800000-0000-4000-8000-000000000004')),'Istekle i rođendanske kampanje ne uključuju nove korisnike ovim postupkom');
-- Persist current opt-out check between reservation and sending.
update public.profiles set marketing_consent=false where id='e2800000-0000-4000-8000-000000000013';
set role service_role;select public.claim_promotions('e2800000-0000-4000-8000-000000000001',20);reset role;
select pg_temp.assert_true((select not(public.promotion_delivery_data(id,claim_token)->>'allowed')::boolean from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000013'),'Odjava nakon rezervacije blokira slanje neposredno prije e-maila');
