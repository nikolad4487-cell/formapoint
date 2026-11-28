create function pg_temp.assert_true(value boolean,label text)returns void language plpgsql as $$begin if value is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function pg_temp.expect_error(command text,label text)returns void language plpgsql as $$declare failed boolean:=false;begin begin execute command;exception when others then failed:=true;end;perform pg_temp.assert_true(failed,label);end$$;
reset role;
create temp table legacy_processing_snapshot as select id,total_cents,paid_cents,payment_method from public.orders;
select pg_temp.assert_true(public.processing_gross(3000,150,25)=3071,'30 EUR postaje 30,71 EUR uz 0,71 EUR troška');
select pg_temp.assert_true(public.processing_gross(6000,150,25)=6117,'60 EUR jednokratno daje 61,17 EUR');
select pg_temp.assert_true((select bool_and(g-round(g::numeric*bps/10000)-fixed>=base)from(select base,bps,fixed,public.processing_gross(base,bps,fixed)g from generate_series(100,10000,101)base cross join unnest(array[0,150,250,5000])bps cross join unnest(array[0,25,100])fixed)s),'Zaokruživanje zadržava osnovni iznos nakon standardne naknade');
select pg_temp.assert_true((public.processing_plan(3001,'card','split','{"enabled":true,"percent_bps":150,"fixed_cents":25}')->>'total')::integer=3097,'Neparne polovice obračunavaju se zasebno');
update public.business_settings set payment_recipient='Test primatelj',iban='HR1210010051863000160',aircash_recipient='Test Aircash',aircash_phone='+385911111111',aircash_iban=null,aircash_model=null,aircash_reference=null,aircash_barcode_path=null;
update public.site_settings set stripe_enabled=true,maintenance=false,bank_enabled=true,aircash_enabled=true;
update public.payment_methods set enabled=true,verified=true where code='paypal';
insert into public.service_categories(name,slug)values('Obrada plaćanja test','obrada-placanja-test');
insert into public.services(name,slug,description,category,price_cents,split_enabled,split_min_cents)values('Usluga za obračun','obrada-test','Opis usluge za obračun troškova','Obrada plaćanja test',3000,true,200)returning id as fee_service \gset
insert into public.promo_codes(code,kind,value,max_uses,expires_at)values('PROCESS10','percent',10,99,now()+interval'2 day');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.assert_true((select count(*)=0 from public.payment_processing_settings),'Kupac ne vidi administrativne postavke');
select pg_temp.expect_error('select public.save_payment_processing(false,0,0)','Kupac ne uređuje trošak');
select pg_temp.expect_error('update public.payment_processing_settings set enabled=false','Nema izravne izmjene konfiguracije');
select public.cart_clear();select public.cart_add(:'fee_service',1);
select pg_temp.expect_error('select public.checkout_cart_order(gen_random_uuid(),''Stari prikaz'',''Dovoljno duge upute za test'',now()+interval''3 day'',''card'',''full'',''{"course":"Test"}'',null)','Stari prikaz ne naplaćuje naknadu bez pregleda ukupnog iznosa');
select pg_temp.assert_true((public.cart_pricing(null)->'processing_plans'->'stripe_full'->>'total')::int=3071 and(public.cart_pricing(null)->'processing_plans'->'manual_full'->>'total')::int=3000,'Košarica vraća gotove serverske planove za sve metode');
select pg_temp.expect_error('select public.checkout_cart_payment(gen_random_uuid(),''Obrada testa'',''Dovoljno duge upute za test'',now()+interval''3 day'',''card'',''full'',''{"course":"Test"}'',null,3000)','Lažirani ukupni iznos odbijen je prije narudžbe');
select public.checkout_cart_payment('b2500000-0000-4000-8000-000000000001','Obrada testa','Dovoljno duge upute za test',now()+interval'3 day','card','full','{"course":"Test"}',null,3071)as full_fee_order \gset
select pg_temp.assert_true((select total_cents=3071 and base_total_cents=3000 and processing_fee_cents=71 from public.orders where id=:'full_fee_order'),'Narudžba odvaja osnovicu, trošak i ukupni iznos');
select pg_temp.assert_true((select unit_cents=3000 from public.order_items where order_id=:'full_fee_order'),'Cijena artikla ostaje izvorna');
select pg_temp.assert_true(public.checkout_cart_payment('b2500000-0000-4000-8000-000000000001','Obrada testa','Dovoljno duge upute za test',now()+interval'3 day','card','full','{"course":"Test"}',null,3071)=:'full_fee_order','Ponovni klik ne dodaje još jednu naknadu');
reset role;
select id as full_fee_payment from public.reserve_checkout_payment(:'full_fee_order','11111111-1111-4111-8111-111111111111') \gset
select pg_temp.assert_true((select amount_cents=3071 and base_amount_cents=3000 and processing_fee_cents=71 from public.payments where id=:'full_fee_payment'),'Stripe pokušaj čuva točan bruto i odvojeni trošak');
select pg_temp.expect_error(format('select public.apply_stripe_event(''evt-fee-wrong'',''checkout.session.completed'',%L,''cs-fee-full'',''pi-fee-full'',3000,''eur'',''succeeded'',0,71)',:'full_fee_payment'),'Webhook odbija iznos bez troška obrade');
select public.apply_stripe_event('evt-fee-full','checkout.session.completed',:'full_fee_payment','cs-fee-full','pi-fee-full',3071,'eur','succeeded',0,71);
select public.apply_stripe_event('evt-fee-full','checkout.session.completed',:'full_fee_payment','cs-fee-full','pi-fee-full',3071,'eur','succeeded',0,71);
select pg_temp.assert_true((select status='ready'and paid_cents=3071 from public.orders where id=:'full_fee_order'),'Potpisani obračun vodi bruto uplatu i ne duplicira webhook');
select pg_temp.assert_true((select amount_cents-fee_cents=3000 from public.payments where id=:'full_fee_payment'),'Stvarna naknada i neto primitak odvojeni su od troška kupcu');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.cart_add(:'fee_service',1);
select public.checkout_cart_payment('b2500000-0000-4000-8000-000000000002','Obrada podijeljeno','Dovoljno duge upute za test',now()+interval'3 day','card','split','{"course":"Test"}',null,3096)as split_fee_order \gset
reset role;
select pg_temp.assert_true((select count(*)=2 and sum(base_amount_cents)=3000 and sum(processing_fee_cents)=96 and sum(amount_cents)=3096 from public.payment_installments where order_id=:'split_fee_order'),'50/50 ima dvije naknade i zbroj odgovara narudžbi');
select id as split_fee_first from public.reserve_checkout_payment(:'split_fee_order','11111111-1111-4111-8111-111111111111') \gset
select public.apply_stripe_event('evt-fee-first','checkout.session.completed',:'split_fee_first','cs-fee-first','pi-fee-first',1548,'eur','succeeded',0,48);
select pg_temp.assert_true((select status='ready'and paid_cents=1548 and paid_cents<total_cents from public.orders where id=:'split_fee_order'),'Prva uplata pokreće rad i ne otključava konačno preuzimanje');
update public.orders set status='final_pending'where id=:'split_fee_order';
select id as split_fee_second from public.reserve_checkout_payment(:'split_fee_order','11111111-1111-4111-8111-111111111111') \gset
select public.apply_stripe_event('evt-fee-second','checkout.session.completed',:'split_fee_second','cs-fee-second','pi-fee-second',1548,'eur','succeeded',0,48);
select pg_temp.assert_true((select status='delivered'and paid_cents=total_cents from public.orders where id=:'split_fee_order'),'Druga stvarna uplata otključava isporuku');
select public.apply_stripe_event('evt-fee-refund','charge.refunded',:'split_fee_first','cs-fee-first','pi-fee-first',1548,'eur','refunded',1548,48);
select pg_temp.assert_true((select paid_cents<total_cents from public.orders where id=:'split_fee_order'),'Povrat i dalje pravilno umanjuje raspoloženu uplatu');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.cart_add(:'fee_service',1);
select public.checkout_cart_payment('b2500000-0000-4000-8000-000000000003','Obrada metoda','Dovoljno duge upute za test',now()+interval'3 day','bank','split','{"course":"Test"}',null,3000)as method_fee_order \gset
select public.choose_order_payment(:'method_fee_order','card');
select pg_temp.assert_true((select total_cents=3096 from public.orders where id=:'method_fee_order'),'Promjena na karticu ažurira ukupni iznos');
select public.choose_order_payment(:'method_fee_order','bank');
select public.choose_order_payment(:'method_fee_order','aircash');
select pg_temp.assert_true((select total_cents=3000 and processing_fee_cents=0 from public.orders where id=:'method_fee_order')and(select sum(amount_cents)=3000 and sum(processing_fee_cents)=0 from public.payment_installments where order_id=:'method_fee_order'),'IBAN i Aircash vraćaju izvorne rate bez dvostrukog obračuna');
select public.choose_order_payment(:'method_fee_order','card');
reset role;
select public.reserve_checkout_payment(:'method_fee_order','11111111-1111-4111-8111-111111111111');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.expect_error(format('select public.choose_order_payment(%L,''bank'')',:'method_fee_order'),'Pokrenuta naplata zaključava promjenu metode');
select public.cart_add(:'fee_service',1);
select pg_temp.assert_true((public.cart_pricing('PROCESS10')->'processing_plans'->'stripe_full'->>'base')::int=2700,'Popust se primjenjuje na uslugu prije naknade');
select public.checkout_cart_payment('b2500000-0000-4000-8000-000000000004','Obrada s kuponom','Dovoljno duge upute za test',now()+interval'3 day','card','full','{"course":"Test"}','PROCESS10',2766)as coupon_fee_order \gset
select pg_temp.assert_true((select base_total_cents=2700 and total_cents=2766 and processing_fee_cents=66 from public.orders where id=:'coupon_fee_order'),'Kupon 10% daje osnovicu 27 EUR i ukupan iznos 27,66 EUR');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.save_payment_processing(false,2.5,30);
select pg_temp.assert_true((public.preview_payment_processing(3000,'full')->>'total')::int=3000,'Isključenje obračuna uklanja dodatak za nove narudžbe');
select public.save_payment_processing(true,2.5,30);
select pg_temp.assert_true((public.preview_payment_processing(3000,'full')->>'total')::int=3108,'Administrator mijenja postotak i fiksni iznos');
select pg_temp.expect_error('select public.save_payment_processing(true,100,30)','Neispravne postavke ne dovode do dijeljenja nulom');
reset role;
select pg_temp.assert_true((select total_cents=3071 and processing_fee_cents=71 from public.orders where id=:'full_fee_order'),'Promjene postavki ne prepisuju postojeće uplate');
select pg_temp.assert_true(not exists(select 1 from legacy_processing_snapshot s join public.orders o on o.id=s.id where(o.total_cents,o.paid_cents,o.payment_method)is distinct from(s.total_cents,s.paid_cents,s.payment_method)),'Sve stare narudžbe ostaju nepromijenjene');
select pg_temp.assert_true((select price_cents=3000 from public.services where id=:'fee_service'),'Cjenik nije promijenjen dodatnim troškom');
-- Nova individualna ponuda čuva pravila i prikazuje konačan iznos prije prihvaćanja.
insert into public.services(name,slug,description,category,price_cents)values('Individualni obračun','individualni-obracun','Test nove individualne ponude','Obrada plaćanja test',null)returning id as fee_quote_service \gset
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.create_order(:'fee_quote_service',1,'Individualna ponuda','Dovoljno duge upute za test',null,'full',null)as fee_quote_order \gset
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.create_quote(:'fee_quote_order','Detalji individualne ponude',3000,now()+interval'1 day',now()+interval'3 day',true)as fee_quote_id \gset
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.assert_true((public.quote_payment_pricing(:'fee_quote_id','full')->>'total')::int=3108,'Kupac vidi cjelokupni trošak ponude prije prihvaćanja');
select public.accept_quote(:'fee_quote_id','full');
select pg_temp.assert_true((select total_cents=3108 and base_total_cents=3000 from public.orders where id=:'fee_quote_order')and(select amount_cents=3108 from public.payment_installments where order_id=:'fee_quote_order'),'Prihvaćanje ponude ne dodaje naknadu dvaput');
reset role;
