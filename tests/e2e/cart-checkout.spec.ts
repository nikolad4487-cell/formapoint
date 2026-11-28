import { test, expect, type Page } from '@playwright/test';
import { workspaceFixture, fixtureOrders } from '../fixtures/workspace';
async function details(page: Page) {
  await page.getByRole('button', { name: 'Nastavi na narudžbu' }).click();
  await page.getByLabel('Naslov / tema zadatka').fill('Uređivanje mojih dokumenata');
  await page.getByLabel('Predmet / područje').fill('Dokumenti');
  await page.getByLabel('Rok isporuke').fill('2035-12-20T14:00');
  await page.getByLabel('Ime i prezime mentora').fill('Test mentor');
  await page
    .getByLabel('Detaljne upute', { exact: true })
    .fill('Uredite oba dokumenta prema priloženim uputama.');
  await page.getByRole('button', { name: 'Nastavi na plaćanje' }).click();
}
test('dodavanje artikala puni košaricu i ne kreira narudžbu', async ({ page }, testInfo) => {
  await workspaceFixture(page, { stripe: true });
  const unexpected: string[] = [];
  page.on('request', (r) => {
    if (
      r.url().includes('/create_order') ||
      r.url().includes('/checkout_cart_order') ||
      r.url().includes('/functions/v1/checkout')
    )
      unexpected.push(r.url());
  });
  await page.goto('/app/nova-narudzba');
  await page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Word dokumenti', exact: true }) })
    .getByRole('button', { name: 'Dodaj u košaricu' })
    .click();
  await page.getByRole('link', { name: 'Otvori košaricu' }).click();
  await expect(page.locator('.cart-total')).toContainText('50,02');
  await details(page);
  expect(unexpected).toEqual([]);
  await expect(page.getByRole('heading', { name: 'Pregled prije plaćanja' })).toBeVisible();
  await expect(page.locator('.checkout-review')).toContainText('Uređivanje mojih dokumenata');
  await expect(page.getByRole('radio')).toHaveCount(6);
  await page.screenshot({
    path: `/tmp/formapoint-checkout-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await expect(page.getByRole('radio', { name: /Google Pay/ })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /Apple Pay/ })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('IBAN 50/50 potvrđuje jednu narudžbu i prikazuje upute bez Stripe naplate', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({ json: { card: true, bank: true, google_pay: true, apple_pay: true } }),
  );
  let payload: Record<string, unknown> | undefined;
  let stripeCalls = 0;
  page.on('request', (r) => {
    if (r.url().includes('/functions/v1/checkout')) stripeCalls++;
  });
  await page.route('**/rest/v1/rpc/checkout_cart_order', async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: fixtureOrders[0].id });
  });
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          paid_cents: 0,
          payment_method: 'bank',
          bank_instructions: {
            recipient: 'Test primatelj',
            iban: 'HR1210010051863000160',
            bank: 'Test banka',
          },
          checkout_details: { course: 'Dokumenti', mentor: 'Test mentor' },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) => {
    expect(new URL(route.request().url()).searchParams.get('order')).toContain('installment');
    return route.fulfill({
      json: [
        { id: 'i1', installment: 1, amount_cents: 1251 },
        { id: 'i2', installment: 2, amount_cents: 1250 },
      ],
    });
  });
  await page.goto('/app/kosarica');
  await details(page);
  await expect(page.getByRole('radio', { name: /Google Pay/ })).toBeEnabled();
  await page.getByRole('radio', { name: /Plaćanje u 2 rate/ }).check();
  await page.getByRole('radio', { name: /IBAN - 2 rate/ }).check();
  await page.getByRole('button', { name: 'Potvrdi narudžbu za IBAN uplatu' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/narudzbe/${fixtureOrders[0].id}`));
  await expect(page.getByText('HR1210010051863000160', { exact: true })).toBeVisible();
  await expect(page.locator('.bank-instructions')).toContainText('12,51');
  await expect(page.getByRole('button', { name: 'Evidentiraj primljenu IBAN uplatu' })).toHaveCount(
    0,
  );
  expect(payload).toMatchObject({
    p_method: 'bank',
    p_model: 'split',
    p_title: 'Uređivanje mojih dokumenata',
    p_details: { course: 'Dokumenti', mentor: 'Test mentor' },
  });
  expect(typeof payload?.p_request).toBe('string');
  expect(stripeCalls).toBe(0);
});
test('administrator potvrđuje IBAN uplatu uz referencu bankovne transakcije', async ({ page }) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          paid_cents: 0,
          payment_method: 'bank',
          bank_instructions: {
            recipient: 'Test primatelj',
            iban: 'HR1210010051863000160',
            bank: 'Banka',
          },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) =>
    route.fulfill({ json: [{ id: 'i1', installment: 1, amount_cents: 1251 }] }),
  );
  let payload: unknown;
  await page.route('**/rest/v1/rpc/confirm_bank_payment', async (route) => {
    payload = route.request().postDataJSON();
    await route.fulfill({ json: 'bank-payment-test' });
  });
  await page.goto(`/admin/narudzbe/${fixtureOrders[0].id}`);
  await page.getByRole('button', { name: 'Evidentiraj primljenu IBAN uplatu' }).click();
  await expect(page.getByLabel('Iznos primljen na račun (€)')).toHaveValue('12,51');
  await page
    .getByLabel('Jedinstvena referenca transakcije s bankovnog izvoda')
    .fill('BANK-TEST-001');
  await page.getByRole('button', { name: 'Potvrdi provjerenu uplatu' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(payload).toEqual({
    p_order: fixtureOrders[0].id,
    p_amount: 1251,
    p_reference: 'BANK-TEST-001',
  });
});

