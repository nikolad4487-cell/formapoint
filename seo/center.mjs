import { faqs, servicePreparation } from './content.mjs';
// Shared by source HTML, React and the administrator's diagnostics.
export const emptySeo = () => ({
  pages: [],
  articles: [],
  reviews: [],
  redirects: [],
  integrations: {},
});
export const html = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function articleBody(text) {
  // Deliberately small, safe text format. Raw HTML, scripts and arbitrary embeds are never executed.
  return String(text || '')
    .split(/\n\s*\n/)
    .map((block) => {
      const heading = block.match(/^(#{2,3})\s+([^\n]+)$/);
      if (heading) return `<h${heading[1].length}>${html(heading[2])}</h${heading[1].length}>`;
      if (block.split('\n').every((line) => /^[-*]\s+/.test(line)))
        return `<ul>${block
          .split('\n')
          .map((line) => `<li>${html(line.slice(2))}</li>`)
          .join('')}</ul>`;
      return `<p>${html(block).replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}
export function publicArticles(seo = {}) {
  return (seo.articles || []).filter(
    (a) =>
      a.published !== false && a.published_at && new Date(a.published_at).getTime() <= Date.now(),
  );
}
export function extendedPage(path, seo = {}) {
  const articles = publicArticles(seo);
  if (path === '/blog')
    return {
      heading: 'Savjeti i vodiči',
      title: 'Savjeti za dokumente, prezentacije i administraciju | FormaPoint',
      description:
        'Stručni članci i praktični vodiči FormaPointa za dokumente, prezentacije i organizaciju digitalnih zadataka.',
      indexable: articles.length > 0,
      schema: [],
      body: articles.length
        ? articles
            .map(
              (a) =>
                `<article><h2><a href="/blog/${html(a.slug)}">${html(a.title)}</a></h2><p>${html(a.summary)}</p></article>`,
            )
            .join('')
        : '<p>Članci će biti dostupni nakon uredničke provjere i objave.</p>',
    };
  if (path === '/recenzije') {
    const reviews = (seo.reviews || []).filter(
      (r) => r.published !== false && r.consent !== false && r.verified !== false,
    );
    return {
      heading: 'Iskustva korisnika',
      title: 'Iskustva korisnika i recenzije | FormaPoint',
      description:
        'Objavljena iskustva korisnika FormaPointa, uz provjeru izvora i dopuštenje za objavu.',
      indexable: reviews.length > 0,
      schema: [],
      body: reviews.length
        ? reviews
            .map(
              (r) =>
                `<figure class="panel"><blockquote>${html(r.body)}</blockquote><figcaption>${html(r.display_name)}${/^https:\/\//.test(r.source_url || '') ? ` · <a href="${html(r.source_url)}" rel="noopener noreferrer">Izvor recenzije</a>` : ''}</figcaption></figure>`,
            )
            .join('')
        : '<p>Trenutačno nema recenzija odobrenih za javnu objavu. Ovdje će se prikazivati samo provjerena iskustva uz dopuštenje korisnika.</p>',
    };
  }
  const a = articles.find((a) => path === `/blog/${a.slug}`);
  if (!a) return null;
  const image =
    /^https:\/\//.test(a.cover_url || '') && a.cover_alt
      ? `<img class="seo-cover" src="${html(a.cover_url)}" alt="${html(a.cover_alt)}" width="1200" height="630" decoding="async" fetchpriority="high">`
      : '';
  return {
    heading: a.title,
    title: `${a.title} | FormaPoint`,
    description: a.summary,
    ogImage: image ? a.cover_url : undefined,
    indexable: true,
    body: `<article>${image}<p>${html(a.summary)}</p><p>Autor: ${html(a.author_name)} · Objavljeno: <time datetime="${html(a.published_at)}">${html(new Date(a.published_at).toLocaleDateString('hr-HR', { timeZone: 'Europe/Zagreb' }))}</time></p>${articleBody(a.body)}<p><a href="/usluge">Pregledaj aktualne usluge</a> · <a href="/cjenik">Aktualni cjenik</a> · <a href="/kontakt">Pošalji upit</a></p></article>`,
    schema: [
      {
        '@type': 'BlogPosting',
        '@id': `https://www.formapoint.online${path}#article`,
        url: `https://www.formapoint.online${path}`,
        mainEntityOfPage: { '@id': `https://www.formapoint.online${path}#webpage` },
        headline: a.title,
        description: a.summary,
        inLanguage: 'hr-HR',
        datePublished: a.published_at,
        dateModified: a.updated_at || a.published_at,
        author: {
          '@type': a.author_name === 'FormaPoint' ? 'Organization' : 'Person',
          name: a.author_name,
        },
        publisher: { '@id': 'https://www.formapoint.online/#organization' },
        ...(image ? { image: a.cover_url } : {}),
      },
    ],
  };
}
export function servicePurpose(s) {
  const text = `${s.name} ${s.category}`.toLocaleLowerCase('hr');
  if (text.includes('prezentacij'))
    return 'Za jasno predstavljanje teme publici. Prije narudžbe navedite namjenu, publiku i postojeće materijale; opseg se potvrđuje prema odabranoj usluzi.';
  if (text.includes('životopis'))
    return 'Za predstavljanje iskustva, obrazovanja i vještina pri prijavi za posao. Kupac dostavlja točne osobne podatke i sadržaj koji želi uključiti.';
  if (text.includes('pošt'))
    return 'Za organizaciju poslovne e-pošte i dogovorene komunikacijske zadatke. Obujam, potrebne ovlasti i raspored određuju se prema odabranom paketu.';
  if (text.includes('administracij'))
    return 'Za dogovorene administrativne zadatke na daljinu. Sadržaj paketa, raspored i ovlasti potvrđuju se prije početka suradnje.';
  return 'Za pripremu i uređivanje dokumenta prema dostavljenim materijalima i uputama. Za akademske radove dogovorite dopuštenu tehničku podršku, oblikovanje i uređivanje.';
}
export const crawlerSources = [
  {
    name: 'Googlebot / Google-Extended',
    url: 'https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers',
    note: 'Googlebot služi pretraživanju; Google-Extended je zasebna kontrola za određene generativne namjene, ne uključivanje u Google Search.',
  },
  {
    name: 'Google AI značajke',
    url: 'https://developers.google.com/search/docs/appearance/ai-features',
    note: 'Nema posebnog AI schema standarda ili jamstva prikaza; vrijede osnovni uvjeti indeksiranja i kvalitete.',
  },
  {
    name: 'Bingbot',
    url: 'https://www.bing.com/webmasters/help/which-crawlers-does-bing-use-8c184ec0',
    note: 'Pretraživački robot za Bing.',
  },
  {
    name: 'OAI-SearchBot / GPTBot',
    url: 'https://platform.openai.com/docs/bots',
    note: 'OAI-SearchBot je namijenjen pretraživanju; GPTBot je zaseban robot za razvoj modela. ChatGPT-User obavlja posjete na zahtjev korisnika.',
  },
  {
    name: 'PerplexityBot / Perplexity-User',
    url: 'https://docs.perplexity.ai/guides/bots',
    note: 'Razlikovati pretraživačko indeksiranje od posjeta koje pokreće korisnik.',
  },
  {
    name: 'Claude-SearchBot / ClaudeBot',
    url: 'https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler',
    note: 'Claude-SearchBot služi pretraživanju; ClaudeBot je zasebna kontrola prikupljanja za razvoj modela; Claude-User služi korisničkim zahtjevima.',
  },
  {
    name: 'IndexNow',
    url: 'https://www.indexnow.org/documentation',
    note: 'Obavijest o promjeni nije potvrda indeksiranja.',
  },
];
export function serviceFaqs(service) {
  const euros = (value) =>
    new Intl.NumberFormat('hr-HR', { style: 'currency', currency: 'EUR' }).format(value / 100);
  const packages = (service.packages || []).filter((p) => p.active !== false && !p.archived);
  const price = service.packages_enabled
    ? packages.length
      ? packages.map((p) => `${p.name}: ${euros(p.price_cents)}`).join('; ')
      : 'Paketi trenutačno nisu dostupni.'
    : Number.isInteger(service.price_cents)
      ? `Osnovna cijena usluge iznosi ${euros(service.price_cents)}.`
      : 'Cijena se dogovara individualnom ponudom.';
  return [
    [
      `Koliko košta usluga „${service.name}”?`,
      `${price} Konačni iznos, mogući popust i trošak obrade odabranog načina plaćanja prikazuju se u košarici prije potvrde.`,
    ],
    [
      `Koji je rok za uslugu „${service.name}”?`,
      service.delivery_days
        ? `Uz uslugu je naveden okvirni rok od ${service.delivery_days} radnih dana. Željeni rok i konačni opseg potvrđuju se prije početka rada.`
        : 'Rok se dogovara prema opsegu zadatka prije početka rada.',
    ],
    [`Što trebam poslati za uslugu „${service.name}”?`, servicePreparation(service).join(' ')],
    ...faqs,
  ];
}
