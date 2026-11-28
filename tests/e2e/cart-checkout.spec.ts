import { test, expect, type Page } from '@playwright/test';
import { workspaceFixture, fixtureOrders, fixtureServices } from '../fixtures/workspace';
async function details(page: Page) {
  await page.getByRole('button', { name: 'Nastavi na narudžbu' }).click();
  await page.getByLabel('Naslov / tema zadatka').fill('Uređivanje mojih dokumenata');
  await page.getByLabel('Predmet / područje').fill('Dokumenti');
  await page.getByLabel('Rok isporuke').fill('2035-12-20T14:00');
  await page.getByLabel('Ime i prezime mentora').fill('Test mentor');
  await page
    .getByRole('textbox', { name: 'Detaljne upute', exact: true })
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

test('trošak obrade prati metodu, model i kupon bez promjene cijene artikla', async ({
  page,
}, testInfo) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/rpc/checkout_options', (r) =>
    r.fulfill({
      json: {
        card: true,
        bank: true,
        aircash: true,
        paypal: true,
        google_pay: false,
        apple_pay: false,
      },
    }),
  );
  await page.route('**/rest/v1/rpc/cart_pricing', (r) => {
    const coupon = Boolean(r.request().postDataJSON().p_promo);
    // Poslužiteljski odgovori su fiksni očekivani iznosi, bez preslikavanja formule u test.
    const stripe_full = coupon
      ? { base: 2700, fee: 66, total: 2766, installments: [{ base: 2700, fee: 66, total: 2766 }] }
      : { base: 3000, fee: 71, total: 3071, installments: [{ base: 3000, fee: 71, total: 3071 }] };
    return r.fulfill({
      json: {
        subtotal: 3000,
        discount: coupon ? 300 : 0,
        total: coupon ? 2700 : 3000,
        split: true,
        count: 1,
        processing_ready: true,
        processing_plans: {
          stripe_full,
          stripe_split: {
            base: 3000,
            fee: 96,
            total: 3096,
            installments: [
              { base: 1500, fee: 48, total: 1548 },
              { base: 1500, fee: 48, total: 1548 },
            ],
          },
          manual_full: {
            base: 3000,
            fee: 0,
            total: 3000,
            installments: [{ base: 3000, fee: 0, total: 3000 }],
          },
          manual_split: {
            base: 3000,
            fee: 0,
            total: 3000,
            installments: [
              { base: 1500, fee: 0, total: 1500 },
              { base: 1500, fee: 0, total: 1500 },
            ],
          },
        },
      },
    });
  });
  await page.route('**/rest/v1/cart_items?*', (r) =>
    r.fulfill({
      json: [
        {
          id: 'cost-cart-row',
          service_id: fixtureServices[0].id,
          quantity: 1,
          services: { ...fixtureServices[0], price_cents: 3000 },
        },
      ],
    }),
  );
  await page.goto('/app/kosarica');
  await expect(page.locator('.cart-total')).toContainText('30,71');
  await expect(page.locator('.processing-cost')).toContainText('0,71');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page
    .locator('.processing-cost')
    .screenshot({ path: testInfo.outputPath('processing-breakdown.png') });
  await details(page);
  await page.getByRole('radio', { name: /Plaćanje u 2 rate/ }).check();
  await expect(page.locator('.cart-total')).toContainText('30,96');
  await expect(page.locator('.checkout-due')).toContainText('15,48');
  await page.getByRole('radio', { name: /IBAN - 2 rate/ }).check();
  await expect(page.locator('.cart-total')).toContainText('30,00');
  await expect(page.locator('.checkout-due')).toContainText('15,00');
  await page.getByRole('radio', { name: /Aircash - 2 rate/ }).check();
  await expect(page.locator('.cart-total')).toContainText('30,00');
  await page.getByRole('radio', { name: /Plaćanje u cijelosti/ }).check();
  await page.getByRole('radio', { name: /Kartica - jednokratno/ }).check();
  await expect(page.locator('.cart-total')).toContainText('30,71');
  await page.locator('.wizard-steps button').first().click();
  await page.getByLabel('Imate kod za popust?').fill('TEST10');
  await page.getByRole('button', { name: 'Primijeni', exact: true }).click();
  await expect(page.locator('.processing-cost')).toContainText('27,00');
  await expect(page.locator('.cart-total')).toContainText('27,66');
  await details(page);
  let payload: any;
  await page.route('**/rest/v1/rpc/checkout_cart_payment', (r) => {
    payload = r.request().postDataJSON();
    return r.fulfill({ json: fixtureOrders[0].id });
  });
  await page.route('**/functions/v1/checkout', (r) =>
    r.fulfill({ json: { url: 'https://checkout.stripe.com/c/pay/cs_processing_test' } }),
  );
  await page.route('https://checkout.stripe.com/**', (r) =>
    r.fulfill({ body: '<h1>Test naplate</h1>', contentType: 'text/html' }),
  );
  await page
    .getByRole('button', { name: 'Potvrdi i nastavi na sigurnu naplatu', exact: true })
    .click();
  await expect(page).toHaveURL('https://checkout.stripe.com/c/pay/cs_processing_test');
  expect(payload).toMatchObject({
    p_expected_total: 2766,
    p_method: 'card',
    p_model: 'full',
    p_promo: 'TEST10',
  });
});