test('neuspjelo otvaranje Stripea čuva narudžbu i ponavlja samo naplatu', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  let orders = 0,
    payments = 0;
  await page.route('**/rest/v1/rpc/checkout_cart_order', async (route) => {
    orders++;
    expect(route.request().postDataJSON()).toMatchObject({ p_method: 'card', p_model: 'split' });
    await route.fulfill({ json: fixtureOrders[0].id });
  });
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({ json: [{ ...fixtureOrders[0], status: 'deposit_pending', paid_cents: 0 }] }),
  );
  await page.route('**/functions/v1/checkout', async (route) => {
    payments++;
    await route.fulfill({ status: 503, json: { error: 'Provider temporarily unavailable' } });
  });
  await page.goto('/app/kosarica');
  await details(page);
  await page.getByRole('radio', { name: /Plaćanje u 2 rate/ }).check();
  await page.getByRole('radio', { name: /Kartica - 2 rate/ }).check();
  await page.getByRole('button', { name: 'Potvrdi i nastavi na sigurnu naplatu' }).click();
  await expect(
    page.getByText(
      'Narudžba je spremljena. Naplata nije otvorena; pokušajte ponovno u detaljima narudžbe.',
    ),
  ).toBeVisible();
  expect(orders).toBe(1);
  expect(payments).toBe(1);
  await page.getByRole('button', { name: 'Plati putem Stripea' }).click();
  await expect.poll(() => payments).toBe(2);
  expect(orders).toBe(1);
});

test('postavke odvojeno spremaju IBAN i uključuju bankovno plaćanje', async ({ page }) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await page.getByLabel('Primatelj (naziv tvrtke ili obrta)').fill('Test primatelj');
  await page.getByLabel('IBAN', { exact: true }).fill('HR1210010051863000160');
  const bankWrite = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().includes('/business_settings'),
  );
  await page.getByRole('button', { name: 'Spremi podatke za uplatu' }).click();
  expect((await bankWrite).postDataJSON()).toMatchObject({
    iban: 'HR1210010051863000160',
    payment_recipient: 'Test primatelj',
  });
  await expect(page.getByRole('button', { name: 'Spremi podatke za uplatu' })).toBeEnabled();
  await page.getByLabel('Omogući IBAN plaćanje (jednokratno i 50/50)').check();
  const settingWrite = page.waitForRequest(
    (r) => r.method() === 'PATCH' && r.url().includes('/site_settings'),
  );
  await page.getByRole('button', { name: 'Spremi plaćanje i pravila' }).click();
  expect((await settingWrite).postDataJSON()).toMatchObject({
    bank_enabled: true,
    stripe_enabled: true,
    maintenance: false,
  });
});

test('nedostajuća checkout nadogradnja nudi SQL 010 prije uključivanja IBAN-a', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Missing function' } }),
  );
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await expect(
    page.getByRole('link', { name: 'SQL nadogradnju 010', exact: true }),
  ).toHaveAttribute('href', '/migracije/202610250010_cart_checkout.sql');
  await expect(page.getByLabel('Omogući IBAN plaćanje (jednokratno i 50/50)')).toBeDisabled();
});

