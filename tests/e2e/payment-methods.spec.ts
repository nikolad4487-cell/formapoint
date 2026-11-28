import { test, expect } from '@playwright/test';
import { workspaceFixture } from '../fixtures/workspace';
test.beforeEach(async ({ page }) => workspaceFixture(page, { admin: true, stripe: true }));
test('novčanik se dodaje skriven i prikazuje tek nakon potvrde Stripe postavki', async ({
  page,
}) => {
  const siteWrites: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PATCH' && r.url().includes('/site_settings')) siteWrites.push(r.url());
  });
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await expect(page.locator('.managed-payment-method')).toHaveCount(2);
  await expect(page.getByLabel('Učitaj ikonu KEKS Pay')).toHaveCount(0);
  await expect(page.getByLabel('Učitaj ikonu Google Pay')).toHaveCount(0);
  await page.getByRole('button', { name: 'Dodaj način plaćanja', exact: true }).click();
  await page.getByRole('combobox', { name: 'Metoda', exact: true }).selectOption('google_pay');
  await page.getByRole('button', { name: 'Dodaj metodu', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/app/placanja');
  await expect(page.locator('.payment-methods')).not.toContainText('Google Pay');
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  const method = page
    .locator('.managed-payment-method')
    .filter({ has: page.locator('strong', { hasText: 'Google Pay' }) });
  await method.getByRole('button', { name: 'Prikaži kupcima' }).click();
  const confirm = page.getByRole('button', { name: 'Potvrdi prikaz', exact: true });
  await expect(confirm).toBeDisabled();
  await page.getByRole('dialog').getByRole('checkbox').check();
  await confirm.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/app/placanja');
  await expect(page.locator('.payment-methods')).toContainText('Google Pay');
  await expect(page.locator('.payment-methods')).toContainText(
    'kada ih podržavaju vaš uređaj i kartica',
  );
  expect(siteWrites).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('uklanjanje metode mijenja javni popis, a nepovezani pružatelj ostaje u pripremi', async ({
  page,
}) => {
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await page.getByRole('button', { name: 'Ukloni način plaćanja Mastercard', exact: true }).click();
  await page.getByRole('button', { name: 'Potvrdi uklanjanje' }).click();
  await expect(page.locator('.managed-payment-method')).toHaveCount(1);
  await page.getByRole('button', { name: 'Dodaj način plaćanja', exact: true }).click();
  await page.getByRole('combobox', { name: 'Metoda', exact: true }).selectOption('custom');
  await page.getByLabel('Naziv metode').fill('KEKS Pay');
  await page.getByRole('button', { name: 'Dodaj metodu', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const method = page
    .locator('.managed-payment-method')
    .filter({ has: page.locator('strong', { hasText: 'KEKS Pay' }) });
  await expect(method).toContainText('Nije povezana s naplatom');
  await expect(method.getByRole('button', { name: 'Prikaži kupcima' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/app/placanja');
  await expect(page.locator('.payment-methods')).toContainText('Visa');
  await expect(page.locator('.payment-methods')).not.toContainText('Mastercard');
  await expect(page.locator('.payment-methods')).not.toContainText('KEKS Pay');
});
test('nenadograđena baza nudi točnu SQL datoteku za metode plaćanja', async ({ page }) => {
  await page.route('**/rest/v1/payment_methods*', (r) =>
    r.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'PGRST205', message: 'Missing schema' }),
    }),
  );
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await expect(page.getByText('Potrebna je nadogradnja načina plaćanja')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Preuzmi SQL nadogradnju 008' })).toHaveAttribute(
    'href',
    '/migracije/202610240008_payment_methods.sql',
  );
});

test('IBAN kartica uključuje bankovno plaćanje i pokazuje učitanu ikonu u naplati', async ({
  page,
}) => {
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await page.getByRole('button', { name: 'Dodaj način plaćanja', exact: true }).click();
  await page.getByRole('combobox', { name: 'Metoda', exact: true }).selectOption('iban');
  await page.getByRole('button', { name: 'Dodaj metodu', exact: true }).click();
  const iban = page
    .locator('.managed-payment-method')
    .filter({ has: page.getByText('IBAN', { exact: true }) });
  await expect(iban).toContainText('IBAN plaćanje isključeno');
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#142168';
    ctx.fillRect(0, 0, 16, 16);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('Učitaj ikonu IBAN', { exact: true }).setInputFiles({
    name: 'iban.png',
    mimeType: 'image/png',
    buffer: Buffer.from(source, 'base64'),
  });
  await expect(iban.getByRole('img', { name: 'Ikona IBAN' })).toBeVisible();
  await iban.getByRole('button', { name: 'Prikaži kupcima' }).click();
  await expect(iban).toContainText('IBAN plaćanje uključeno');
  await expect(page.getByLabel('Omogući IBAN plaćanje (jednokratno i 50/50)')).toBeChecked();
  await page.goto('/app/placanja');
  await expect(page.getByRole('img', { name: 'IBAN', exact: true })).toBeVisible();
  await expect(page.locator('.custom-payment-icons')).not.toContainText('IBAN');
  await page.goto('/app/kosarica');
  await page.getByRole('button', { name: 'Nastavi na narudžbu' }).click();
  await page.getByLabel('Naslov / tema zadatka').fill('Pregled bankovne ikone');
  await page.getByLabel('Predmet / područje').fill('Dokumenti');
  await page.getByLabel('Rok isporuke').fill('2035-12-20T14:00');
  await page
    .getByLabel('Detaljne upute', { exact: true })
    .fill('Uredite dokument prema zadanim uputama.');
  await page.getByRole('button', { name: 'Nastavi na plaćanje' }).click();
  await expect(page.getByRole('radio', { name: /IBAN - jednokratno/ })).toBeEnabled();
  await expect(
    page
      .getByRole('radio', { name: /IBAN - jednokratno/ })
      .locator('..')
      .locator('img'),
  ).toBeVisible();
});

test('stara prilagođena IBAN kartica nudi povezivanje uz očuvanje ikone', async ({ page }) => {
  await page.route('**/rest/v1/payment_methods*', (route) =>
    route.fulfill({
      json: [
        {
          id: 'legacy-iban',
          code: 'custom_iban',
          name: 'IBAN',
          provider: 'unconnected',
          enabled: false,
          verified: false,
          icon_url: null,
        },
      ],
    }),
  );
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await expect(page.getByText('Potrebno je povezati IBAN')).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Preuzmi SQL nadogradnju 011 za IBAN' }),
  ).toHaveAttribute('href', '/migracije/202610250011_bank_method.sql');
});

test('spremanje Aircash podataka čuva zasebne IBAN podatke', async ({ page }) => {
  let business: any = {
    id: true,
    legal_name: 'Test',
    address: '',
    contact_email: '',
    tax_status: '',
    notification_email: '',
    payment_recipient: 'IBAN primatelj',
    iban: 'HR1210010051863000160',
    bank_name: 'Postojeća banka',
    payment_phone: '',
    aircash_recipient: '',
    aircash_phone: '',
    aircash_instructions: '',
    created_at: '2026-10-01T10:00:00Z',
  };
  let payload: any;
  await page.route('**/rest/v1/business_settings*', (route) => {
    if (route.request().method() === 'PATCH') {
      payload = route.request().postDataJSON();
      business = { ...business, ...payload };
    }
    return route.fulfill({ json: [business] });
  });
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await page.getByLabel('Primatelj Aircash uplate').fill('Aircash primatelj');
  await page.getByLabel('Aircash broj telefona').fill('+385 91 123 4567');
  await page.getByLabel('Upute za Aircash uplatu').fill('Upišite broj narudžbe.');
  await page.getByRole('button', { name: 'Spremi Aircash podatke', exact: true }).click();
  await expect.poll(() => payload?.aircash_recipient).toBe('Aircash primatelj');
  expect(payload).toMatchObject({
    iban: 'HR1210010051863000160',
    payment_recipient: 'IBAN primatelj',
    bank_name: 'Postojeća banka',
    aircash_phone: '+385 91 123 4567',
  });
});

test('Aircash IBAN traži referencu i učitava izvornu sliku barkoda prije spremanja', async ({
  page,
}, testInfo) => {
  const { readFileSync } = await import('node:fs');
  const image = readFileSync('public/payment-icons/aircash.jpg');
  let business: any = {
    id: true,
    legal_name: 'Test',
    address: '',
    contact_email: '',
    tax_status: '',
    notification_email: '',
    payment_recipient: 'IBAN primatelj',
    iban: 'HR1210010051863000160',
    bank_name: 'Banka',
    payment_phone: '',
    aircash_recipient: 'Aircash primatelj',
    aircash_phone: '',
    aircash_instructions: '',
    aircash_iban: '',
    aircash_model: '',
    aircash_reference: '',
    aircash_bank_recipient: '',
    aircash_barcode_path: null,
    created_at: '2026-10-01T10:00:00Z',
  };
  let payload: any;
  let uploadedPath = '';
  let releaseUpload!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseUpload = resolve;
  });
  await page.route('**/rest/v1/business_settings*', (route) => {
    if (route.request().method() === 'PATCH') {
      payload = route.request().postDataJSON();
      business = { ...business, ...payload };
    }
    return route.fulfill({ json: [business] });
  });
  await page.route('**/storage/v1/object/payment-barcodes/**', async (route) => {
    uploadedPath = new URL(route.request().url()).pathname.split('/payment-barcodes/')[1];
    expect(route.request().postDataBuffer()!.includes(image)).toBe(true);
    await gate;
    await route.fulfill({ json: { Key: `payment-barcodes/${uploadedPath}` } });
  });
  await page.route('**/storage/v1/object/sign/payment-barcodes/**', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          json: { signedURL: `/object/sign/payment-barcodes/${uploadedPath}?token=test-only` },
        })
      : route.fulfill({ body: image, contentType: 'image/jpeg' }),
  );
  await page.goto('/admin/postavke');
  await page.getByRole('button', { name: 'Uplate i pravila' }).click();
  await page.getByLabel('Aircash IBAN', { exact: true }).fill('HR1210010051863000160');
  await page.getByRole('button', { name: 'Spremi Aircash podatke', exact: true }).click();
  await expect(page.getByText(/Poziv na broj Aircash uplate je obavezan/)).toBeVisible();
  expect(payload).toBeUndefined();
  await page
    .getByLabel('Poziv na broj Aircash uplate (obavezan uz IBAN)', { exact: true })
    .fill('1234567890');
  try {
    await page
      .getByLabel('Slika Aircash barkoda', { exact: false })
      .setInputFiles({ name: 'barcode.jpg', mimeType: 'image/jpeg', buffer: image });
    const save = page.getByRole('button', { name: 'Spremi Aircash podatke', exact: true });
    await expect(save).toBeDisabled();
    releaseUpload();
    await expect(save).toBeEnabled();
    await expect(
      page.getByRole('img', { name: 'Barkod za Aircash uplatu', exact: true }),
    ).toBeVisible();
    await save.click();
    await expect.poll(() => payload?.aircash_reference).toBe('1234567890');
    expect(payload).toMatchObject({
      aircash_iban: 'HR1210010051863000160',
      aircash_model: 'HR00',
      aircash_barcode_path: uploadedPath,
      iban: 'HR1210010051863000160',
      payment_recipient: 'IBAN primatelj',
    });
    expect(uploadedPath).toMatch(/^aircash\/[0-9a-f-]{36}\.jpg$/);
    await page.screenshot({ path: testInfo.outputPath('aircash-settings.png'), fullPage: true });
  } finally {
    releaseUpload();
  }
});
