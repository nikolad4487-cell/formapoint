import { test, expect, type Page } from '@playwright/test';
import { workspaceFixture, fixtureUser } from '../fixtures/workspace';
const origin = 'https://admin.formapoint.online';
async function adminHost(page: Page) {
  // Serve the real development application under the production hostname.
  await page.route('https://admin.formapoint.online/**', async (route) => {
    const u = new URL(route.request().url());
    const response = await route.fetch({ url: 'http://127.0.0.1:5175' + u.pathname + u.search });
    await route.fulfill({ response });
  });
}
test('admin poddomena otvara administraciju bez promjene prikaza', async ({ page }) => {
  await workspaceFixture(page, { admin: true });
  await adminHost(page);
  await page.goto(origin);
  await expect(page).toHaveURL(origin + '/admin');
  await expect(page.getByRole('heading', { name: 'Administracija', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Korisnički prikaz', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Kategorije', exact: true, includeHidden: true }),
  ).toBeAttached();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex,nofollow');
});
test('admin prijava nema registraciju ni kupnju kao gost i pamti administratorsku poveznicu', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true, signedIn: false });
  await adminHost(page);
  await page.goto(origin + '/admin/narudzbe');
  await expect(page).toHaveURL(origin + '/prijava');
  await expect(page.getByRole('heading', { name: 'Prijava u administraciju.' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Registracija|Registrirajte se|Nastavi kupnju/ }),
  ).toHaveCount(0);
  await page.route('**/auth/v1/token?*', (route) => {
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return route.fulfill({
      json: {
        access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: fixtureUser, role: 'authenticated', exp: expiry })}.test-signature`,
        refresh_token: 'fixture-refresh',
        expires_in: 3600,
        token_type: 'bearer',
        user: {
          id: fixtureUser,
          email: 'test@example.invalid',
          aud: 'authenticated',
          role: 'authenticated',
          app_metadata: {},
          user_metadata: {},
        },
      },
    });
  });
  await page.getByLabel('E-mail adresa', { exact: true }).fill('test@example.invalid');
  await page.getByLabel('Lozinka', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Prijavi se', exact: true }).click();
  await expect(page).toHaveURL(origin + '/admin/narudzbe');
  await expect(page.getByRole('heading', { name: 'Narudžbe', exact: true })).toBeVisible();
});
test('korisnik bez ovlasti ne vidi administraciju niti ulazi u petlju preusmjeravanja', async ({
  page,
}) => {
  await workspaceFixture(page);
  await adminHost(page);
  await page.goto(origin + '/admin');
  await expect(
    page.getByRole('heading', { name: 'Pristup administraciji nije dopušten' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Odjavi se i prijavi drugim računom' }),
  ).toBeVisible();
});
test('administrator na javnoj stranici koristi korisnički prostor bez tipki za promjenu', async ({
  page,
}) => {
  await workspaceFixture(page, { admin: true });
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Moj račun/ }).first()).toHaveAttribute(
    'href',
    '/app',
  );
  await page.goto('/app');
  await expect(page.getByRole('link', { name: 'Administracija', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Korisnički prikaz', exact: true })).toHaveCount(0);
});