test('POPUST10 nudi samo jednokratnu karticu i uklanjanje vraća ostale metode', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({ json: { card: true, bank: true, google_pay: true, apple_pay: true } }),
  );
  await page.route('**/rest/v1/rpc/cart_pricing', (route) => {
    const applied = route.request().postDataJSON().p_promo === 'POPUST10';
    return route.fulfill({
      json: {
        subtotal: 2501,
        discount: applied ? 250 : 0,
        total: applied ? 2251 : 2501,
        split: !applied,
        count: 1,
        payment_restriction: applied ? 'card_full' : 'any',
        coupon_payment_rules_ready: true,
      },
    });
  });
  await page.goto('/app/kosarica');
  await page.getByLabel('Imate kod za popust?').fill('POPUST10');
  await page.getByRole('button', { name: 'Primijeni', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'POPUST10 vrijedi samo' })).toBeVisible();
  await expect(page.locator('.cart-total')).toContainText('22,51');
  await details(page);
  await expect(page.getByRole('radio', { name: /Plaćanje u 2 rate/ })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /IBAN/ })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Google Pay/ })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /Kartica/ })).toBeChecked();
  await page.getByRole('button', { name: 'Ukloni kupon', exact: true }).click();
  await expect(page.locator('.cart-total')).toContainText('25,01');
  await expect(page.getByRole('radio', { name: /Plaćanje u 2 rate/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /IBAN/ })).toBeVisible();
});

