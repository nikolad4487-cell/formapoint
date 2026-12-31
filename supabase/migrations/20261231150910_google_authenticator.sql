-- Google OAuth and opt-in native TOTP. Apply before enabling the UI/providers.
-- No existing user IDs, orders, or profile fields are changed.
BEGIN;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS google_profile_pending boolean NOT NULL DEFAULT false;
REVOKE UPDATE (google_profile_pending, terms_accepted_at) ON public.profiles FROM anon, authenticated;
-- Auth-managed provider metadata, never user-editable metadata, selects this path.
CREATE OR REPLACE FUNCTION public.on_signup() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d integer; m integer; y integer;
  guest boolean := coalesce(new.is_anonymous,false);
  google boolean := NOT guest AND coalesce(new.raw_app_meta_data->>'provider','')='google';
BEGIN
 IF NOT guest AND NOT google THEN
  d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer;
  m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer;
  y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
  IF NOT public.valid_full_birthday(d,m,y) THEN RAISE EXCEPTION 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.'; END IF;
 END IF;
 INSERT INTO public.profiles(id,first_name,last_name,phone,marketing_consent,terms_accepted_at,birthday_day,birthday_month,birthday_year,google_profile_pending)
 VALUES(new.id,left(coalesce(new.raw_user_meta_data->>'first_name',new.raw_user_meta_data->>'given_name',''),150),left(coalesce(new.raw_user_meta_data->>'last_name',new.raw_user_meta_data->>'family_name',''),150),left(new.raw_user_meta_data->>'phone',40),CASE WHEN guest OR google THEN false ELSE coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true) END,CASE WHEN google THEN null ELSE now() END,d,m,y,google);
 INSERT INTO public.user_roles VALUES(new.id,'CUSTOMER');
 INSERT INTO public.notification_preferences(user_id) VALUES(new.id);
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.on_signup() FROM public,anon,authenticated;

-- Keep guest email registration and its UUID unchanged. Google is offered only after
-- the guest saves their existing account; direct Google guest conversion must also
-- complete the profile rather than bypass consent.
CREATE OR REPLACE FUNCTION public.complete_guest_registration() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d integer; m integer; y integer;
  google boolean := coalesce(new.raw_app_meta_data->>'provider','')='google' OR coalesce(new.raw_app_meta_data->'providers','[]'::jsonb) ? 'google';
BEGIN
 IF old.is_anonymous AND NOT new.is_anonymous THEN
  IF google THEN
   UPDATE public.profiles SET google_profile_pending=true,terms_accepted_at=null,marketing_consent=false WHERE id=new.id;
  ELSE
   d:=nullif(new.raw_user_meta_data->>'birthday_day','')::integer; m:=nullif(new.raw_user_meta_data->>'birthday_month','')::integer; y:=nullif(new.raw_user_meta_data->>'birthday_year','')::integer;
   IF NOT public.valid_full_birthday(d,m,y) THEN RAISE EXCEPTION 'Za registraciju unesite valjan dan, mjesec i godinu rođenja.'; END IF;
   UPDATE public.profiles SET first_name=left(coalesce(new.raw_user_meta_data->>'first_name',''),150),last_name=left(coalesce(new.raw_user_meta_data->>'last_name',''),150),phone=left(new.raw_user_meta_data->>'phone',40),terms_accepted_at=now(),birthday_day=d,birthday_month=m,birthday_year=y,marketing_consent=coalesce((new.raw_user_meta_data->>'marketing_consent')::boolean,true) WHERE id=new.id;
  END IF;
 END IF;
 RETURN new;
END $$;
REVOKE ALL ON FUNCTION public.complete_guest_registration() FROM public,anon,authenticated;

CREATE SCHEMA IF NOT EXISTS fp_security;
REVOKE ALL ON SCHEMA fp_security FROM PUBLIC;
GRANT USAGE ON SCHEMA fp_security TO authenticated,anon,service_role;
-- Deliberately use current DB factors, not user_metadata or a stale JWT factor list.
-- No factor IDs, secrets, or password hashes are returned to clients.
CREATE OR REPLACE FUNCTION fp_security.state() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object(
  'requires_mfa', f.has_factor AND NOT f.valid_aal2,
  'has_mfa', f.has_factor,
  'needs_profile', coalesce(p.google_profile_pending,false),
  'has_password', coalesce(length(u.encrypted_password)>0,false),
  'allowed', p.id IS NOT NULL AND NOT coalesce(p.google_profile_pending,true)
     AND (NOT f.has_factor OR f.valid_aal2)
 )
 FROM auth.users u LEFT JOIN public.profiles p ON p.id=u.id
 CROSS JOIN LATERAL (SELECT
   EXISTS(SELECT 1 FROM auth.mfa_factors m WHERE m.user_id=u.id AND m.status='verified') AS has_factor,
   (coalesce(auth.jwt()->>'aal','')='aal2' AND EXISTS(SELECT 1 FROM auth.sessions s WHERE s.user_id=u.id AND s.id::text=auth.jwt()->>'session_id' AND s.aal='aal2' AND (s.not_after IS NULL OR s.not_after>now()))) AS valid_aal2
 ) f
 WHERE u.id=auth.uid()
