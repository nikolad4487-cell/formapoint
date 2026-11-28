create function pg_temp.assert_true(value boolean,label text)returns void language plpgsql as $$begin if value is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
create function pg_temp.expect_error(command text,label text)returns void language plpgsql as $$declare failed boolean:=false;begin begin execute command;exception when others then failed:=true;end;perform pg_temp.assert_true(failed,label);end$$;
reset role;
select pg_temp.assert_true(public.croatian_easter(2026)='2026-04-05'::date and public.croatian_easter(2027)='2027-03-28'::date,'Pomični blagdani računaju se za svaku godinu');
select pg_temp.assert_true((public.final_payment_deadline('2026-11-30T10:00:00+01',14,true)at time zone'Europe/Zagreb')::date='2026-12-14','Predaja 30.11. ima rok 14.12. nakon 14 kalendarskih dana');
select pg_temp.assert_true((public.final_payment_deadline('2026-11-29T10:00:00+01',14,true)at time zone'Europe/Zagreb')::date='2026-12-14','Dospijeće u nedjelju 13.12. pomiče se na ponedjeljak');
select pg_temp.assert_true((public.final_payment_deadline('2026-12-11T10:00:00+01',14,true)at time zone'Europe/Zagreb')::date='2026-12-28','Božić, blagdan 26.12. i vikend pomiču rok na radni dan');
select pg_temp.assert_true((public.final_payment_deadline('2026-03-23T10:00:00+01',14,true)at time zone'Europe/Zagreb')::date='2026-04-07','Uskrsni ponedjeljak je neradni dan');
select pg_temp.assert_true((public.final_payment_deadline('2026-05-21T10:00:00+02',14,true)at time zone'Europe/Zagreb')::date='2026-06-05','Tijelovo se obrađuje kao neradni dan');
select pg_temp.assert_true((public.final_payment_deadline('2026-12-18T10:00:00+01',14,true)at time zone'Europe/Zagreb')::date='2027-01-04','Nova godina i vikend obrađuju se preko granice godine');
select pg_temp.assert_true((public.final_payment_deadline('2027-03-15T23:30:00Z',14,true)at time zone'Europe/Zagreb')::date='2027-03-30','Dan predaje i promjena sata računaju se u vremenu Hrvatske');
select pg_temp.assert_true((public.final_payment_deadline('2026-11-30T10:00:00+01',14,true)at time zone'Europe/Zagreb')::time='23:59:59.999','Dospijeće vrijedi do kraja zadnjeg dana');
select pg_temp.assert_true((public.final_payment_deadline('2026-11-29T10:00:00+01',14,false)at time zone'Europe/Zagreb')::date='2026-12-13','Snimljena isključena opcija pomaka ostaje poštovana');
create temp table preserved_due as select id,final_payment_due_at from public.orders where final_payment_due_at is not null;
update public.site_settings set policies_approved=true,final_payment_days=14;
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.create_order((select id from public.services where slug='obrada-test'),1,'Rad s rokom druge uplate','Dovoljno duge upute za rok druge uplate',null,'split',null)as deadline_order \gset
select pg_temp.assert_true((select final_payment_window_days=14 and work_published_at is null and final_payment_due_at is null from public.orders where id=:'deadline_order'),'Kod naručivanja još ne teče rok druge uplate');
reset role;
update public.orders set status='final_pending'where id=:'deadline_order';
select pg_temp.assert_true((select work_published_at is not null and final_payment_due_at=public.final_payment_deadline(work_published_at,14,true)from public.orders where id=:'deadline_order'),'Predaja rada pokreće rok od spremljenih 14 dana');
create temp table first_publication as select work_published_at,final_payment_due_at from public.orders where id=:'deadline_order';
update public.site_settings set final_payment_days=30;
update public.orders set status='work_done'where id=:'deadline_order';
update public.orders set status='final_pending'where id=:'deadline_order';
select pg_temp.assert_true((select(o.work_published_at,o.final_payment_due_at)=(s.work_published_at,s.final_payment_due_at)from public.orders o cross join first_publication s where o.id=:'deadline_order'),'Nova verzija i promjena postavki ne pokreću rok iznova');
select pg_temp.assert_true(not exists(select 1 from preserved_due s join public.orders o on o.id=s.id where o.final_payment_due_at is distinct from s.final_payment_due_at),'Postojeći datumi dospijeća ostaju sačuvani');
select pg_temp.assert_true((select paid_cents<total_cents from public.orders where id=:'deadline_order'),'Računanje datuma ne potvrđuje uplatu i ne otključava rad');
set role authenticated;select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.expect_error('update public.orders set work_published_at=now(),final_payment_due_at=now()+interval''1 year''where id=auth.uid()','Kupac ne može promijeniti datum predaje ili dospijeća');
select public.create_order((select id from public.services where slug='obrada-test'),1,'Jednokratni rad bez druge rate','Dovoljno duge upute za provjeru jednokratnog modela',null,'full',null)as full_deadline_order \gset
reset role;
select pg_temp.assert_true((select work_published_at is null and final_payment_due_at is null from public.orders where id=:'full_deadline_order'),'Jednokratni model nema drugu uplatu ni njezino dospijeće');
-- Usvajanje naknade na izričito odabranoj staroj, neplaćenoj narudžbi.
select id as legacy_fee_attempt from public.reserve_checkout_payment('b2600000-0000-4000-8000-000000000009','33333333-3333-4333-8333-333333333333') \gset
select pg_temp.expect_error($q$update public.orders set base_total_cents=3000,processing_fee_cents=71,total_cents=3071,processing_policy='{"enabled":true,"percent_bps":150,"fixed_cents":25}'where id='b2600000-0000-4000-8000-000000000009'$q$,'Promjena iznosa je blokirana dok stara naplata nije zatvorena');
select pg_temp.assert_true((select total_cents=3000 and processing_policy is null from public.orders where id='b2600000-0000-4000-8000-000000000009'),'Odbijeni obračun ne mijenja izvornu narudžbu');
update public.payments set status='expired'where id=:'legacy_fee_attempt';
update public.orders set base_total_cents=3000,processing_fee_cents=71,total_cents=3071,processing_policy='{"enabled":true,"percent_bps":150,"fixed_cents":25}'where id='b2600000-0000-4000-8000-000000000009';
select pg_temp.assert_true((select amount_cents=3071 and base_amount_cents=3000 and processing_fee_cents=71 from public.payment_installments where order_id='b2600000-0000-4000-8000-000000000009'),'Nakon zatvaranja naplate odabrana stara narudžba i rata dobivaju istih 30,71 EUR');
select pg_temp.assert_true((public.reserve_checkout_payment('b2600000-0000-4000-8000-000000000009','33333333-3333-4333-8333-333333333333')).amount_cents=3071,'Novi Stripe pokušaj koristi novi ukupan iznos');