test('administrator uređuje troškove i dobiva poslužiteljski pregled izračuna', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true });
  let settings = {
    id: true,
    enabled: true,
    percent_bps: 150,
    fixed_cents: 25,
    updated_at: '2026-11-28T00:00:00Z',
  };
  await page.route('**/rest/v1/payment_processing_settings?*', (r) => {
    expect(new URL(r.request().url()).searchParams.get('order')).toBe('updated_at.desc');
    return r.fulfill({ json: [settings] });
  });
  let saved: any;
  await page.route('**/rest/v1/rpc/save_payment_processing', (r) => {
    saved = r.request().postDataJSON();
    settings = {
      ...settings,
      enabled: saved.p_enabled,
      percent_bps: Number(saved.p_percent) * 100,
      fixed_cents: saved.p_fixed,
      updated_at: '2026-11-28T01:00:00Z',
    };
    return r.fulfill({ json: null });
  });
  await page.route('**/rest/v1/rpc/preview_payment_processing', (r) =>
    r.fulfill({
      json: {
        base: 3000,
        fee: settings.enabled ? 71 : 0,
        total: settings.enabled ? 3071 : 3000,
        installments: [{ base: 3000, fee: 71, total: 3071 }],
      },
    }),
  );
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila', exact: true }).click();
  const section = page.locator('.processing-settings');
  await expect(section.locator('.processing-cost')).toContainText('30,71');
  await section.getByLabel('Automatski obračunaj trošak Stripe naplate').uncheck();
  await section.getByLabel('Postotna naknada (%)').fill('2.50');
  await section.getByLabel('Fiksna naknada po transakciji (€)').fill('0,30');
  await section.getByRole('button', { name: 'Spremi troškove obrade', exact: true }).click();
  await expect.poll(() => saved?.p_enabled).toBe(false);
  expect(saved.p_percent).toBe('2.50');
  expect(saved.p_fixed).toBe(30);
  await expect(section.locator('.processing-cost')).toContainText('30,00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('promjena troška prije potvrde traži ponovni pregled bez stvaranja narudžbe', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  let changed = false,
    created = 0;
  await page.route('**/rest/v1/rpc/cart_pricing', (r) =>
    r.fulfill({
      json: {
        subtotal: 3000,
        discount: 0,
        total: 3000,
        split: false,
        count: 1,
        processing_ready: true,
        processing_plans: {
          stripe_full: {
            base: 3000,
            fee: changed ? 80 : 71,
            total: changed ? 3080 : 3071,
            installments: [{ base: 3000, fee: changed ? 80 : 71, total: changed ? 3080 : 3071 }],
          },
        },
      },
    }),
  );
  await page.route('**/rest/v1/cart_items?*', (r) =>
    r.fulfill({
      json: [
        {
          id: 'cost-cart-row',
          service_id: fixtureServices[0].id,
          quantity: 1,
          services: { ...fixtureServices[0], price_cents: 3000 },
        },
      ],
    }),
  );
  await page.route('**/rest/v1/rpc/checkout_cart_payment', (r) => {
    created++;
    return r.fulfill({ json: fixtureOrders[0].id });
  });
  await page.goto('/app/kosarica');
  await details(page);
  changed = true;
  await page
    .getByRole('button', { name: 'Potvrdi i nastavi na sigurnu naplatu', exact: true })
    .click();
  await expect(
    page.getByText(
      'Cijena ili uvjeti su ažurirani. Pregledajte sažetak i ponovno potvrdite narudžbu.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.locator('.cart-total')).toContainText('30,80');
  expect(created).toBe(0);
});

test('individualna ponuda pokazuje trošak prije prihvaćanja i pri promjeni modela', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  const quoteId = 'b2500000-0000-4000-8000-000000000025';
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'quote_sent',
          total_cents: null,
          paid_cents: 0,
          payment_method: 'card',
        },
      ],
    }),
  );
  await page.route('**/rest/v1/quotes?*', (r) =>
    r.fulfill({
      json: [
        {
          id: quoteId,
          order_id: fixtureOrders[0].id,
          version: 1,
          description: 'Individualni dogovor',
          total_cents: 3000,
          expires_at: '2035-12-01T00:00:00Z',
          accepted_at: null,
          rejected_at: null,
          split_enabled: true,
        },
      ],
    }),
  );
  await page.route('**/rest/v1/rpc/quote_payment_pricing', (r) =>
    r.fulfill({
      json:
        r.request().postDataJSON().p_model === 'split'
          ? {
              base: 3000,
              fee: 96,
              total: 3096,
              installments: [
                { base: 1500, fee: 48, total: 1548 },
                { base: 1500, fee: 48, total: 1548 },
              ],
            }
          : {
              base: 3000,
              fee: 71,
              total: 3071,
              installments: [{ base: 3000, fee: 71, total: 3071 }],
            },
    }),
  );
  let accepted: any;
  await page.route('**/rest/v1/rpc/accept_quote', (r) => {
    accepted = r.request().postDataJSON();
    return r.fulfill({ json: null });
  });
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await expect(page.locator('.processing-cost')).toContainText('30,71');
  await page.getByRole('combobox', { name: 'Model plaćanja', exact: true }).selectOption('split');
  await expect(page.locator('.processing-cost')).toContainText('30,96');
  await page.getByRole('button', { name: 'Prihvati ponudu', exact: true }).click();
  await expect.poll(() => accepted?.p_model).toBe('split');
  expect(accepted.p_quote).toBe(quoteId);
});

