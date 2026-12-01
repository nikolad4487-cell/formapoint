import test from 'node:test';
import assert from 'node:assert/strict';
import { makePage, sitemap, renderHtml, SITE_ORIGIN } from '../../seo/pages.mjs';
import { articleBody } from '../../seo/center.mjs';
import { auditSnapshot } from '../../seo/audit.mjs';
import { fixture, template } from './fixture.mjs';
function snapshot() {
  return {
    ...fixture(),
    seo: {
      pages: [],
      redirects: [],
      reviews: [],
      integrations: {},
      articles: [
        {
          slug: 'vodic',
          title: 'Vodič kroz pripremu dokumenta',
          summary: 'Praktičan sažetak uputa za pripremu stvarnog dokumenta.',
          body: '## Priprema\n\nTekst izvornog članka.\n\n### Provjera\n\n- Jedna uputa\n- Druga uputa',
          author_name: 'FormaPoint',
          published_at: '2026-01-01T10:00:00Z',
          updated_at: '2026-01-02T10:00:00Z',
        },
      ],
    },
  };
}
test('article source HTML has visible body, dates and matching Article schema', () => {
  const s = snapshot(),
    p = makePage('/blog/vodic', s),
    markup = renderHtml(template, p, s);
  assert.equal(p.status, 200);
  assert.match(markup, /Tekst izvornog članka/);
  assert.match(markup, /<h2>Priprema/);
  assert.equal((p.body.match(/<h1>/g) || []).length, 1);
  const a = p.schema.find((s) => s['@type'] === 'BlogPosting');
  assert.equal(a.author['@type'], 'Organization');
  assert.equal(a.author.name, 'FormaPoint');
  assert.equal(a.dateModified, s.seo.articles[0].updated_at);
  assert.match(sitemap(s), /blog\/vodic/);
  assert.match(sitemap(s), /<lastmod>2026-01-02/);
});
test('metadata overrides, noindex and canonical rules are reflected in HTML and sitemap', () => {
  const s = snapshot();
  s.seo.pages = [
    {
      path: '/usluge',
      title: 'Posebni naslov usluga',
      description: 'Stvarni opis.',
      indexable: false,
    },
  ];
  const p = makePage('/usluge', s);
  assert.equal(p.title, 'Posebni naslov usluga');
  assert.equal(p.indexable, false);
  assert.doesNotMatch(sitemap(s), /<loc>https:\/\/www.formapoint.online\/usluge<\/loc>/);
  s.seo.pages = [{ path: '/usluge', canonical_path: '/cjenik', schema_enabled: false }];
  assert.equal(makePage('/usluge', s).canonical, SITE_ORIGIN + '/cjenik');
  assert.deepEqual(makePage('/usluge', s).schema, []);
  s.seo.pages[0].canonical_path = '/missing';
  assert.equal(makePage('/usluge', s).canonical, SITE_ORIGIN + '/usluge');
});
test('redirects return real 301 and leave the sitemap', () => {
  const s = snapshot();
  s.seo.redirects = [{ source_path: '/usluge', target_path: '/cjenik', status: 301 }];
  const p = makePage('/usluge', s);
  assert.equal(p.status, 301);
  assert.equal(p.redirect, '/cjenik');
  assert.doesNotMatch(sitemap(s), /<loc>https:\/\/www.formapoint.online\/usluge<\/loc>/);
});
test('empty reviews are honest and noindex; only actual approved data is rendered', () => {
  const s = snapshot();
  assert.equal(makePage('/recenzije', s).indexable, false);
  s.seo.reviews = [{ display_name: 'Korisnik', body: 'Izvorni odobreni opis iskustva.' }];
  const p = makePage('/recenzije', s);
  assert.equal(p.indexable, true);
  assert.match(p.body, /Izvorni odobreni/);
  assert.doesNotMatch(JSON.stringify(p.schema), /AggregateRating|ratingValue/);
});
test('editorial markup cannot execute scripts or inject headings through raw HTML', () => {
  const markup = articleBody(
    '<img src=x onerror=alert(1)>\n\n## <script>alert(1)</script>\n\n[javascript](javascript:alert(1))',
  );
  assert.doesNotMatch(markup, /<script|<img|href="javascript/);
  assert.match(markup, /&lt;img/);
});
test('private URLs remain absent, source diagnostics report actual generated pages', () => {
  const s = snapshot();
  for (const path of ['/admin', '/app/narudzbe', '/%61pp/narudzbe', '/prijava'])
    assert.equal(makePage(path, s).indexable, false);
  const audit = auditSnapshot(s);
  assert.ok(audit.pages.length > 0);
  assert.ok(audit.pages.every((p) => !p.path.startsWith('/app')));
  assert.match(audit.scope, /ne potvrđuje/);
});
test('service pages contain actual prices, purpose, related services and ordering links', () => {
  const s = snapshot(),
    p = makePage('/prezentacije/izrada', s);
  assert.match(p.body, /Namjena usluge/);
  assert.match(p.body, /Postupak naručivanja/);
  assert.match(p.body, /Povezane usluge/);
  assert.match(p.body, /20,00/);
  assert.match(p.body, /Naruči ovu uslugu/);
});

test('service FAQ answers use actual service prices and the visible schema matches', () => {
  const s = snapshot(),
    p = makePage('/prezentacije/izrada', s),
    faq = p.schema.find((s) => s['@type'] === 'FAQPage');
  assert.ok(faq);
  assert.match(faq.mainEntity[0].acceptedAnswer.text, /20,00/);
  assert.match(p.body, /Koliko košta usluga/);
  s.services.find((s) => s.slug === 'izrada').price_cents = 2345;
  const changed = makePage('/prezentacije/izrada', s);
  assert.match(
    changed.schema.find((s) => s['@type'] === 'FAQPage').mainEntity[0].acceptedAnswer.text,
    /23,45/,
  );
});

test('canonical CMS paths stay identical when the client has only the public path projection', () => {
  const s = snapshot();
  s.pages = [];
  s.seo.public_paths = ['/p/podaci-pruzatelja'];
  s.seo.pages = [{ path: '/usluge', canonical_path: '/p/podaci-pruzatelja' }];
  assert.equal(makePage('/usluge', s).canonical, SITE_ORIGIN + '/p/podaci-pruzatelja');
});