test('POPUST10 bez serverske nadogradnje ne dopušta potvrdu narudžbe', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/cart_pricing', (route) =>
    route.fulfill({ json: { subtotal: 2501, discount: 250, total: 2251, split: true, count: 1 } }),
  );
  await page.goto('/app/kosarica');
  await page.getByLabel('Imate kod za popust?').fill('POPUST10');
  await page.getByRole('button', { name: 'Primijeni', exact: true }).click();
  await expect(page.getByRole('link', { name: 'SQL nadogradnju 017' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nastavi na narudžbu' })).toBeDisabled();
});

test('promjena cijene prije potvrde osvježava sažetak bez stvaranja narudžbe', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  let changed = false,
    created = 0;
  await page.route('**/rest/v1/cart_items**', (route) =>
    route.fulfill({
      json: [
        {
          id: 'price-change-cart',
          service_id: fixtureOrders[0].user_id,
          quantity: 1,
          services: {
            id: fixtureOrders[0].user_id,
            name: 'Usluga s novom cijenom',
            description: 'Provjera cijene',
            price_cents: changed ? 3500 : 2501,
            split_enabled: true,
            split_min_cents: 200,
          },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/rpc/cart_pricing', (route) =>
    route.fulfill({
      json: {
        subtotal: changed ? 3500 : 2501,
        total: changed ? 3500 : 2501,
        discount: 0,
        count: 1,
        split: true,
      },
    }),
  );
  await page.route('**/rest/v1/rpc/checkout_cart_order', (route) => {
    created++;
    return route.fulfill({ json: fixtureOrders[0].id });
  });
  await page.goto('/app/kosarica');
  await details(page);
  changed = true;
  await page.getByRole('button', { name: 'Potvrdi i nastavi na sigurnu naplatu' }).click();
  await expect(
    page.getByText(
      'Cijena ili uvjeti su ažurirani. Pregledajte sažetak i ponovno potvrdite narudžbu.',
    ),
  ).toBeVisible();
  await expect(page.locator('.cart-total')).toContainText('35,00');
  expect(created).toBe(0);
});

test('Aircash checkout sprema narudžbu i upute bez otvaranja Stripe naplate', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({
      json: {
        card: true,
        bank: true,
        google_pay: false,
        apple_pay: false,
        aircash: true,
        paypal: true,
      },
    }),
  );
  let payload: any;
  let onlineCalls = 0;
  page.on('request', (request) => {
    if (request.url().includes('/functions/v1/checkout')) onlineCalls++;
  });
  await page.route('**/rest/v1/rpc/checkout_cart_order', (route) => {
    payload = route.request().postDataJSON();
    return route.fulfill({ json: fixtureOrders[0].id });
  });
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          paid_cents: 0,
          payment_method: 'aircash',
          payment_model: 'full',
          aircash_instructions: {
            recipient: 'Aircash primatelj',
            phone: '+385 91 123 4567',
            instructions: 'Upišite broj narudžbe.',
          },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) =>
    route.fulfill({ json: [{ id: 'air-i1', installment: 1, amount_cents: 2501 }] }),
  );
  await page.goto('/app/kosarica');
  await details(page);
  await page.getByRole('radio', { name: /Aircash - jednokratno/ }).check();
  const logo = page
    .locator('.checkout-methods label')
    .filter({ has: page.getByRole('radio', { name: /Aircash - jednokratno/ }) })
    .locator('img');
  await expect(logo).toHaveAttribute('src', '/payment-icons/aircash.jpg');
  await expect
    .poll(() => logo.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(200);

  await page
    .getByRole('button', { name: 'Potvrdi narudžbu za Aircash uplatu', exact: true })
    .click();
  await expect(page.locator('.bank-instructions')).toContainText('Aircash uplata · jednokratno');
  await expect(page.locator('.bank-instructions')).toContainText('+385 91 123 4567');
  await expect(page.locator('.bank-instructions')).toContainText('Upišite broj narudžbe.');
  expect(payload).toMatchObject({ p_method: 'aircash', p_model: 'full' });
  expect(onlineCalls).toBe(0);
});

test('Aircash podržava 50/50, a PayPal samo jednokratno plaćanje', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({
      json: {
        card: true,
        bank: true,
        google_pay: false,
        apple_pay: false,
        aircash: true,
        paypal: true,
      },
    }),
  );
  await page.goto('/app/kosarica');
  await details(page);
  await expect(page.getByRole('radio', { name: /PayPal/ })).toBeEnabled();
  await page.getByRole('radio', { name: /Plaćanje u 2 rate/ }).check();
  await expect(page.getByRole('radio', { name: /PayPal/ })).toBeDisabled();
  await page.getByRole('radio', { name: /Aircash - 2 rate/ }).check();
  await expect(page.getByRole('radio', { name: /Aircash - 2 rate/ })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('administrator potvrđuje Aircash transakciju uz točan iznos i referencu', async ({ page }) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          paid_cents: 0,
          payment_method: 'aircash',
          aircash_instructions: { recipient: 'Test primatelj', phone: '+385911234567' },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) =>
    route.fulfill({ json: [{ id: 'air-i1', installment: 1, amount_cents: 1251 }] }),
  );
  let saved: any;
  await page.route('**/rest/v1/rpc/confirm_aircash_payment', (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: 'aircash-payment-id' });
  });
  await page.goto(`/admin/narudzbe/${fixtureOrders[0].id}`);
  await page
    .getByRole('button', { name: 'Evidentiraj primljenu Aircash uplatu', exact: true })
    .click();
  await page.getByLabel('Jedinstvena referenca Aircash transakcije').fill('AIR-TRANSACTION-123');
  await page.getByRole('button', { name: 'Potvrdi provjerenu uplatu', exact: true }).click();
  await expect.poll(() => saved?.p_reference).toBe('AIR-TRANSACTION-123');
  expect(saved.p_amount).toBe(1251);
});

test('odabir PayPala potvrđuje PayPal narudžbu i otvara sigurni checkout', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (route) =>
    route.fulfill({
      json: {
        card: true,
        bank: true,
        google_pay: false,
        apple_pay: false,
        aircash: true,
        paypal: true,
      },
    }),
  );
  let payload: any;
  await page.route('**/rest/v1/rpc/checkout_cart_order', (route) => {
    payload = route.request().postDataJSON();
    return route.fulfill({ json: fixtureOrders[0].id });
  });
  await page.route('**/functions/v1/checkout', (route) =>
    route.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_test_paypal_fixture' } }),
  );
  await page.route('https://checkout.stripe.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Testni sigurni checkout</h1>' }),
  );
  await page.goto('/app/kosarica');
  await details(page);
  await page.getByRole('radio', { name: /PayPal/ }).check();
  await page
    .getByRole('button', { name: 'Potvrdi i nastavi na sigurnu naplatu', exact: true })
    .click();
  await expect(page).toHaveURL('https://checkout.stripe.com/c/pay/cs_test_paypal_fixture');
  expect(payload).toMatchObject({ p_method: 'paypal', p_model: 'full' });
});