test('50/50 prikazuje datum predaje, dospijeće i uvjet zaključanog izvornika', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'final_pending',
          payment_method: 'card',
          payment_model: 'split',
          total_cents: 6000,
          paid_cents: 3000,
          work_published_at: '2026-11-30T10:00:00+01:00',
          final_payment_due_at: '2026-12-14T23:59:59.999+01:00',
          final_payment_window_days: 14,
          final_payment_workday_adjustment: true,
        },
      ],
    }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  const info = page.getByRole('region', { name: 'Rok druge uplate' });
  await expect(info).toContainText('30. studenoga 2026.');
  await expect(info).toContainText('14. prosinca 2026.');
  await expect(info).toContainText('subotu, nedjelju ili blagdan');
  await expect(info).toContainText('Završni izvornik ostaje zaključan');
  await expect(info).toContainText('Istek roka ne otključava');
});

test('jednokratna narudžba ne prikazuje rok druge uplate', async ({ page }) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          payment_method: 'card',
          payment_model: 'full',
          paid_cents: 0,
        },
      ],
    }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await expect(page.getByRole('region', { name: 'Rok druge uplate' })).toHaveCount(0);
});

test('administrator u korisničkom prikazu ne pokreće naplatu gostujuće narudžbe drugog vlasnika', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          user_id: 'b2600000-0000-4000-8000-000000000001',
          status: 'deposit_pending',
          payment_method: 'card',
          paid_cents: 0,
        },
      ],
    }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await expect(
    page.getByRole('heading', { name: 'Plaćanje iz drugog računa nije dostupno' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Plati putem Stripea' })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Otvori narudžbu u administraciji' }),
  ).toHaveAttribute('href', `/admin/narudzbe/${fixtureOrders[0].id}`);
});

