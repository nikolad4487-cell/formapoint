import { writeFile } from 'node:fs/promises';
const origin =
  process.argv.find((v) => v.startsWith('--origin='))?.slice(9) || 'https://www.formapoint.online';
const parsed = new URL(origin);
if (
  parsed.protocol !== 'https:' ||
  !['formapoint.online', 'www.formapoint.online'].includes(parsed.hostname)
)
  throw new Error('Dopuštena je samo produkcijska FormaPoint domena.');
const results = [];
async function read(path, ua) {
  try {
    const r = await fetch(origin + path, {
        headers: ua ? { 'User-Agent': ua } : {},
        signal: AbortSignal.timeout(20000),
        redirect: 'manual',
      }),
      body = await r.text();
    return { status: r.status, headers: r.headers, body };
  } catch (e) {
    return { status: null, headers: new Headers(), body: '', error: e.message };
  }
}
for (const ua of ['Googlebot', 'bingbot', 'OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot']) {
  const r = await read('/', ua);
  results.push({
    kind: 'crawler_http',
    user_agent: ua,
    status: r.status,
    error: r.error || null,
    note: 'User-Agent provjera ne potvrđuje pristup s autentičnih IP adresa robota.',
  });
}
const map = await read('/sitemap.xml');
results.push({
  kind: 'sitemap',
  status: map.status,
  valid: map.status === 200 && map.body.includes('<urlset'),
  error: map.error || null,
});
const robots = await read('/robots.txt');
results.push({
  kind: 'robots',
  status: robots.status,
  body: robots.body,
  error: robots.error || null,
});
const paths = [...map.body.matchAll(/<loc>(.*?)<\/loc>/g)]
  .map((m) => {
    try {
      const u = new URL(m[1].replace(/&amp;/g, '&'));
      return u.origin === origin ? u.pathname : null;
    } catch {
      return null;
    }
  })
  .filter(Boolean)
  .slice(0, 200);
for (const path of paths) {
  const r = await read(path);
  const schema = [];
  for (const m of r.body.matchAll(
    /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g,
  )) {
    try {
      schema.push(JSON.parse(m[1]));
    } catch {
      schema.push({ error: 'Invalid JSON-LD' });
    }
  }
  results.push({
    kind: 'page',
    path,
    status: r.status,
    title: r.body.match(/<title>(.*?)<\/title>/s)?.[1] || null,
    h1_count: (r.body.match(/<h1(?:\s|>)/g) || []).length,
    canonical: r.body.match(/rel="canonical"[^>]+href="([^"]+)"/)?.[1] || null,
    has_source_text:
      r.body
        .replace(/<script[\s\S]*?<\/script>/g, '')
        .replace(/<[^>]*>/g, '')
        .trim().length > 100,
    schema,
    error: r.error || null,
  });
}
const missing = await read('/nepostojeca-seo-provjera-404');
results.push({ kind: 'missing_page', status: missing.status, expected: 404 });
const report = {
  checked_at: new Date().toISOString(),
  origin,
  limitations:
    'Ne potvrđuje indeksiranje, IP pristup autentičnih robota, CrUX niti AI spominjanja.',
  results,
};
const target = 'artifacts/seo-production-audit.json';
await import('node:fs/promises').then((fs) => fs.mkdir('artifacts', { recursive: true }));
await writeFile(target, JSON.stringify(report, null, 2));
console.log(`Izvještaj spremljen: ${target}. Provjereno javnih stranica: ${paths.length}.`);
if (results.some((r) => r.error) || map.status !== 200) {
  console.error('Provjera nije potpuna: mrežna pogreška ili nedostupan sitemap.');
  process.exitCode = 1;
}