test('Aircash narudžba prikazuje IBAN, model, obavezni poziv i barkod', async ({
  page,
}, testInfo) => {
  const { readFileSync } = await import('node:fs');
  await workspaceFixture(page, { stripe: true });
  const path = 'aircash/b2300000-0000-4000-8000-000000000001.jpg';
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          paid_cents: 0,
          payment_method: 'aircash',
          payment_model: 'full',
          aircash_instructions: {
            recipient: 'Primatelj',
            iban: 'HR1210010051863000160',
            model: 'HR00',
            reference: '1234567890',
            bank_recipient: 'Aircash primatelj banke',
            barcode_path: path,
          },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) =>
    route.fulfill({ json: [{ id: 'barcode-i1', installment: 1, amount_cents: 2501 }] }),
  );
  await page.route('**/storage/v1/object/sign/payment-barcodes/**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: { signedURL: `/object/sign/payment-barcodes/${path}?token=test-only` },
        })
      : route.fulfill({
          body: readFileSync('public/payment-icons/aircash.jpg'),
          contentType: 'image/jpeg',
        }),
  );
  await page.route('**/rest/v1/order_items?*', (route) =>
    route.fulfill({ json: [{ name: 'Završni rad - izrada', quantity: 1, total_cents: 2501 }] }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  const instructions = page.locator('.bank-instructions');
  await expect(instructions).toContainText('HR1210010051863000160');
  await expect(instructions).toContainText('HR00');
  await expect(instructions).toContainText('Poziv na broj je OBAVEZAN.');
  await expect(instructions).toContainText(
    'Ako nema zasebnog polja za poziv na broj, upišite ga u opis plaćanja.',
  );
  await expect(
    instructions.locator('dd').filter({ hasText: 'Završni rad - izrada' }),
  ).toContainText('(Dodaj poziv na broj ako nemaš posebno polje za njega)');
  await expect(instructions).toContainText('Automatski popunjen iznos: 25,01');
  const generated = page.getByRole('img', {
    name: 'Barkod za uplatu s automatski popunjenim iznosom',
    exact: true,
  });
  await expect(generated).toBeVisible();
  const box = await generated.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(320);
  expect(box!.height).toBeLessThan(180);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(
    testInfo.outputPath('payment-barcode.png'),
    Buffer.from((await generated.getAttribute('src'))!.split(',')[1], 'base64'),
  );
  await page.getByText('Učitani barkod iz postavki (pričuvni)', { exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Barkod za Aircash uplatu', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Otvori sliku barkoda u punoj veličini' }),
  ).toHaveAttribute('href', /object\/sign\/payment-barcodes\//);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('bankovni barkod prati prvu i drugu uplatu 50/50', async ({ page }, testInfo) => {
  await workspaceFixture(page, { stripe: true });
  let final = false;
  await page.route('**/rest/v1/orders?*', (route) =>
    route.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: final ? 'final_pending' : 'deposit_pending',
          paid_cents: final ? 1251 : 0,
          payment_method: 'bank',
          payment_model: 'split',
          bank_instructions: { recipient: 'Nikola Đurić', iban: 'HR1210010051863000160' },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/order_items?*', (route) =>
    route.fulfill({ json: [{ name: 'Završni rad - izrada', quantity: 1, total_cents: 2501 }] }),
  );
  await page.route('**/rest/v1/payment_installments?*', (route) =>
    route.fulfill({
      json: [
        { id: 'split-i1', installment: 1, amount_cents: 1251 },
        { id: 'split-i2', installment: 2, amount_cents: 1250 },
      ],
    }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  const img = page.getByRole('img', {
    name: 'Barkod za uplatu s automatski popunjenim iznosom',
    exact: true,
  });
  await expect(img).toBeVisible();
  await expect(page.locator('.generated-payment-barcode')).toContainText('12,51');
  const first = await img.getAttribute('src');
  const { writeFile } = await import('node:fs/promises');
  await writeFile(
    testInfo.outputPath('payment-barcode-first.png'),
    Buffer.from(first!.split(',')[1], 'base64'),
  );
  final = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'IBAN 2. uplata · nakon izrade' })).toBeVisible();
  await expect(img).toBeVisible();
  await expect(page.locator('.generated-payment-barcode')).toContainText('12,50');
  const second = await img.getAttribute('src');
  expect(second).not.toBe(first);
  await writeFile(
    testInfo.outputPath('payment-barcode-second.png'),
    Buffer.from(second!.split(',')[1], 'base64'),
  );
});
