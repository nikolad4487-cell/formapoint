create function pg_temp.assert_true(value boolean,label text)returns void language plpgsql as $$begin if value is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function pg_temp.expect_error(command text,label text)returns void language plpgsql as $$declare failed boolean:=false;begin begin execute command;exception when others then failed:=true;end;perform pg_temp.assert_true(failed,label);end$$;
reset role;
select pg_temp.assert_true(public.registration_profile_ready(),'Registracija ima spremnu nadogradnju');
select pg_temp.assert_true((select not marketing_consent from public.profiles where id='b1600000-0000-4000-8000-000000000003'),'Nadogradnja ne uključuje stare odjavljene korisnike');
select pg_temp.expect_error($q$insert into auth.users(id,email)values('b2400000-0000-4000-8000-000000000099','missing-date@example.invalid')$q$,'Novi račun mora unijeti dan mjesec i godinu');
select pg_temp.expect_error($q$insert into auth.users(id,email,raw_user_meta_data)values('b2400000-0000-4000-8000-000000000099','invalid-date@example.invalid','{"birthday_day":29,"birthday_month":2,"birthday_year":2001}')$q$,'Datum mora postojati u godini rođenja');
select pg_temp.expect_error($q$insert into auth.users(id,email,raw_user_meta_data)values('b2400000-0000-4000-8000-000000000099','future-date@example.invalid','{"birthday_day":1,"birthday_month":1,"birthday_year":9999}')$q$,'Budući datum rođenja odbijen je i u bazi');
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values
 ('b2400000-0000-4000-8000-000000000001','birthday18@example.invalid',now(),jsonb_build_object('first_name','Ana','birthday_day',extract(day from now()at time zone'Europe/Zagreb'),'birthday_month',extract(month from now()at time zone'Europe/Zagreb'),'birthday_year',extract(year from now()at time zone'Europe/Zagreb')-18)),
 ('b2400000-0000-4000-8000-000000000002','registration-optout@example.invalid',now(),'{"birthday_day":29,"birthday_month":2,"birthday_year":2000,"marketing_consent":false}');
select pg_temp.assert_true((select marketing_consent and birthday_year=extract(year from now()at time zone'Europe/Zagreb')-18 from public.profiles where id='b2400000-0000-4000-8000-000000000001'),'Novi račun sprema puni datum i uključenu pretplatu');
select pg_temp.assert_true((select status='subscribed' and confirmed_at is not null from public.newsletter_subscribers where user_id='b2400000-0000-4000-8000-000000000001'),'Novi račun dobiva aktivnu newsletter pretplatu');
select pg_temp.assert_true((select not marketing_consent from public.profiles where id='b2400000-0000-4000-8000-000000000002'),'Izričita odjava pri registraciji ima prednost');
insert into auth.users(id,is_anonymous)values('b2400000-0000-4000-8000-000000000003',true);
insert into public.carts(user_id)values('b2400000-0000-4000-8000-000000000003');
select pg_temp.assert_true((select birthday_year is null and not marketing_consent from public.profiles where id='b2400000-0000-4000-8000-000000000003'),'Kupnja kao gost ne traži rođendan i ne prijavljuje newsletter');
select pg_temp.expect_error($q$update auth.users set is_anonymous=false,email='converted@example.invalid'where id='b2400000-0000-4000-8000-000000000003'$q$,'Pretvaranje gosta u račun traži puni datum');
update auth.users set is_anonymous=false,email='converted@example.invalid',email_confirmed_at=now(),raw_user_meta_data='{"first_name":"Gost","last_name":"Korisnik","birthday_day":15,"birthday_month":6,"birthday_year":2000}'where id='b2400000-0000-4000-8000-000000000003';
select pg_temp.assert_true((select birthday_year=2000 and marketing_consent and first_name='Gost' and last_name='Korisnik' from public.profiles where id='b2400000-0000-4000-8000-000000000003')and exists(select 1 from public.carts where user_id='b2400000-0000-4000-8000-000000000003'),'Gost pri registraciji zadržava košaricu i dobiva postavke računa');
select pg_temp.assert_true((select status='subscribed' from public.newsletter_subscribers where user_id='b2400000-0000-4000-8000-000000000003'),'Pretvoreni gost ima pretplatu na novoj adresi');
set role authenticated;select set_config('request.jwt.claim.sub','b2400000-0000-4000-8000-000000000001',false);
select pg_temp.expect_error('update public.profiles set birthday_year=9999 where id=auth.uid()','Profil ne prihvaća budući datum');
update public.profiles set birthday_year=1999 where id='b2400000-0000-4000-8000-000000000002';
reset role;
select pg_temp.assert_true((select birthday_year=2000 from public.profiles where id='b2400000-0000-4000-8000-000000000002'),'Tuđi profil ostaje zaštićen');
select pg_temp.assert_true(public.enqueue_birthday_promotions()=1,'Novi slavljenik dobiva jedan osobni kod');
select pg_temp.assert_true(public.enqueue_birthday_promotions()=0,'Ponovljena obrada ne duplicira godišnji kod');
select campaign_id as age_campaign from public.birthday_promotion_issues where user_id='b2400000-0000-4000-8000-000000000001' \gset
select pg_temp.assert_true(jsonb_array_length(public.claim_promotions(:'age_campaign',10))=1,'Rođendanska isporuka rezervira se za slanje');
select id as age_delivery,claim_token as age_claim from public.promotion_deliveries where campaign_id=:'age_campaign' \gset
select pg_temp.assert_true((public.promotion_delivery_data(:'age_delivery',:'age_claim')->>'birthday_age')::integer=18,'Poruka sadrži upravo navršenih 18 godina');
select pg_temp.assert_true((public.promotion_delivery_data(:'age_delivery',:'age_claim')->>'allowed')::boolean,'Čestitka s godinama zadržava provjeru privole');
select token as age_unsubscribe from public.newsletter_optouts o join public.newsletter_subscribers s on s.id=o.subscriber_id where s.user_id='b2400000-0000-4000-8000-000000000001' \gset
set role anon;
select public.unsubscribe_newsletter(:'age_unsubscribe');
reset role;
select pg_temp.assert_true(not(public.promotion_delivery_data(:'age_delivery',:'age_claim')->>'allowed')::boolean,'Odjava blokira i već rezerviranu rođendansku poruku');
update auth.users set email_confirmed_at=now()where id='b2400000-0000-4000-8000-000000000001';
select pg_temp.assert_true((select not marketing_consent from public.profiles where id='b2400000-0000-4000-8000-000000000001'),'Prijava i osvježavanje korisnika ne uključuju prethodno isključeni newsletter');
