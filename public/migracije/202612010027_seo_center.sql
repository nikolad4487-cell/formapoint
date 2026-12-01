-- FormaPoint SEO & GEO centar. Pokrenuti nakon osnovne administracije (006).
BEGIN;
DO $guard$BEGIN IF to_regclass('public.seo_pages') IS NOT NULL THEN RAISE EXCEPTION 'Nadogradnja 027 već je primijenjena; nije je potrebno ponavljati.'; END IF; END$guard$;
-- Dodatni SEO moduli: ne mijenjaju korisnike, cijene, narudžbe ili plaćanja.
create or replace function public.seo_public_path(p text)returns boolean language sql immutable set search_path=public as $$
 select p is not null and length(p) between 1 and 300 and p~'^/[a-zA-Z0-9/_-]*$' and p!~'//' and p!~*'%2f|%5c|%2e' and p!~'^/(app|admin|api|prijava|registracija|kupnja-kao-gost|reset-lozinke|zaboravljena-lozinka|potvrda-emaila|odjava-newslettera|migracije)(/|$)'
$$;
create table public.seo_pages(
 id uuid primary key default gen_random_uuid(),path text unique not null check(public.seo_public_path(path)),
 title text not null default '' check(length(title)<=200),description text not null default '' check(length(description)<=500),
 indexable boolean not null default true,canonical_path text check(canonical_path is null or public.seo_public_path(canonical_path)),
 og_image_url text check(og_image_url is null or og_image_url~'^https://[^[:space:]]+$'),
 schema_enabled boolean not null default true,faq_enabled boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.seo_articles(
 id uuid primary key default gen_random_uuid(),slug text unique not null check(slug~'^[a-z0-9]+(-[a-z0-9]+)*$'and length(slug)<=100),
 title text not null check(length(trim(title))between 3 and 180),summary text not null check(length(trim(summary))between 20 and 500),
 body text not null check(length(trim(body))between 100 and 100000),author_name text not null check(length(trim(author_name))between 2 and 120),
 cover_url text check(cover_url is null or cover_url~'^https://[^[:space:]]+$'),cover_alt text not null default '',
 published boolean not null default false,published_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(cover_url is null or length(trim(cover_alt))>=3)
);
create table public.seo_reviews(
 id uuid primary key default gen_random_uuid(),display_name text not null check(length(trim(display_name))between 2 and 120),
 body text not null check(length(trim(body))between 10 and 5000),source_url text check(source_url is null or source_url~'^https://[^[:space:]]+$'),
 consent boolean not null default false,verified boolean not null default false,published boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),check(not published or(consent and verified))
);
create table public.seo_redirects(
 id uuid primary key default gen_random_uuid(),source_path text unique not null check(public.seo_public_path(source_path)and source_path<>'/'),
 target_path text not null check(public.seo_public_path(target_path)),status integer not null default 301 check(status in(301,308)),enabled boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),check(source_path<>target_path)
);
create table public.seo_integrations(
 id boolean primary key default true check(id),google_verification text not null default '' check(google_verification~'^[A-Za-z0-9_-]*$'),
 bing_verification text not null default '' check(bing_verification~'^[A-Za-z0-9_-]*$'),
 ga_measurement_id text not null default '' check(ga_measurement_id=''or ga_measurement_id~'^G-[A-Z0-9]+$'),
 search_console_property text not null default '',bing_site_url text not null default '',created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
insert into public.seo_integrations(id)values(true);
create table public.seo_observations(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in('geo_test','competitor','search_report','optimization')),
 title text not null check(length(trim(title))between 2 and 200),engine text not null default '',prompt text not null default '',
 source_url text check(source_url is null or source_url~'^https://[^[:space:]]+$'),observed_at timestamptz not null default now(),
 data jsonb not null default '{}' check(jsonb_typeof(data)='object'and octet_length(data::text)<=1000000),notes text not null default '',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.seo_indexnow_jobs(
 id uuid primary key default gen_random_uuid(),urls jsonb not null check(jsonb_typeof(urls)='array'and jsonb_array_length(urls)between 1 and 100),
 status text not null default 'queued'check(status in('queued','sent','failed')),response_code integer,message text not null default '',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create or replace function public.seo_touch()returns trigger language plpgsql set search_path=public as $$begin
 new.updated_at:=now();
 if tg_table_name='seo_articles'and(to_jsonb(new)->>'published')::boolean then
  if new.published_at is null then new.published_at:=now();end if;
  if new.published_at>now()then raise exception 'Za zakazani članak zadržite nacrt do dana objave.';end if;
 end if;
 return new;
end$$;
create or replace function public.seo_check_redirect()returns trigger language plpgsql set search_path=public as $$
declare current_path text;seen text[];next_path text;begin
 perform pg_advisory_xact_lock(270027); -- Serialize edits so concurrent writes cannot introduce a cycle.
 if not new.enabled then return new;end if;
 current_path:=new.target_path;seen:=array[new.source_path];
 loop
  if current_path=any(seen)then raise exception 'Preusmjeravanje stvara petlju.';end if;
  seen:=array_append(seen,current_path);
  if cardinality(seen)>20 then raise exception 'Previše povezanih preusmjeravanja.';end if;
  select target_path into next_path from public.seo_redirects where source_path=current_path and enabled and id<>new.id;
  exit when not found;current_path:=next_path;
 end loop;
 return new;
end$$;
create trigger seo_redirect_cycle before insert or update on public.seo_redirects for each row execute function public.seo_check_redirect();
do $$declare t text;begin
 foreach t in array array['seo_pages','seo_articles','seo_reviews','seo_redirects','seo_integrations','seo_observations','seo_indexnow_jobs']loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy seo_admin on public.%I for all to authenticated using(public.is_admin())with check(public.is_admin())',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('revoke all on public.%I from anon',t);
  execute format('create trigger seo_updated before insert or update on public.%I for each row execute function public.seo_touch()',t);
  execute format('create trigger audit_row after insert or update or delete on public.%I for each row execute function public.audit_change()',t);
 end loop;
end$$;
-- Fixed, bounded public projection; drafts, reports, unpublished reviews and integration details stay private.
create or replace function public.seo_public_data()returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object(
 'public_paths',coalesce((select jsonb_agg(case when slug in('cjenik','usluge','kako-funkcionira','o-nama','faq','kontakt','portfolio','uvjeti-koristenja','pravila-privatnosti','kolacici','otkazivanje-i-povrati','prigovori')then '/'||slug else '/p/'||slug end)from public.content_pages where published and(not is_legal or approved_at is not null)),'[]'::jsonb),
 'pages',coalesce((select jsonb_agg(to_jsonb(p))from(select path,title,description,indexable,canonical_path,og_image_url,schema_enabled,faq_enabled,updated_at from public.seo_pages order by path limit 500)p),'[]'::jsonb),
 'articles',coalesce((select jsonb_agg(to_jsonb(a))from(select slug,title,summary,body,author_name,cover_url,cover_alt,published_at,updated_at from public.seo_articles where published and published_at<=now() order by published_at desc limit 200)a),'[]'::jsonb),
 'reviews',coalesce((select jsonb_agg(to_jsonb(r))from(select display_name,body,source_url,created_at from public.seo_reviews where published and consent and verified order by created_at desc limit 100)r),'[]'::jsonb),
 'redirects',coalesce((select jsonb_agg(to_jsonb(r))from(select source_path,target_path,status from public.seo_redirects where enabled order by source_path limit 500)r),'[]'::jsonb),
 'integrations',coalesce((select jsonb_build_object('google_verification',google_verification,'bing_verification',bing_verification,'ga_measurement_id',ga_measurement_id)from public.seo_integrations where id=true),'{}'::jsonb));
$$;
revoke all on function public.seo_public_data()from public;
grant execute on function public.seo_public_data()to anon,authenticated;
revoke all on function public.seo_touch(),public.seo_check_redirect()from public,anon,authenticated;
notify pgrst,'reload schema';
-- Tri izvorna praktična vodiča, bez izmišljenih cijena, ocjena ili referenci.
insert into public.seo_articles(slug,title,summary,body,author_name,published)values
('priprema-word-dokumenta-za-oblikovanje','Kako pripremiti Word dokument za tehničko oblikovanje','Praktičan popis materijala i uputa koji olakšava dogovor o oblikovanju Word dokumenta i smanjuje nejasnoće prije narudžbe.',$body$Najkorisnija priprema je jedna uređiva verzija dokumenta, pisane upute i jasno navedeno što treba urediti. Tehničko oblikovanje i izmjena sadržaja različiti su zadaci pa ih je potrebno odvojeno dogovoriti.

## Što priložiti uz narudžbu?

- Postojeći dokument u uređivom formatu, ako ga imate.
- Službene upute ustanove ili organizacije o izgledu dokumenta.
- Primjer traženog izgleda, ako postoji.
- Popis dijelova koji se smiju mijenjati i željeni rok.

## Koje detalje treba provjeriti?

Navedite zahtjeve za stilove naslova, numeriranje stranica, margine, prored, sadržaj te popis slika i tablica. Ako upute nisu potpune, označite otvorena pitanja. Nemojte pretpostaviti da je svaka izmjena sadržaja uključena u tehničko oblikovanje.

## Što s literaturom i citatima?

Dostavite stvarne izvore i pravila citiranja koja trebate slijediti. Nepotpune bibliografske podatke treba provjeriti; ne treba izmišljati izvore. Za akademske dokumente dogovara se dopuštena tehnička podrška i uređivanje prema pravilima ustanove.

## Kako provjeriti cijenu i rok?

Otvorite aktualni katalog i cjenik FormaPointa. Cijena ovisi o odabranoj usluzi ili paketu, a opseg i željeni rok potvrđuju se prije početka rada. Podatke i dokumente dostavite kroz narudžbu; osjetljive podatke koji nisu potrebni uklonite iz materijala.

## Završna provjera

Nakon isporuke provjerite prijelome stranica, sadržaj, prikaz slika i tablica te jesu li primijenjene dogovorene upute. Izmjene prijavite kroz komunikaciju uz narudžbu kako bi ostao jasan trag dogovora.$body$,'FormaPoint',true),
('priprema-materijala-za-powerpoint','Što pripremiti za izradu PowerPoint prezentacije','Tema, publika, struktura i materijali: što poslati prije naručivanja prezentacije kako bi opseg i očekivanja bili jasno dogovoreni.',$body$Za dobar dogovor o prezentaciji prvo odredite kome je namijenjena i što publika nakon izlaganja treba razumjeti. Isti sadržaj ne mora odgovarati školskom izlaganju, stručnom predavanju i poslovnom sastanku.

## Osnovne informacije

- Tema i svrha prezentacije.
- Publika i raspoloživo trajanje izlaganja.
- Željeni broj slajdova ili okvir opsega.
- Jezik, željeni rok i format isporuke.

## Koje materijale poslati?

Priložite postojeći tekst, bilješke ili dokument koji treba sažeti. Označite obavezne poruke i podatke koje treba provjeriti. Za slike i logotipe koristite materijale koje imate pravo upotrebljavati te navedite izvore kada je to potrebno.

## Kako dogovoriti strukturu?

Predložite uvod, nekoliko glavnih cjelina i zaključak. Na pojedinom slajdu izdvojite jednu glavnu poruku. Duži tekst i dodatna objašnjenja mogu se dogovoriti zasebno; nemojte pretpostaviti da su bilješke govornika ili animacije uključene ako to nije navedeno u opisu usluge.

## Vizualne upute

Navedite postoji li predložak ustanove ili tvrtke, propisane boje ili obavezan logotip. Slajdovi trebaju ostati čitljivi, s jasnim kontrastom i dovoljno prostora. Tablice i grafikoni trebaju prikazivati stvarne podatke, bez izmišljenih rezultata.

## Naručivanje i provjera

U katalogu FormaPointa provjerite postoji li usluga koja odgovara vašem zadatku. Pregledajte aktualnu cijenu i uključeni opseg te priložite upute uz narudžbu. Ako zadatak nije pokriven postojećom uslugom, pošaljite upit prije naručivanja. Prije izlaganja provjerite prezentaciju na uređaju koji ćete koristiti.$body$,'FormaPoint',true),
('dogovor-online-administracije-i-e-poste','Kako dogovoriti online administraciju i upravljanje e-poštom','Kako definirati zadatke, raspored, ovlasti i način izvještavanja prije odabira paketa online administracije ili upravljanja e-poštom.',$body$Prije odabira paketa napišite koje konkretne zadatke želite prepustiti, koliko ih otprilike ima i tko odobrava odluke. Broj sati sam po sebi ne određuje sve što je uključeno u suradnju.

## Definirajte zadatke

Odvojite organizaciju dolaznih poruka, razvrstavanje dokumentacije, pripremu odgovora i druge administrativne poslove. Za svaku skupinu navedite očekivani rezultat i prioritete. Slanje odgovora ili postupanje u vaše ime treba imati jasna pravila odobravanja.

## Odaberite raspored

Usporedite aktualne opise paketa u katalogu FormaPointa. Provjerite je li paket jednokratan, tjedni ili mjesečni i koji je raspored naveden. Dostupnost u točno određenim terminima, blagdani i posebni rokovi dogovaraju se unaprijed; nemojte pretpostaviti neprekidnu dostupnost.

## Dogovorite pristup i sigurnost

- Omogućite samo ovlasti potrebne za dogovorene zadatke.
- Gdje je moguće koristite zasebne korisničke pristupe ili delegiranje.
- Ne šaljite lozinke u javnim porukama ili nepotrebnim privicima.
- Navedite koje podatke ne treba obrađivati i kada se pristup ukida.

## Kako pratiti posao?

Dogovorite kanal za upute, način evidentiranja izvršenih zadataka i postupak za hitna pitanja. Promjene opsega zabilježite prije nastavka rada. Primjer zadatka može pomoći pri procjeni, ali prethodno uklonite povjerljive ili nepotrebne osobne podatke.

## Cijena i narudžba

Aktualne cijene i sadržaj paketa provjerite u katalogu i cjeniku FormaPointa. Konačni odabrani paket i dostupni načini plaćanja prikazuju se prije potvrde narudžbe. Za zadatke izvan opisa najprije zatražite dogovor o opsegu.$body$,'FormaPoint',true);
create index seo_articles_publication on public.seo_articles(published,published_at desc);

INSERT INTO supabase_migrations.schema_migrations(version,name,statements)VALUES('202612010027','seo_center',ARRAY[$source$-- Dodatni SEO moduli: ne mijenjaju korisnike, cijene, narudžbe ili plaćanja.
create or replace function public.seo_public_path(p text)returns boolean language sql immutable set search_path=public as $$
 select p is not null and length(p) between 1 and 300 and p~'^/[a-zA-Z0-9/_-]*$' and p!~'//' and p!~*'%2f|%5c|%2e' and p!~'^/(app|admin|api|prijava|registracija|kupnja-kao-gost|reset-lozinke|zaboravljena-lozinka|potvrda-emaila|odjava-newslettera|migracije)(/|$)'
$$;
create table public.seo_pages(
 id uuid primary key default gen_random_uuid(),path text unique not null check(public.seo_public_path(path)),
 title text not null default '' check(length(title)<=200),description text not null default '' check(length(description)<=500),
 indexable boolean not null default true,canonical_path text check(canonical_path is null or public.seo_public_path(canonical_path)),
 og_image_url text check(og_image_url is null or og_image_url~'^https://[^[:space:]]+$'),
 schema_enabled boolean not null default true,faq_enabled boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.seo_articles(
 id uuid primary key default gen_random_uuid(),slug text unique not null check(slug~'^[a-z0-9]+(-[a-z0-9]+)*$'and length(slug)<=100),
 title text not null check(length(trim(title))between 3 and 180),summary text not null check(length(trim(summary))between 20 and 500),
 body text not null check(length(trim(body))between 100 and 100000),author_name text not null check(length(trim(author_name))between 2 and 120),
 cover_url text check(cover_url is null or cover_url~'^https://[^[:space:]]+$'),cover_alt text not null default '',
 published boolean not null default false,published_at timestamptz,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(cover_url is null or length(trim(cover_alt))>=3)
);
create table public.seo_reviews(
 id uuid primary key default gen_random_uuid(),display_name text not null check(length(trim(display_name))between 2 and 120),
 body text not null check(length(trim(body))between 10 and 5000),source_url text check(source_url is null or source_url~'^https://[^[:space:]]+$'),
 consent boolean not null default false,verified boolean not null default false,published boolean not null default false,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),check(not published or(consent and verified))
);
create table public.seo_redirects(
 id uuid primary key default gen_random_uuid(),source_path text unique not null check(public.seo_public_path(source_path)and source_path<>'/'),
 target_path text not null check(public.seo_public_path(target_path)),status integer not null default 301 check(status in(301,308)),enabled boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),check(source_path<>target_path)
);
create table public.seo_integrations(
 id boolean primary key default true check(id),google_verification text not null default '' check(google_verification~'^[A-Za-z0-9_-]*$'),
 bing_verification text not null default '' check(bing_verification~'^[A-Za-z0-9_-]*$'),
 ga_measurement_id text not null default '' check(ga_measurement_id=''or ga_measurement_id~'^G-[A-Z0-9]+$'),
 search_console_property text not null default '',bing_site_url text not null default '',created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
insert into public.seo_integrations(id)values(true);
create table public.seo_observations(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in('geo_test','competitor','search_report','optimization')),
 title text not null check(length(trim(title))between 2 and 200),engine text not null default '',prompt text not null default '',
 source_url text check(source_url is null or source_url~'^https://[^[:space:]]+$'),observed_at timestamptz not null default now(),
 data jsonb not null default '{}' check(jsonb_typeof(data)='object'and octet_length(data::text)<=1000000),notes text not null default '',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table public.seo_indexnow_jobs(
 id uuid primary key default gen_random_uuid(),urls jsonb not null check(jsonb_typeof(urls)='array'and jsonb_array_length(urls)between 1 and 100),
 status text not null default 'queued'check(status in('queued','sent','failed')),response_code integer,message text not null default '',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create or replace function public.seo_touch()returns trigger language plpgsql set search_path=public as $$begin
 new.updated_at:=now();
 if tg_table_name='seo_articles'and(to_jsonb(new)->>'published')::boolean then
  if new.published_at is null then new.published_at:=now();end if;
  if new.published_at>now()then raise exception 'Za zakazani članak zadržite nacrt do dana objave.';end if;
 end if;
 return new;
end$$;
create or replace function public.seo_check_redirect()returns trigger language plpgsql set search_path=public as $$
declare current_path text;seen text[];next_path text;begin
 perform pg_advisory_xact_lock(270027); -- Serialize edits so concurrent writes cannot introduce a cycle.
 if not new.enabled then return new;end if;
 current_path:=new.target_path;seen:=array[new.source_path];
 loop
  if current_path=any(seen)then raise exception 'Preusmjeravanje stvara petlju.';end if;
  seen:=array_append(seen,current_path);
  if cardinality(seen)>20 then raise exception 'Previše povezanih preusmjeravanja.';end if;
  select target_path into next_path from public.seo_redirects where source_path=current_path and enabled and id<>new.id;
  exit when not found;current_path:=next_path;
 end loop;
 return new;
end$$;
create trigger seo_redirect_cycle before insert or update on public.seo_redirects for each row execute function public.seo_check_redirect();
do $$declare t text;begin
 foreach t in array array['seo_pages','seo_articles','seo_reviews','seo_redirects','seo_integrations','seo_observations','seo_indexnow_jobs']loop
  execute format('alter table public.%I enable row level security',t);
  execute format('create policy seo_admin on public.%I for all to authenticated using(public.is_admin())with check(public.is_admin())',t);
  execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  execute format('revoke all on public.%I from anon',t);
  execute format('create trigger seo_updated before insert or update on public.%I for each row execute function public.seo_touch()',t);
  execute format('create trigger audit_row after insert or update or delete on public.%I for each row execute function public.audit_change()',t);
 end loop;
end$$;
-- Fixed, bounded public projection; drafts, reports, unpublished reviews and integration details stay private.
create or replace function public.seo_public_data()returns jsonb language sql stable security definer set search_path=public as $$
 select jsonb_build_object(
 'public_paths',coalesce((select jsonb_agg(case when slug in('cjenik','usluge','kako-funkcionira','o-nama','faq','kontakt','portfolio','uvjeti-koristenja','pravila-privatnosti','kolacici','otkazivanje-i-povrati','prigovori')then '/'||slug else '/p/'||slug end)from public.content_pages where published and(not is_legal or approved_at is not null)),'[]'::jsonb),
 'pages',coalesce((select jsonb_agg(to_jsonb(p))from(select path,title,description,indexable,canonical_path,og_image_url,schema_enabled,faq_enabled,updated_at from public.seo_pages order by path limit 500)p),'[]'::jsonb),
 'articles',coalesce((select jsonb_agg(to_jsonb(a))from(select slug,title,summary,body,author_name,cover_url,cover_alt,published_at,updated_at from public.seo_articles where published and published_at<=now() order by published_at desc limit 200)a),'[]'::jsonb),
 'reviews',coalesce((select jsonb_agg(to_jsonb(r))from(select display_name,body,source_url,created_at from public.seo_reviews where published and consent and verified order by created_at desc limit 100)r),'[]'::jsonb),
 'redirects',coalesce((select jsonb_agg(to_jsonb(r))from(select source_path,target_path,status from public.seo_redirects where enabled order by source_path limit 500)r),'[]'::jsonb),
 'integrations',coalesce((select jsonb_build_object('google_verification',google_verification,'bing_verification',bing_verification,'ga_measurement_id',ga_measurement_id)from public.seo_integrations where id=true),'{}'::jsonb));
$$;
revoke all on function public.seo_public_data()from public;
grant execute on function public.seo_public_data()to anon,authenticated;
revoke all on function public.seo_touch(),public.seo_check_redirect()from public,anon,authenticated;
notify pgrst,'reload schema';
-- Tri izvorna praktična vodiča, bez izmišljenih cijena, ocjena ili referenci.
insert into public.seo_articles(slug,title,summary,body,author_name,published)values
('priprema-word-dokumenta-za-oblikovanje','Kako pripremiti Word dokument za tehničko oblikovanje','Praktičan popis materijala i uputa koji olakšava dogovor o oblikovanju Word dokumenta i smanjuje nejasnoće prije narudžbe.',$body$Najkorisnija priprema je jedna uređiva verzija dokumenta, pisane upute i jasno navedeno što treba urediti. Tehničko oblikovanje i izmjena sadržaja različiti su zadaci pa ih je potrebno odvojeno dogovoriti.

## Što priložiti uz narudžbu?

- Postojeći dokument u uređivom formatu, ako ga imate.
- Službene upute ustanove ili organizacije o izgledu dokumenta.
- Primjer traženog izgleda, ako postoji.
- Popis dijelova koji se smiju mijenjati i željeni rok.

## Koje detalje treba provjeriti?

Navedite zahtjeve za stilove naslova, numeriranje stranica, margine, prored, sadržaj te popis slika i tablica. Ako upute nisu potpune, označite otvorena pitanja. Nemojte pretpostaviti da je svaka izmjena sadržaja uključena u tehničko oblikovanje.

## Što s literaturom i citatima?

Dostavite stvarne izvore i pravila citiranja koja trebate slijediti. Nepotpune bibliografske podatke treba provjeriti; ne treba izmišljati izvore. Za akademske dokumente dogovara se dopuštena tehnička podrška i uređivanje prema pravilima ustanove.

## Kako provjeriti cijenu i rok?

Otvorite aktualni katalog i cjenik FormaPointa. Cijena ovisi o odabranoj usluzi ili paketu, a opseg i željeni rok potvrđuju se prije početka rada. Podatke i dokumente dostavite kroz narudžbu; osjetljive podatke koji nisu potrebni uklonite iz materijala.

## Završna provjera

Nakon isporuke provjerite prijelome stranica, sadržaj, prikaz slika i tablica te jesu li primijenjene dogovorene upute. Izmjene prijavite kroz komunikaciju uz narudžbu kako bi ostao jasan trag dogovora.$body$,'FormaPoint',true),
('priprema-materijala-za-powerpoint','Što pripremiti za izradu PowerPoint prezentacije','Tema, publika, struktura i materijali: što poslati prije naručivanja prezentacije kako bi opseg i očekivanja bili jasno dogovoreni.',$body$Za dobar dogovor o prezentaciji prvo odredite kome je namijenjena i što publika nakon izlaganja treba razumjeti. Isti sadržaj ne mora odgovarati školskom izlaganju, stručnom predavanju i poslovnom sastanku.

## Osnovne informacije

- Tema i svrha prezentacije.
- Publika i raspoloživo trajanje izlaganja.
- Željeni broj slajdova ili okvir opsega.
- Jezik, željeni rok i format isporuke.

## Koje materijale poslati?

Priložite postojeći tekst, bilješke ili dokument koji treba sažeti. Označite obavezne poruke i podatke koje treba provjeriti. Za slike i logotipe koristite materijale koje imate pravo upotrebljavati te navedite izvore kada je to potrebno.

## Kako dogovoriti strukturu?

Predložite uvod, nekoliko glavnih cjelina i zaključak. Na pojedinom slajdu izdvojite jednu glavnu poruku. Duži tekst i dodatna objašnjenja mogu se dogovoriti zasebno; nemojte pretpostaviti da su bilješke govornika ili animacije uključene ako to nije navedeno u opisu usluge.

## Vizualne upute

Navedite postoji li predložak ustanove ili tvrtke, propisane boje ili obavezan logotip. Slajdovi trebaju ostati čitljivi, s jasnim kontrastom i dovoljno prostora. Tablice i grafikoni trebaju prikazivati stvarne podatke, bez izmišljenih rezultata.

## Naručivanje i provjera

U katalogu FormaPointa provjerite postoji li usluga koja odgovara vašem zadatku. Pregledajte aktualnu cijenu i uključeni opseg te priložite upute uz narudžbu. Ako zadatak nije pokriven postojećom uslugom, pošaljite upit prije naručivanja. Prije izlaganja provjerite prezentaciju na uređaju koji ćete koristiti.$body$,'FormaPoint',true),
('dogovor-online-administracije-i-e-poste','Kako dogovoriti online administraciju i upravljanje e-poštom','Kako definirati zadatke, raspored, ovlasti i način izvještavanja prije odabira paketa online administracije ili upravljanja e-poštom.',$body$Prije odabira paketa napišite koje konkretne zadatke želite prepustiti, koliko ih otprilike ima i tko odobrava odluke. Broj sati sam po sebi ne određuje sve što je uključeno u suradnju.

## Definirajte zadatke

Odvojite organizaciju dolaznih poruka, razvrstavanje dokumentacije, pripremu odgovora i druge administrativne poslove. Za svaku skupinu navedite očekivani rezultat i prioritete. Slanje odgovora ili postupanje u vaše ime treba imati jasna pravila odobravanja.

## Odaberite raspored

Usporedite aktualne opise paketa u katalogu FormaPointa. Provjerite je li paket jednokratan, tjedni ili mjesečni i koji je raspored naveden. Dostupnost u točno određenim terminima, blagdani i posebni rokovi dogovaraju se unaprijed; nemojte pretpostaviti neprekidnu dostupnost.

## Dogovorite pristup i sigurnost

- Omogućite samo ovlasti potrebne za dogovorene zadatke.
- Gdje je moguće koristite zasebne korisničke pristupe ili delegiranje.
- Ne šaljite lozinke u javnim porukama ili nepotrebnim privicima.
- Navedite koje podatke ne treba obrađivati i kada se pristup ukida.

## Kako pratiti posao?

Dogovorite kanal za upute, način evidentiranja izvršenih zadataka i postupak za hitna pitanja. Promjene opsega zabilježite prije nastavka rada. Primjer zadatka može pomoći pri procjeni, ali prethodno uklonite povjerljive ili nepotrebne osobne podatke.

## Cijena i narudžba

Aktualne cijene i sadržaj paketa provjerite u katalogu i cjeniku FormaPointa. Konačni odabrani paket i dostupni načini plaćanja prikazuju se prije potvrde narudžbe. Za zadatke izvan opisa najprije zatražite dogovor o opsegu.$body$,'FormaPoint',true);
create index seo_articles_publication on public.seo_articles(published,published_at desc);
$source$])ON CONFLICT(version)DO NOTHING;
COMMIT;
