import { test, expect } from '@playwright/test';
import { workspaceFixture } from '../fixtures/workspace';
const seo = {
  pages: [],
  redirects: [],
  reviews: [],
  integrations: {},
  articles: [
    {
      slug: 'vodic',
      title: 'Vodič za pripremu dokumenta',
      summary: 'Praktičan vodič kroz materijale i upute za naručivanje.',
      body: '## Priprema\n\nPripremite dokument i stvarne upute za dogovor o oblikovanju.',
      author_name: 'FormaPoint',
      published_at: '2026-01-01T10:00:00Z',
      updated_at: '2026-01-02T10:00:00Z',
    },
  ],
};
test('SEO centar sprema pravila i prikazuje stvarnu provjeru', async ({ page }) => {
  await workspaceFixture(page, { admin: true });
  let rows: any[] = [];
  let saved: any;
  await page.route('**/rest/v1/seo_pages**', (r) => {
    if (r.request().method() === 'POST') {
      saved = r.request().postDataJSON();
      rows = [{ id: 'seo-rule', ...saved }];
      return r.fulfill({ json: null });
    }
    return r.fulfill({ json: rows });
  });
  await page.route('**/api/seo', (r) =>
    r.fulfill({
      json: {
        scope: 'Generirani javni HTML',
        checked_at: '2026-12-01',
        pages: [
          {
            path: '/usluge',
            title: 'Usluge',
            canonical: 'https://www.formapoint.online/usluge',
            schema: ['WebPage'],
            problems: [],
          },
        ],
        problems: 0,
      },
    }),
  );
  await page.goto('/admin/seo');
  await expect(page.getByRole('heading', { name: 'SEO & GEO centar' })).toBeVisible();
  await page.getByRole('button', { name: 'Pokreni tehničku provjeru' }).click();
  await expect(page.getByText('Bez upozorenja', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Stranice i SEO', exact: true }).click();
  await page.getByRole('button', { name: 'Dodaj zapis' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Javna putanja (npr. /usluge)', { exact: true }).fill('/usluge');
  await d.getByLabel('SEO naslov (prazno = automatski)', { exact: true }).fill('Usluge po mjeri');
  await d.getByLabel('Dopusti indeksiranje javne stranice', { exact: true }).uncheck();
  await d.getByRole('button', { name: 'Spremi zapis' }).click();
  await expect(d).toHaveCount(0);
  expect(saved.indexable).toBe(false);
  await expect(page.getByRole('cell', { name: 'Noindex', exact: true })).toBeVisible();
});
test('javni blog prikazuje isti članak i strukturirane podatke, bez izmišljenih recenzija', async ({
  page,
}) => {
  await workspaceFixture(page, { signedIn: false });
  await page.route('**/rest/v1/rpc/seo_public_data', (r) => r.fulfill({ json: seo }));
  await page.goto('/blog/vodic');
  await expect(
    page.getByRole('heading', { name: seo.articles[0].title, exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Pripremite dokument i stvarne upute za dogovor o oblikovanju.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect.poll(() => page.locator('#fp-jsonld').textContent()).toContain('BlogPosting');
  await page.goto('/recenzije');
  await expect(page.getByText(/Trenutačno nema recenzija odobrenih/)).toBeVisible();
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex,nofollow');
});
test('Analytics se ne učitava bez privole i ne prati privatne stranice', async ({ page }) => {
  await workspaceFixture(page);
  await page.route('**/rest/v1/rpc/seo_public_data', (r) =>
    r.fulfill({ json: { ...seo, integrations: { ga_measurement_id: 'G-TEST123' } } }),
  );
  let loads = 0;
  await page.route('**/www.googletagmanager.com/**', (r) => {
    loads++;
    return r.fulfill({ body: '', contentType: 'text/javascript' });
  });
  await page.goto('/blog');
  await expect(page.getByRole('region', { name: 'Privola za analitiku' })).toBeVisible();
  expect(loads).toBe(0);
  await page.getByRole('button', { name: 'Odbij analitiku', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Privola za analitiku' })).toHaveCount(0);
  expect(loads).toBe(0);
  await page.getByRole('button', { name: 'Postavke analitike', exact: true }).click();
  await page.getByRole('button', { name: 'Prihvati analitiku', exact: true }).click();
  await expect.poll(() => loads).toBe(1);
  await page.goto('/app');
  await expect(page.locator('#fp-ga-script')).toHaveCount(0);
  expect(loads).toBe(1);
});
test('nedostajuća nadogradnja SEO centra ne prikazuje izmišljene rezultate', async ({ page }) => {
  await workspaceFixture(page, { admin: true });
  await page.route('**/rest/v1/seo_pages**', (r) =>
    r.fulfill({ status: 404, json: { code: 'PGRST205', message: 'Missing' } }),
  );
  await page.goto('/admin/seo');
  await expect(
    page.getByRole('heading', { name: 'Potrebna je SQL nadogradnja 027' }),
  ).toBeVisible();
});
