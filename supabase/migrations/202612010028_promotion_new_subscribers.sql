-- Dopuna aktivnih općih promocija novim korisnicima. Ne šalje poštu iz registracijskog triggera.
alter table public.promotion_campaigns add column if not exists include_new_subscribers boolean not null default false;

do $$begin
 if to_regprocedure('public.create_personal_promotion_before_028(uuid,text,text,text,integer,text,text,text,uuid[],timestamptz,timestamptz)')is null then
  alter function public.create_personal_promotion(uuid,text,text,text,integer,text,text,text,uuid[],timestamptz,timestamptz)rename to create_personal_promotion_before_028;
 end if;
 if to_regprocedure('public.claim_promotions_before_028(uuid,integer)')is null then
  alter function public.claim_promotions(uuid,integer)rename to claim_promotions_before_028;
 end if;
end$$;
revoke all on function public.create_personal_promotion_before_028(uuid,text,text,text,integer,text,text,text,uuid[],timestamptz,timestamptz),public.claim_promotions_before_028(uuid,integer)from public,anon,authenticated;

create or replace function public.create_personal_promotion(p_request uuid,p_name text,p_occasion text,p_kind text,p_value integer,p_subject text,p_message text,p_image_url text,p_users uuid[] default null,p_starts timestamptz default null,p_expires timestamptz default null)returns uuid
language plpgsql security definer set search_path=public as $$
declare existing boolean;result uuid;begin
 perform public.assert_admin();
 perform pg_advisory_xact_lock(hashtextextended('personal-promotion:'||p_request,0));
 existing:=exists(select 1 from public.promotion_campaigns where id=p_request);
 result:=public.create_personal_promotion_before_028(p_request,p_name,p_occasion,p_kind,p_value,p_subject,p_message,p_image_url,p_users,p_starts,p_expires);
 -- Identical retries must not overwrite an administrator's later choice.
 if not existing then update public.promotion_campaigns set include_new_subscribers=(p_users is null and p_occasion<>'birthday')where id=result;end if;
 return result;
end$$;
revoke all on function public.create_personal_promotion(uuid,text,text,text,integer,text,text,text,uuid[],timestamptz,timestamptz)from public,anon;
grant execute on function public.create_personal_promotion(uuid,text,text,text,integer,text,text,text,uuid[],timestamptz,timestamptz)to authenticated;

create or replace function public.set_promotion_new_subscribers(p_campaign uuid,p_enabled boolean)returns void
language plpgsql security definer set search_path=public as $$begin
 perform public.assert_admin();
 if p_enabled is null then raise exception 'Odaberite pravilo za nove korisnike.';end if;
 update public.promotion_campaigns set include_new_subscribers=p_enabled where id=p_campaign and occasion<>'birthday'and expires_at>now();
 if not found then raise exception 'Promocija nije dostupna za ovu promjenu.';end if;
 insert into public.audit_logs(actor_id,action,entity_id,details)values(auth.uid(),'promotion.new_subscribers_changed',p_campaign::text,jsonb_build_object('enabled',p_enabled));
end$$;
revoke all on function public.set_promotion_new_subscribers(uuid,boolean)from public,anon;
grant execute on function public.set_promotion_new_subscribers(uuid,boolean)to authenticated;

create or replace function public.enqueue_active_promotions(p_campaign uuid default null,p_limit integer default 1000)returns integer
language plpgsql security definer set search_path=public as $$
declare c public.promotion_campaigns;r record;coupon uuid;v_code text;n integer:=0;maximum integer:=least(1000,greatest(1,p_limit));begin
 -- Serialize discovery/issuance; delivery claims retain SKIP LOCKED concurrency.
 perform pg_advisory_xact_lock(hashtextextended('active-promotion-new-subscribers',0));
 for c in select * from public.promotion_campaigns where include_new_subscribers and occasion<>'birthday'
 and starts_at<=now()and expires_at>now()and(p_campaign is null or id=p_campaign)order by created_at,id for share loop
  for r in select p.id,p.first_name,u.email from public.profiles p join auth.users u on u.id=p.id
   join public.newsletter_subscribers ns on ns.user_id=p.id
   where p.marketing_consent and ns.status='subscribed'and ns.confirmed_at is not null
   and u.email_confirmed_at is not null and not u.is_anonymous and nullif(u.email,'')is not null
   and lower(ns.email)=lower(u.email)and exists(select 1 from public.newsletter_optouts o where o.subscriber_id=ns.id)
   -- Existing sent, failed, skipped or deleted-coupon records are never reset.
   and not exists(select 1 from public.promotion_deliveries d where d.campaign_id=c.id and d.user_id=p.id)
   order by p.created_at,p.id limit(maximum-n) loop
    v_code:=upper(case c.occasion when'christmas'then'BOZIC'when'easter'then'USKRS'else'POKLON'end||'-'||left(replace(gen_random_uuid()::text,'-',''),20));
    insert into public.promo_codes(name,code,kind,value,max_uses,starts_at,expires_at,customer_id)
     values(c.name,v_code,c.kind,c.value,1,c.starts_at,c.expires_at,r.id)returning id into coupon;
    insert into public.promotion_deliveries(campaign_id,user_id,promo_id,code,recipient_name,email)
     values(c.id,r.id,coupon,v_code,coalesce(nullif(trim(r.first_name),''),'korisniče'),r.email);
    n:=n+1;
   end loop;
  exit when n>=maximum;
 end loop;
 return n;
end$$;
revoke all on function public.enqueue_active_promotions(uuid,integer)from public,anon,authenticated;
grant execute on function public.enqueue_active_promotions(uuid,integer)to service_role;

create or replace function public.claim_promotions(p_campaign uuid default null,p_limit integer default 10)returns jsonb
language plpgsql security definer set search_path=public as $$begin
 perform public.enqueue_active_promotions(p_campaign,1000);
 return public.claim_promotions_before_028(p_campaign,p_limit);
end$$;
revoke all on function public.claim_promotions(uuid,integer)from public,anon,authenticated;
grant execute on function public.claim_promotions(uuid,integer)to service_role;

create or replace function public.promotion_new_subscribers_ready()returns boolean language sql stable set search_path=public as $$select true$$;
revoke all on function public.promotion_new_subscribers_ready()from public,anon;
grant execute on function public.promotion_new_subscribers_ready()to authenticated,service_role;
notify pgrst,'reload schema';
