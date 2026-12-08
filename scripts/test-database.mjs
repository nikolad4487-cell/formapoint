import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
const name = `fp-test-${randomUUID().slice(0, 8)}`;
const image =
  'postgres:17-alpine@sha256:eee6c6e1b0894fa4fe0075eb054af9fd1cf39a35321c2d4110626cfe506411fb';
function sql(text) {
  const r = spawnSync(
    'docker',
    ['exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
    { input: text, encoding: 'utf8' },
  );
  if (r.status !== 0) throw new Error(r.stderr + r.stdout);
  return (r.stderr.match(/NOTICE:  PASS: .*/g) || []).join('\n');
}
try {
  execFileSync(
    'docker',
    [
      'run',
      '--rm',
      '-d',
      '--network',
      'none',
      '--name',
      name,
      '-e',
      'POSTGRES_HOST_AUTH_METHOD=trust',
      image,
    ],
    { stdio: 'pipe' },
  );
  let ready = false;
  for (let n = 0; n < 50; n++) {
    const r = spawnSync(
      'docker',
      ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
      { stdio: 'ignore' },
    );
    if (r.status === 0) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) throw new Error('PostgreSQL nije spreman');
  sql(readFileSync('tests/db-bootstrap.sql', 'utf8'));
  for (const file of readdirSync('supabase/migrations')
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    if (file === '202612070029_portfolio_any_file_type.sql') {
      const upgrade = readFileSync('public/migracije/' + file, 'utf8');
      sql(upgrade);
      sql(upgrade);
      continue;
    }
    if (file === '202612070030_portfolio_resumable_1gb.sql') continue;
    // Owner IDs for 021 are created below; 022 must follow 021.
    if (
      [
        '202611230021_scheduled_package_prices.sql',
        '202611280022_aircash_paypal.sql',
        '202611280023_aircash_bank_barcode.sql',
        '202611280024_registration_birthdays.sql',
        '202611280025_payment_processing.sql',
        '202611280026_final_payment_deadline.sql',
        '202612010028_promotion_new_subscribers.sql',
      ].includes(file)
    )
      continue;
    if (file === '202610240008_payment_methods.sql')
      sql(
        `update public.site_settings set payment_icons='${JSON.stringify({ visa: 'https://example.invalid/previous-visa.png', keks: 'https://example.invalid/old-keks.png' })}'::jsonb;`,
      );
    if (file === '202610250011_bank_method.sql')
      sql(
        `insert into public.payment_methods(id,code,name,provider,icon_url)values('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1','custom_iban_fixture','IBAN','unconnected','https://example.invalid/uploaded-iban.png');`,
      );
    sql(
      readFileSync(
        [
          '202610240006_admin_tools.sql',
          '202610240007_icons_first_order.sql',
          '202610240008_payment_methods.sql',
          '202610250009_catalog_deletion.sql',
          '202610250010_cart_checkout.sql',
          '202610250011_bank_method.sql',
          '202610260012_guest_checkout.sql',
          '202610260013_category_service_slugs.sql',
          '202610260014_personal_promotions.sql',
          '202610260015_scheduled_promotions.sql',
          '202610260016_birthday_promotions.sql',
          '202611100017_coupon_payment_rules.sql',
          '202611120018_social_links.sql',
          '202611120019_service_packages.sql',
          '202611120020_scheduled_prices.sql',
          '202612010027_seo_center.sql',
        ].includes(file)
          ? `public/migracije/${file}`
          : `supabase/migrations/${file}`,
        'utf8',
      ),
    );
    if (
      [
        '202610260016_birthday_promotions.sql',
        '202611100017_coupon_payment_rules.sql',
        '202611120018_social_links.sql',
        '202611120019_service_packages.sql',
        '202611120020_scheduled_prices.sql',
      ].includes(file)
    )
      sql(readFileSync(`public/migracije/${file}`, 'utf8'));
    console.log(`Migracija: ${file}`);
  }
  console.log(
    sql(
      readFileSync('tests/database.sql', 'utf8') +
        '\n' +
        readFileSync('tests/admin-tools.sql', 'utf8') +
        '\n' +
        readFileSync('tests/commerce.sql', 'utf8') +
        '\n' +
        readFileSync('tests/payment-methods.sql', 'utf8') +
        '\n' +
        readFileSync('tests/catalog-deletion.sql', 'utf8') +
        '\n' +
        readFileSync('tests/cart-checkout.sql', 'utf8') +
        '\n' +
        readFileSync('tests/bank-method.sql', 'utf8') +
        '\n' +
        readFileSync('tests/guest-checkout.sql', 'utf8') +
        '\n' +
        readFileSync('tests/category-slugs.sql', 'utf8') +
        '\n' +
        readFileSync('tests/personal-promotions.sql', 'utf8') +
        '\n' +
        readFileSync('tests/scheduled-promotions.sql', 'utf8') +
        '\n' +
        readFileSync('tests/birthday-promotions.sql', 'utf8') +
        '\n' +
        readFileSync('tests/coupon-payment-rules.sql', 'utf8') +
        '\n' +
        readFileSync('tests/service-packages.sql', 'utf8') +
        '\n' +
        readFileSync('tests/scheduled-prices.sql', 'utf8').replaceAll(
          '-- REAPPLY_OWNER_PRICE_SEED',
          readFileSync('supabase/migrations/202611120020_scheduled_prices.sql', 'utf8').slice(
            readFileSync('supabase/migrations/202611120020_scheduled_prices.sql', 'utf8').indexOf(
              '-- Odobreni cjenik vlasnika.',
            ),
          ),
        ) +
        '\n' +
        readFileSync('public/migracije/202611230021_scheduled_package_prices.sql', 'utf8') +
        '\n' +
        readFileSync('public/migracije/202611230021_scheduled_package_prices.sql', 'utf8') +
        '\n' +
        readFileSync('tests/scheduled-package-prices.sql', 'utf8') +
        '\n' +
        `insert into public.payment_methods(id,code,name,provider,icon_url)values('b2200000-0000-4000-8000-000000000099','custom_old_paypal','PayPal','unconnected','https://example.invalid/original-paypal.png');` +
        '\n' +
        readFileSync('public/migracije/202611280022_aircash_paypal.sql', 'utf8') +
        '\n' +
        readFileSync('public/migracije/202611280022_aircash_paypal.sql', 'utf8') +
        '\n' +
        readFileSync('tests/aircash-paypal.sql', 'utf8') +
        '\n' +
        readFileSync('public/migracije/202611280023_aircash_bank_barcode.sql', 'utf8') +
        '\n' +
        readFileSync('public/migracije/202611280023_aircash_bank_barcode.sql', 'utf8') +
        '\n' +
        readFileSync('tests/aircash-bank-barcode.sql', 'utf8'),
    ),
  );
  // Dva različita kupona izbjegavaju serijalizaciju samo na retku istog kupona.
  const concurrentOrder = (code) =>
    new Promise((resolve, reject) => {
      const child = spawn(
        'docker',
        ['exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
        { stdio: ['pipe', 'ignore', 'pipe'] },
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr }));
      child.stdin.end(
        `set role authenticated;select set_config('request.jwt.claim.sub','77777777-7777-4777-8777-777777777777',false);begin;select public.create_order((select id from public.services where slug='excel'),1,'Istodobna prva narudžba','Opis za provjeru istodobnog korištenja kupona',null,'full','${code}');select pg_sleep(0.3);commit;`,
      );
    });
  const concurrent = await Promise.all([concurrentOrder('FIRSTA'), concurrentOrder('FIRSTB')]);
  if (
    concurrent.filter((result) => result.code === 0).length !== 1 ||
    concurrent.filter(
      (result) =>
        result.code !== 0 && result.stderr.includes('Kupon vrijedi samo za prvu narudžbu'),
    ).length !== 1
  )
    throw new Error('Istodobni popusti za prvu narudžbu nisu serijalizirani.');
  console.log(
    sql(
      `do $$begin if(select count(*)from public.orders where user_id='77777777-7777-4777-8777-777777777777')<>1 then raise exception 'Više od jedne prve narudžbe';end if;raise notice 'PASS: Istodobne narudžbe s različitim kuponima dopuštaju samo jednu prvu narudžbu';end$$;`,
    ),
  );
  // Dva istodobna klika s istim zahtjevom ne smiju stvoriti dvije košarice/narudžbe.
  sql(
    `insert into auth.users(id)values('dddddddd-dddd-4ddd-8ddd-dddddddddddd');set role authenticated;select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);select public.cart_add((select id from public.services where slug='checkout-prvi'),1);`,
  );
  const checkoutCommand = `set role authenticated;select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',false);begin;select public.checkout_cart_order('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Istodobna košarica','Upute za istodobnu potvrdu košarice',now()+interval'2 day','bank','full','{"course":"Dokumenti"}',null);select pg_sleep(0.3);commit;`;
  const checkoutTwice = () =>
    new Promise((resolve, reject) => {
      const child = spawn(
        'docker',
        ['exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
        { stdio: ['pipe', 'ignore', 'pipe'] },
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr }));
      child.stdin.end(checkoutCommand);
    });
  const checkoutResults = await Promise.all([checkoutTwice(), checkoutTwice()]);
  if (checkoutResults.some((r) => r.code !== 0))
    throw new Error(
      'Istodobna potvrda košarice nije idempotentna: ' +
        checkoutResults.map((r) => r.stderr).join('\n'),
    );
  console.log(
    sql(
      `do $$begin if(select count(*)from public.orders where user_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd')<>1 then raise exception 'Duplicirana košarica';end if;raise notice 'PASS: Istodobna potvrda iste košarice stvara točno jednu narudžbu';end$$;`,
    ),
  );
  console.log(
    sql(readFileSync('public/migracije/202611280024_registration_birthdays.sql', 'utf8')),
  );
  console.log(
    sql(readFileSync('public/migracije/202611280024_registration_birthdays.sql', 'utf8')),
  );
  console.log(sql(readFileSync('tests/registration-birthdays.sql', 'utf8')));
  sql(
    `insert into public.orders(id,user_id,title,description,total_cents,payment_model,payment_method,status)values('b2600000-0000-4000-8000-000000000009','33333333-3333-4333-8333-333333333333','Stara probna narudžba','Izričita provjera usvajanja obračuna stare narudžbe',3000,'full','card','deposit_pending');insert into public.payment_installments(order_id,installment,amount_cents)values('b2600000-0000-4000-8000-000000000009',1,3000);`,
  );
  console.log(sql(readFileSync('public/migracije/202611280025_payment_processing.sql', 'utf8')));
  console.log(sql(readFileSync('public/migracije/202611280025_payment_processing.sql', 'utf8')));
  console.log(sql(readFileSync('tests/payment-processing.sql', 'utf8')));
  console.log(
    sql(readFileSync('public/migracije/202611280026_final_payment_deadline.sql', 'utf8')),
  );
  console.log(
    sql(readFileSync('public/migracije/202611280026_final_payment_deadline.sql', 'utf8')),
  );
  console.log(sql(readFileSync('tests/final-payment-deadline.sql', 'utf8')));
  console.log(sql(readFileSync('tests/seo-center.sql', 'utf8')));
  // Keep the before/after snapshot in the same PostgreSQL session.
  console.log(
    sql(
      `create temp table seo_before_repeat as select (select count(*)from public.seo_articles)as articles,(select title from public.seo_pages where path='/usluge')as title;\n` +
        readFileSync('public/migracije/202612010027_seo_center.sql', 'utf8') +
        `\ndo $$begin if(select articles from seo_before_repeat)<>(select count(*)from public.seo_articles)or(select title from seo_before_repeat)is distinct from(select title from public.seo_pages where path='/usluge')then raise exception 'Ponavljanje SEO instalacije izmijenilo je podatke';end if;raise notice 'PASS: Ponavljanje javne SEO instalacije čuva članke i izmijenjena pravila';end$$;`,
    ),
  );

  console.log(
    sql(readFileSync('public/migracije/202612010028_promotion_new_subscribers.sql', 'utf8')),
  );
  console.log(sql(readFileSync('tests/promotion-new-subscribers.sql', 'utf8')));
  console.log(
    sql(readFileSync('public/migracije/202612010028_promotion_new_subscribers.sql', 'utf8')),
  );
  sql(
    `update public.promotion_campaigns set include_new_subscribers=true where id='e2800000-0000-4000-8000-000000000001';insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)values('e2800000-0000-4000-8000-000000000019','concurrent-promo@example.invalid',now(),' {"birthday_day":1,"birthday_month":1,"birthday_year":2000}');`,
  );
  const issuePromotions = () =>
    new Promise((resolve, reject) => {
      const child = spawn(
        'docker',
        ['exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-q'],
        { stdio: ['pipe', 'ignore', 'pipe'] },
      );
      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stderr }));
      child.stdin.end(
        `set role service_role;begin;select public.enqueue_active_promotions('e2800000-0000-4000-8000-000000000001',1000);select pg_sleep(0.2);commit;`,
      );
    });
  const promoConcurrent = await Promise.all([issuePromotions(), issuePromotions()]);
  if (promoConcurrent.some((r) => r.code !== 0))
    throw new Error(
      'Istodobno izdavanje promocija nije uspjelo: ' +
        promoConcurrent.map((r) => r.stderr).join('\n'),
    );
  console.log(
    sql(
      `do $$begin if(select count(*)from public.promotion_deliveries where campaign_id='e2800000-0000-4000-8000-000000000001'and user_id='e2800000-0000-4000-8000-000000000019')<>1 then raise exception 'Duplicirana promocijska isporuka';end if;raise notice 'PASS: Dva istodobna workera stvaraju točno jedan kod za novog korisnika';end$$;`,
    ),
  );

  console.log(
    'PostgreSQL integracijske provjere su prošle. Auth i Storage sheme su minimalni testni adapteri, ne puni Supabase.',
  );
} finally {
  spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
}