test('poslovna pogreška naplate ima jasnu poruku umjesto generičke integracijske pogreške', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        { ...fixtureOrders[0], status: 'deposit_pending', payment_method: 'card', paid_cents: 0 },
      ],
    }),
  );
  const message = 'Narudžba nije povezana s računom iz kojeg pokušavate platiti.';
  await page.route('**/functions/v1/checkout', (r) =>
    r.fulfill({ status: 403, json: { code: 'checkout_not_owner', error: message } }),
  );
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await page.getByRole('button', { name: 'Plati putem Stripea', exact: true }).click();
  await expect(page.getByText(message, { exact: true })).toBeVisible();
});

test('administrator izričito usvaja trošak na svojoj staroj neplaćenoj narudžbi', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true, stripe: true });
  let adopted = false;
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          payment_method: 'card',
          payment_model: 'full',
          paid_cents: 0,
          total_cents: adopted ? 3071 : 3000,
          base_total_cents: adopted ? 3000 : null,
          processing_fee_cents: adopted ? 71 : 0,
        },
      ],
    }),
  );
  await page.route('**/rest/v1/rpc/preview_payment_processing', (r) =>
    r.fulfill({
      json: {
        base: 3000,
        fee: 71,
        total: 3071,
        installments: [{ base: 3000, fee: 71, total: 3071 }],
      },
    }),
  );
  let payload: any;
  await page.route('**/functions/v1/checkout', (r) => {
    payload = r.request().postDataJSON();
    adopted = true;
    return r.fulfill({ json: { ok: true, repriced: true, total: 3071 } });
  });
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await page.getByRole('button', { name: 'Primijeni aktualni trošak obrade', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Promijeniti obračun ove neplaćene narudžbe?' });
  await expect(dialog.locator('.processing-cost')).toContainText('30,71');
  await dialog.getByRole('button', { name: 'Potvrdi novi obračun', exact: true }).click();
  await expect.poll(() => payload?.action).toBe('refresh_legacy_processing');
  expect(payload.expected_total).toBe(3071);
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Primijeni aktualni trošak obrade', exact: true }),
  ).toHaveCount(0);
});

test('nakon zatvaranja Stripe kartice korisnik odmah mijenja karticu u IBAN i natrag', async ({
  page,
}) => {
  await workspaceFixture(page, { stripe: true });
  let method = 'card';
  const actions: string[] = [];
  await page.route('**/rest/v1/rpc/checkout_options', (r) =>
    r.fulfill({ json: { card: true, bank: true } }),
  );
  await page.route('**/rest/v1/orders?*', (r) =>
    r.fulfill({
      json: [
        {
          ...fixtureOrders[0],
          status: 'deposit_pending',
          payment_method: method,
          payment_model: 'full',
          paid_cents: 0,
          base_total_cents: 3000,
          processing_fee_cents: method === 'bank' ? 0 : 71,
          total_cents: method === 'bank' ? 3000 : 3071,
          bank_instructions:
            method === 'bank' ? { recipient: 'Primatelj', iban: 'HR1210010051863000160' } : null,
        },
      ],
    }),
  );
  await page.route('**/functions/v1/checkout', (r) => {
    const data = r.request().postDataJSON();
    actions.push(data.action);
    method = data.method;
    return r.fulfill({ json: { ok: true, method_changed: true, method } });
  });
  await page.goto(`/app/narudzbe/${fixtureOrders[0].id}`);
  await page.getByRole('button', { name: 'Promijeni način plaćanja' }).click();
  await page
    .getByRole('combobox', { name: /Način plaćanja za ugovoreni model/ })
    .selectOption('bank');
  await expect(page.getByRole('button', { name: 'Plati putem Stripea', exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByText('HR1210010051863000160', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Promijeni način plaćanja' }).click();
  await page
    .getByRole('combobox', { name: /Način plaćanja za ugovoreni model/ })
    .selectOption('card');
  await expect(
    page.getByRole('button', { name: 'Plati putem Stripea', exact: true }),
  ).toBeVisible();
  await expect(page.locator('.processing-cost').first()).toContainText('30,71');
  expect(actions).toEqual(['change_payment_method', 'change_payment_method']);
});
