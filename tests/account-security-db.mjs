import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
const sql = await readFile(process.argv[2], 'utf8');
await db.exec(`
create role authenticated;create role anon;create role service_role bypassrls;create role authenticator;
create schema auth;create schema storage;grant usage on schema auth,storage to authenticated;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create table auth.users(id uuid primary key,is_anonymous boolean,raw_app_meta_data jsonb,raw_user_meta_data jsonb,encrypted_password text);
create table auth.mfa_factors(user_id uuid,status text);
create table auth.sessions(id uuid primary key,user_id uuid,aal text,not_after timestamptz);
create table public.profiles(id uuid primary key references auth.users on delete cascade,first_name text not null default '',last_name text not null default '',phone text,marketing_consent boolean not null default false,terms_accepted_at timestamptz,birthday_day smallint,birthday_month smallint,birthday_year smallint);
create table public.user_roles(user_id uuid,role text);
create table public.notification_preferences(user_id uuid);
create table public.orders(id uuid primary key,user_id uuid);
create table storage.objects(id uuid primary key,owner uuid);
alter table public.profiles enable row level security;alter table public.user_roles enable row level security;alter table public.notification_preferences enable row level security;alter table public.orders enable row level security;alter table storage.objects enable row level security;
grant select on public.profiles,public.orders,storage.objects to authenticated;grant update(first_name,last_name,phone,marketing_consent,birthday_day,birthday_month,birthday_year) on public.profiles to authenticated;
create policy own on public.profiles for all to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy own on public.orders for select to authenticated using(user_id=auth.uid());
create policy own on storage.objects for select to authenticated using(owner=auth.uid());
create function public.valid_full_birthday(d int,m int,y int) returns boolean language plpgsql stable as $$begin if d is null or m is null or y is null or y<1900 then return false;end if;return make_date(y,m,d)<=current_date;exception when others then return false;end$$;
create function public.on_signup() returns trigger language plpgsql as $$begin return new;end$$;
create trigger on_signup after insert on auth.users for each row execute function public.on_signup();
create function public.complete_guest_registration() returns trigger language plpgsql as $$begin return new;end$$;
create trigger complete_guest_registration after update of is_anonymous on auth.users for each row execute function public.complete_guest_registration();
`);
await db.exec(sql);
const google = '11111111-1111-4111-8111-111111111111',
  email = '22222222-2222-4222-8222-222222222222',
  guest = '33333333-3333-4333-8333-333333333333';
const claim = async (id, aal = 'aal1') => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id, aal, role: 'authenticated', session_id: id }),
  ]);
  await db.exec('set role authenticated');
};
const status = async () =>
  (await db.query('select public.fp_auth_security_status() as status')).rows[0].status;
await db.query(
  'insert into auth.users values($1,false,\'{"provider":"google"}\',\'{"given_name":"Test"}\',null)',
  [google],
);
await db.query(
  'insert into auth.users values($1,false,\'{"provider":"email"}\',\'{"birthday_day":12,"birthday_month":8,"birthday_year":2000}\', \'hash\')',
  [email],
);
await db.query("insert into auth.users values($1,true,'{}','{}',null)", [guest]);
await assert.rejects(
  db.exec(
    'insert into auth.users values(\'44444444-4444-4444-8444-444444444444\',false,\'{"provider":"email"}\',\'{"provider":"google"}\',null)',
  ),
);
await db.query('insert into public.orders values($1,$1),($2,$2),($3,$3)', [google, email, guest]);
await db.query('insert into storage.objects values($1,$1),($2,$2)', [google, email]);
await claim(google);
assert.deepEqual(await status(), {
  allowed: false,
  has_mfa: false,
  has_password: false,
  needs_profile: true,
  requires_mfa: false,
});
assert.equal((await db.query('select * from public.orders')).rows.length, 0);
assert.equal((await db.query('select * from storage.objects')).rows.length, 0);
await assert.rejects(db.exec('update public.profiles set google_profile_pending=false'));
await assert.rejects(
  db.exec("select public.fp_complete_google_profile('A','B','',12,8,2000,false,false)"),
);
await assert.rejects(
  db.exec("select public.fp_complete_google_profile('A','B','',31,2,2000,true,false)"),
);
await db.exec("select set_config('request.path','/orders',false)");
await assert.rejects(db.exec('select fp_security.pre_request()'));
await db.exec("select set_config('request.path','/rpc/fp_auth_security_status',false)");
await db.exec('select fp_security.pre_request()');
await db.exec("select public.fp_complete_google_profile('A','B','',12,8,2000,true,false)");
assert.equal((await status()).allowed, true);
assert.equal((await db.query('select * from public.orders')).rows.length, 1);
await claim(email);
assert.equal((await status()).allowed, true);
assert.equal((await status()).has_password, true);
assert.equal((await db.query('select * from public.orders')).rows.length, 1);
await db.exec('reset role');
await db.query("insert into auth.mfa_factors values($1,'unverified')", [email]);
await claim(email);
assert.equal((await status()).allowed, true);
await db.exec('reset role');
await db.query("update auth.mfa_factors set status='verified' where user_id=$1", [email]);
await claim(email);
assert.equal((await status()).requires_mfa, true);
assert.equal((await status()).allowed, false);
assert.equal((await db.query('select * from public.orders')).rows.length, 0);
assert.equal((await db.query('select * from storage.objects')).rows.length, 0);
await db.exec("select set_config('request.path','/rpc/cart_add',false)");
await assert.rejects(db.exec('select fp_security.pre_request()'));
await claim(email, 'aal2');
assert.equal((await status()).allowed, false);
await db.exec('reset role');
await db.query("insert into auth.sessions values($1,$1,'aal2',null)", [email]);
await claim(email, 'aal2');
assert.equal((await status()).allowed, true);
assert.equal((await db.query('select * from public.orders')).rows.length, 1);
await db.exec('select fp_security.pre_request()');
await claim(guest);
assert.equal((await status()).allowed, true);
assert.equal((await db.query('select * from public.orders')).rows.length, 1);
await db.exec('reset role');
await db.query(
  'update auth.users set is_anonymous=false,raw_app_meta_data=\'{"provider":"email"}\',raw_user_meta_data=\'{"birthday_day":12,"birthday_month":8,"birthday_year":2000}\' where id=$1',
  [guest],
);
await claim(guest);
assert.equal((await status()).allowed, true);
assert.equal((await db.query('select * from public.orders')).rows.length, 1);
console.log(
  'PASS: Google onboarding, email and guest UUIDs, consent/date validation, AAL1 versus AAL2, unverified factor, owner RLS, Storage RLS, REST hook and protected column',
);
await db.close();
