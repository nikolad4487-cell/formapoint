import { makePage, sitemap, SITE_ORIGIN, servicePath } from './pages.mjs';
import { publicArticles } from './center.mjs';
export function auditSnapshot(snapshot) {
  const xml = sitemap(snapshot),
    paths = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].slice(SITE_ORIGIN.length));
  const pages = paths.map((path) => {
    const p = makePage(path, snapshot),
      problems = [];
    if (p.status !== 200) problems.push('HTTP status nije 200');
    if ((p.body.match(/<h1(?:\s|>)/g) || []).length !== 1)
      problems.push('Potreban je točno jedan H1');
    if (!p.title || p.title.length > 200) problems.push('Provjerite naslov');
    if (!p.description || p.description.length > 500) problems.push('Provjerite opis');
    if (p.canonical !== SITE_ORIGIN + path)
      problems.push('Canonical se razlikuje od sitemap adrese');
    if (p.body.replace(/<[^>]*>/g, '').trim().length < 80) problems.push('Vrlo malo javnog teksta');
    return {
      path,
      title: p.title,
      description: p.description,
      canonical: p.canonical,
      indexable: p.indexable,
      schema: p.schema.map((s) => s['@type']),
      problems,
    };
  });
  const titles = new Map();
  for (const p of pages) {
    if (titles.has(p.title)) {
      p.problems.push('Ponovljen SEO naslov');
      pages.find((x) => x.path === titles.get(p.title))?.problems.push('Ponovljen SEO naslov');
    } else titles.set(p.title, p.path);
  }
  const redirects = (snapshot.seo?.redirects || []).map((r) => {
    const problems = [];
    let target = r.target_path;
    const seen = new Set([r.source_path]);
    for (let i = 0; i < 20; i++) {
      if (seen.has(target)) {
        problems.push('Petlja preusmjeravanja');
        break;
      }
      seen.add(target);
      const page = makePage(target, snapshot);
      if (!page.redirect) {
        if (page.status !== 200) problems.push('Odredište nije dostupna javna stranica');
        break;
      }
      target = page.redirect;
      if (i === 19) problems.push('Predug lanac preusmjeravanja');
    }
    return { ...r, final_target: target, problems };
  });
  const rules = (snapshot.seo?.pages || [])
    .filter((rule) => makePage(rule.path, snapshot).status === 404)
    .map((rule) => ({
      path: rule.path,
      problem: 'SEO pravilo ne stvara stranicu; ova putanja nije objavljena.',
    }));
  return {
    redirects,
    rules,
    scope:
      'Generirani javni HTML iz aktualnih javnih podataka; ne potvrđuje produkcijski DNS, WAF ni indeksiranje.',
    checked_at: new Date().toISOString(),
    pages,
    services: (snapshot.services || []).map((s) => ({ name: s.name, path: servicePath(s) })),
    articles: publicArticles(snapshot.seo).length,
    problems:
      pages.reduce((n, p) => n + p.problems.length, 0) +
      redirects.reduce((n, r) => n + r.problems.length, 0) +
      rules.length,
  };
}
