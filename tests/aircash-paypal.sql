reset role;
select pg_temp.assert_true((select id='b2200000-0000-4000-8000-000000000099'and icon_url='https://example.invalid/original-paypal.png'and provider='stripe'from public.payment_methods where code='paypal'),'Postojeći PayPal zadržava ID i učitani logo pri povezivanju');
select pg_temp.assert_true((select not enabled from public.payment_methods where code='aircash')and(select enabled and verified from public.payment_methods where code='paypal'),'Aircash čeka podatke primatelja, a potvrđeni PayPal je povezan sa Stripe adapterom');
insert into auth.users(id,email,email_confirmed_at)values('b2200000-0000-4000-8000-000000000001','aircash@example.invalid',now());
insert into public.services(name,slug,description,category,price_cents,split_enabled,split_min_cents)values('Aircash test','aircash-test','Opis provjere Aircash naplate','Checkout test',10000,true,200)returning id as aircash_service \gset
set role authenticated;select set_config('request.jwt.claim.sub','b2200000-0000-4000-8000-000000000001',false);
select pg_temp.expect_error('select public.configure_aircash_method(true)','Kupac ne može uključiti Aircash');
select pg_temp.expect_error('select public.confirm_aircash_payment(gen_random_uuid(),100,''FAKE-REF'')','Kupac ne može sam potvrditi uplatu');
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select pg_temp.expect_error('select public.configure_aircash_method(true)','Aircash se ne može uključiti bez primatelja i telefona');
reset role;update public.business_settings set aircash_recipient='Primatelj test',aircash_phone='+385 91 123 4567',aircash_instructions='Unesite broj narudžbe.'where id=true;
set role authenticated;select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.configure_aircash_method(true);
select pg_temp.assert_true((public.checkout_options()->>'aircash')::boolean,'Aircash je ponuđen nakon unosa podataka i uključivanja');
select pg_temp.assert_true((public.checkout_options()->>'paypal')::boolean,'PayPal je ponuđen uz potvrđeno povezivanje i aktivan Stripe');
reset role;update public.payment_methods set enabled=true,verified=true where code='paypal';
set role authenticated;select set_config('request.jwt.claim.sub','b2200000-0000-4000-8000-000000000001',false);
select public.cart_add(:'aircash_service',1);
select public.checkout_cart_order(gen_random_uuid(),'Aircash narudžba','Detaljne upute za Aircash narudžbu',now()+interval'5 days','aircash','split','{"course":"Administracija"}',null)as aircash_order \gset
select pg_temp.assert_true((select payment_method='aircash'and paid_cents=0 and aircash_instructions->>'phone'='+385 91 123 4567'and bank_instructions is null from public.orders where id=:'aircash_order'),'Aircash narudžba čuva upute, nema lažne potvrde ni IBAN podataka');
reset role;update public.business_settings set aircash_phone='+385 99 999 9999'where id=true;
select pg_temp.assert_true((select aircash_instructions->>'phone'='+385 91 123 4567'from public.orders where id=:'aircash_order'),'Promjena postavki ne mijenja upute već kreirane narudžbe');
select pg_temp.expect_error(format('select public.reserve_payment(%L,''b2200000-0000-4000-8000-000000000001'')',:'aircash_order'),'Aircash narudžba ne pokreće Stripe naplatu');
set role authenticated;select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select pg_temp.expect_error(format('select public.confirm_aircash_payment(%L,1,''AIR-TEST-REF'')',:'aircash_order'),'Krivi iznos ne otključava narudžbu');
select public.confirm_aircash_payment(:'aircash_order',5000,'AIR-TEST-REF')as aircash_payment \gset
select pg_temp.assert_true(public.confirm_aircash_payment(:'aircash_order',5000,'AIR-TEST-REF')=:'aircash_payment'::uuid,'Ponovljena potvrda iste transakcije ne duplicira novac');
select pg_temp.assert_true((select paid_cents=5000 and status='ready'from public.orders where id=:'aircash_order'),'Prva uplata pokreće rad, bez otključavanja završnog dijela');
reset role;update public.orders set status='final_pending'where id=:'aircash_order';
set role authenticated;select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select public.confirm_aircash_payment(:'aircash_order',5000,'AIR-SECOND-REF');
select pg_temp.assert_true((select paid_cents=10000 and status='delivered'from public.orders where id=:'aircash_order'),'Druga potvrđena Aircash uplata otključava isporuku');
select set_config('request.jwt.claim.sub','b2200000-0000-4000-8000-000000000001',false);
select public.cart_add(:'aircash_service',1);
select pg_temp.expect_error('select public.checkout_cart_order(gen_random_uuid(),''PayPal split'',''Detaljne upute za provjeru'',now()+interval''5 days'',''paypal'',''split'',''{"course":"Test"}'',null)','PayPal nije dostupan za 50/50');
select public.checkout_cart_order(gen_random_uuid(),'PayPal narudžba','Detaljne upute za PayPal narudžbu',now()+interval'5 days','paypal','full','{"course":"Test"}',null)as paypal_order \gset
select pg_temp.assert_true((select payment_method='paypal'and paid_cents=0 from public.orders where id=:'paypal_order'),'PayPal narudžba ostaje neplaćena prije potvrde pružatelja');
reset role;
select pg_temp.expect_error(format('select public.reserve_payment(%L,''b2200000-0000-4000-8000-000000000001'')',:'paypal_order'),'Stara checkout funkcija ne može naplatiti PayPal narudžbu karticom');
select public.reserve_checkout_payment(:'paypal_order','b2200000-0000-4000-8000-000000000001')as paypal_reserved \gset
select pg_temp.assert_true(exists(select 1 from public.payments where order_id=:'paypal_order'and provider='stripe'and status='pending'and amount_cents=10000),'PayPal koristi stvarni Stripe pokušaj naplate s točnim iznosom');
set role authenticated;select set_config('request.jwt.claim.sub','b2200000-0000-4000-8000-000000000001',false);
select pg_temp.expect_error(format('select public.choose_order_payment(%L,''aircash'')',:'paypal_order'),'Ne može se promijeniti metoda dok je PayPal naplata pokrenuta');
reset role;delete from public.payment_methods where code='aircash';
select pg_temp.assert_true(not(select aircash_enabled from public.site_settings where id=true),'Uklanjanje Aircash kartice isključuje metodu za nove narudžbe');
select pg_temp.assert_true((select aircash_instructions->>'recipient'='Primatelj test'from public.orders where id=:'aircash_order'),'Uklanjanje metode ne briše stare upute i uplate');
