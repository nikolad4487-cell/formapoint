import { test, expect } from '@playwright/test';
import { workspaceFixture, fixtureUser } from '../fixtures/workspace';
test('administracija prikazuje API podatke i zajednički dizajn-sustav', async ({ page }) => {
  await workspaceFixture(page, { admin: true });
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Administracija');
  await expect(page.locator('.admin-stats .stat-card')).toHaveCount(5);
  await expect(page.locator('.skeleton')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/admin/dizajn-sustav');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Dizajn-sustav');
  await page.getByRole('button', { name: 'Primarni gumb' }).click();
  await expect(page.getByRole('status')).toContainText('1');
  await page.getByLabel('E-mail za provjeru formata').fill('pogresno');
  await expect(page.getByText('Unesite ispravnu e-mail adresu.')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('korisnik ne može otvoriti administratorski prikaz', async ({ page }) => {
  await workspaceFixture(page);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nadzorna ploča');
});
test('prazni privatni prikazi nemaju izmišljene narudžbe i iznose', async ({ page }) => {
  await workspaceFixture(page, { empty: true });
  await page.goto('/app');
  await expect(page.getByRole('heading', { name: 'Započnite prvi projekt' })).toBeVisible();
  await expect(page.locator('.stat-card').first()).toContainText('0');
  await page.goto('/app/placanja');
  await expect(page.getByRole('heading', { name: 'Nema transakcija' })).toBeVisible();
  await expect(page.locator('.stat-card').first()).toContainText('0,00');
});
test('pogreška API-ja daje mogućnost ponovnog pokušaja', async ({ page }) => {
  await workspaceFixture(page, { fail: true });
  await page.goto('/app/narudzbe');
  await expect(page.getByRole('heading', { name: 'Podatke nije moguće učitati' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pokušaj ponovno' })).toBeVisible();
});

test('povratak na karticu i obnova iste sesije čuvaju otvoren obrazac artikla', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true });
  await page.clock.install();
  let roleReads = 0;
  let serviceReads = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/rest/v1/services') serviceReads++;
  });
  await page.route('**/rest/v1/user_roles?*', async (route) => {
    roleReads++;
    if (roleReads > 1) await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ json: [{ role: 'ADMIN' }] });
  });
  await page.goto('/admin/usluge');
  await page.getByRole('button', { name: 'Usluga', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nova usluga' });
  await dialog.getByLabel('Naziv', { exact: true }).fill('Nedovršeni novi artikl');
  await dialog.getByLabel('Slug', { exact: true }).fill('nedovrseni-artikl');
  await dialog
    .getByLabel('Opis', { exact: true })
    .fill('Ovaj opis mora ostati nakon povratka na karticu.');
  const initialRoles = roleReads,
    initialServices = serviceReads;
  // Make data stale, then fire the visibility/focus events used by both
  // Supabase session recovery and TanStack Query's window focus manager.
  await page.clock.fastForward(16000);
  await page.evaluate(async () => {
    let visibility = 'hidden';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    document.dispatchEvent(new Event('visibilitychange'));
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    const path = '/src/lib/supabase.ts';
    const { db } = await import(path);
    const { data } = await db.auth.getSession();
    const result = await db.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (result.error) throw result.error;
  });
  // Allow focus listeners/background requests to settle before negative checks.
  await page.waitForTimeout(500);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Naziv', { exact: true })).toHaveValue('Nedovršeni novi artikl');
  await expect(dialog.getByLabel('Opis', { exact: true })).toHaveValue(
    'Ovaj opis mora ostati nakon povratka na karticu.',
  );
  expect(roleReads).toBe(initialRoles);
  expect(serviceReads).toBe(initialServices);
  await page.route('**/auth/v1/token?grant_type=refresh_token', async (route) => {
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('sb-127-auth-token')!),
    );
    await route.fulfill({ json: { ...stored, expires_in: 3600 } });
  });
  await page.evaluate(async () => {
    const path = '/src/lib/supabase.ts';
    const { db } = await import(path);
    const result = await db.auth.refreshSession();
    if (result.error) throw result.error;
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Slug', { exact: true })).toHaveValue('nedovrseni-artikl');
  expect(roleReads).toBe(initialRoles);
  // A real sign-out must still discard private UI and revoke client access.
  await page.evaluate(async () => {
    const path = '/src/lib/supabase.ts';
    const { db } = await import(path);
    const result = await db.auth.signOut();
    if (result.error) throw result.error;
  });
  await expect(page).toHaveURL(/\/prijava$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('ponovljeni događaj prijave ne prekida početnu provjeru administratorskih ovlasti', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let roleReads = 0;
  await page.route('**/rest/v1/user_roles?*', async (route) => {
    roleReads++;
    await gate;
    await route.fulfill({ json: [{ role: 'ADMIN' }] });
  });
  await page.goto('/admin/usluge');
  await expect.poll(() => roleReads).toBeGreaterThan(0);
  await page.evaluate(async () => {
    const path = '/src/lib/supabase.ts';
    const { db } = await import(path);
    const { data } = await db.auth.getSession();
    const result = await db.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (result.error) throw result.error;
  });
  release();
  await expect(page.getByRole('heading', { name: 'Upravljanje katalogom' })).toBeVisible();
});

for (const admin of [false, true]) {
  test(`spremljeni profil odmah mijenja ime i inicijale ${admin ? 'administratora' : 'korisnika'}`, async ({
    page,
  }) => {
    await workspaceFixture(page, { admin });
    let stored = {
      id: fixtureUser,
      first_name: 'Ana',
      last_name: 'Horvat',
      phone: '0911111111',
      marketing_consent: false,
      birthday_day: 15,
      birthday_month: 6,
      birthday_year: 2000,
    };
    await page.route('**/rest/v1/profiles?*', async (route) => {
      if (route.request().method() === 'PATCH') {
        expect(new URL(route.request().url()).searchParams.get('select')).toBe('*');
        stored = { ...stored, ...route.request().postDataJSON() };
      }
      await route.fulfill({ json: [stored] });
    });
    await page.goto(admin ? '/admin/postavke?tab=profile' : '/app/profil');
    if (admin) await page.getByRole('button', { name: 'Osobni podaci', exact: true }).click();
    const account = page.locator('.account-link');
    await expect(account.locator('strong')).toHaveText('Ana Horvat');
    await page.getByLabel('Ime', { exact: true }).fill('Ivana');
    await page.getByLabel('Prezime', { exact: true }).fill('Novak');
    await page.getByLabel('Telefon', { exact: true }).fill('0922222222');
    await page.getByRole('button', { name: 'Spremi profil', exact: true }).click();
    await expect(account.locator('strong')).toHaveText('Ivana Novak');
    await expect(account.locator('.avatar')).toHaveText('IN');
    expect(stored.phone).toBe('0922222222');
    await page.reload();
    if (admin) await page.getByRole('button', { name: 'Osobni podaci', exact: true }).click();
    await expect(account.locator('strong')).toHaveText('Ivana Novak');
    await expect(page.getByLabel('Ime', { exact: true })).toHaveValue('Ivana');
    await expect(page.getByLabel('Prezime', { exact: true })).toHaveValue('Novak');
    const authName = await page.evaluate(
      () => JSON.parse(localStorage.getItem('sb-127-auth-token')!).user.user_metadata.first_name,
    );
    expect(authName).toBe('Test');
  });
}

test('spremanje profila bez ažuriranog retka ne prijavljuje uspjeh', async ({ page }) => {
  await workspaceFixture(page);
  const stored = {
    id: fixtureUser,
    first_name: 'Ana',
    last_name: 'Horvat',
    phone: '',
    marketing_consent: false,
  };
  await page.route('**/rest/v1/profiles?*', (route) =>
    route.fulfill({ json: route.request().method() === 'PATCH' ? [] : [stored] }),
  );
  await page.goto('/app/profil');
  await page.getByLabel('Ime', { exact: true }).fill('Ivana');
  await page.getByRole('button', { name: 'Spremi profil', exact: true }).click();
  await expect(
    page.getByText('Profil nije ažuriran. Osvježite stranicu i pokušajte ponovno.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.account-link strong')).toHaveText('Ana Horvat');
  await expect(page.getByText('Promjene su spremljene.', { exact: true })).toHaveCount(0);
});