$$;
REVOKE ALL ON FUNCTION fp_security.state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fp_security.state() TO authenticated;
CREATE OR REPLACE FUNCTION fp_security.allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce((fp_security.state()->>'allowed')::boolean,false)
$$;
REVOKE ALL ON FUNCTION fp_security.allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fp_security.allowed() TO authenticated;
-- Exposed invoker wrapper returns only the caller's own security state.
CREATE OR REPLACE FUNCTION public.fp_auth_security_status() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$ SELECT fp_security.state() $$;
REVOKE ALL ON FUNCTION public.fp_auth_security_status() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fp_auth_security_status() TO authenticated;

-- The completion RPC is narrowly scoped to the current pending account. AAL2 is
-- independently checked; changing profile fields directly cannot clear pending.
CREATE OR REPLACE FUNCTION fp_security.complete_profile(p_first text,p_last text,p_phone text,p_day integer,p_month integer,p_year integer,p_terms boolean,p_marketing boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_state jsonb:=fp_security.state();
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce((v_state->>'needs_profile')::boolean,false) OR coalesce((v_state->>'requires_mfa')::boolean,true) THEN RAISE EXCEPTION 'Dovršavanje profila nije dopušteno.' USING ERRCODE='42501'; END IF;
 IF p_terms IS DISTINCT FROM true OR coalesce(length(trim(p_first)),0) NOT BETWEEN 1 AND 150 OR coalesce(length(trim(p_last)),0) NOT BETWEEN 1 AND 150 OR length(coalesce(p_phone,''))>40 OR NOT public.valid_full_birthday(p_day,p_month,p_year) THEN RAISE EXCEPTION 'Unesite ime, prezime, valjan datum rođenja i prihvatite uvjete.'; END IF;
 UPDATE public.profiles SET first_name=trim(p_first),last_name=trim(p_last),phone=nullif(trim(p_phone),''),birthday_day=p_day,birthday_month=p_month,birthday_year=p_year,terms_accepted_at=now(),marketing_consent=coalesce(p_marketing,false),google_profile_pending=false WHERE id=auth.uid() AND google_profile_pending;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profil nije dostupan.'; END IF;
END $$;
REVOKE ALL ON FUNCTION fp_security.complete_profile(text,text,text,integer,integer,integer,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fp_security.complete_profile(text,text,text,integer,integer,integer,boolean,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.fp_complete_google_profile(p_first text,p_last text,p_phone text,p_day integer,p_month integer,p_year integer,p_terms boolean,p_marketing boolean) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT fp_security.complete_profile(p_first,p_last,p_phone,p_day,p_month,p_year,p_terms,p_marketing) $$;
REVOKE ALL ON FUNCTION public.fp_complete_google_profile(text,text,text,integer,integer,integer,boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fp_complete_google_profile(text,text,text,integer,integer,integer,boolean,boolean) TO authenticated;

-- PostgREST hook covers all existing RPCs, including SECURITY DEFINER functions.
-- AAL1 users with a verified factor and pending Google profiles can call only the
-- explicit status and completion endpoints. Completion performs its own checks.
CREATE OR REPLACE FUNCTION fp_security.pre_request() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE p text:=coalesce(current_setting('request.path',true),'');
BEGIN
 IF current_user <> 'authenticated' THEN RETURN; END IF;
 IF p IN ('/rpc/fp_auth_security_status','/rpc/fp_complete_google_profile') THEN RETURN; END IF;
 IF NOT fp_security.allowed() THEN RAISE EXCEPTION 'Potrebna je dodatna potvrda ili dovršavanje profila.' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION fp_security.pre_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fp_security.pre_request() TO authenticated,anon,service_role;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_db_role_setting s CROSS JOIN LATERAL unnest(s.setconfig) c WHERE s.setrole=(SELECT oid FROM pg_roles WHERE rolname='authenticator') AND c LIKE 'pgrst.db_pre_request=%' AND c <> 'pgrst.db_pre_request=fp_security.pre_request') THEN RAISE EXCEPTION 'Postoji drugi pre-request hook; spojite provjere prije primjene.'; END IF;
END $$;
ALTER ROLE authenticator SET pgrst.db_pre_request='fp_security.pre_request';
-- Restrictive RLS policies are independent of the Data API hook; protect Storage
-- and Realtime as well. Existing owner/admin policies still decide access.
DO $$ DECLARE t record; BEGIN
 FOR t IN SELECT n.nspname AS schema_name,c.relname AS table_name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') AND c.relrowsecurity AND (n.nspname='public' OR (n.nspname='storage' AND c.relname='objects')) LOOP
  EXECUTE format('DROP POLICY IF EXISTS fp_account_security ON %I.%I',t.schema_name,t.table_name);
  EXECUTE format('CREATE POLICY fp_account_security ON %I.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT fp_security.allowed())) WITH CHECK ((SELECT fp_security.allowed()))',t.schema_name,t.table_name);
 END LOOP;
END $$;
NOTIFY pgrst,'reload config';
NOTIFY pgrst,'reload schema';
COMMIT;
