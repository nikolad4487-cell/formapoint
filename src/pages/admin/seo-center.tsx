import { parseReportCsv } from '../../lib/seo-report';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/use-auth';
import { useRows } from '../../hooks/use-data';
import { requireDb } from '../../lib/supabase';
import { PageHeader, LoadingSkeleton, ErrorState } from '../../components/common';
import { ConfirmationDialog } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { action } from '../workspace';
import { crawlerSources } from '../../../seo/center.mjs';
import { SITE_ORIGIN } from '../../../seo/pages.mjs';
type Row = Record<string, any>;
type Field = {
  key: string;
  label: string;
  type?: 'textarea' | 'checkbox' | 'url' | 'datetime-local' | 'json' | 'select';
  options?: string[];
  required?: boolean;
};
const modules: Record<string, { label: string; table: string; fields: Field[] }> = {
  pages: {
    label: 'Stranice i SEO',
    table: 'seo_pages',
    fields: [
      { key: 'path', label: 'Javna putanja (npr. /usluge)', required: true },
      { key: 'title', label: 'SEO naslov (prazno = automatski)' },
      { key: 'description', label: 'SEO opis (prazno = automatski)', type: 'textarea' },
      { key: 'indexable', label: 'Dopusti indeksiranje javne stranice', type: 'checkbox' },
      { key: 'canonical_path', label: 'Canonical putanja (prazno = vlastita adresa)' },
      { key: 'og_image_url', label: 'Slika za dijeljenje (HTTPS)', type: 'url' },
      {
        key: 'schema_enabled',
        label: 'Automatski strukturirani podaci iz vidljivog sadržaja',
        type: 'checkbox',
      },
      {
        key: 'faq_enabled',
        label: 'FAQ strukturirani podaci gdje su pitanja vidljiva',
        type: 'checkbox',
      },
    ],
  },
  blog: {
    label: 'Blog',
    table: 'seo_articles',
    fields: [
      { key: 'title', label: 'Naslov članka', required: true },
      { key: 'slug', label: 'Slug članka', required: true },
      { key: 'summary', label: 'Sažetak (20–500 znakova)', type: 'textarea', required: true },
      {
        key: 'body',
        label: 'Tekst članka (najmanje 100 znakova)',
        type: 'textarea',
        required: true,
      },
      { key: 'author_name', label: 'Stvarni autor', required: true },
      { key: 'cover_url', label: 'Naslovna slika (HTTPS)', type: 'url' },
      { key: 'cover_alt', label: 'Opis naslovne slike (ALT)' },
      { key: 'published', label: 'Objavi članak nakon uredničke provjere', type: 'checkbox' },
    ],
  },
  reviews: {
    label: 'Recenzije',
    table: 'seo_reviews',
    fields: [
      { key: 'display_name', label: 'Ime za javni prikaz', required: true },
      { key: 'body', label: 'Izvorni tekst recenzije', type: 'textarea', required: true },
      { key: 'source_url', label: 'Izvor recenzije (HTTPS)', type: 'url' },
      { key: 'consent', label: 'Imam dopuštenje za javnu objavu', type: 'checkbox' },
      { key: 'verified', label: 'Provjerio/la sam izvor i autentičnost', type: 'checkbox' },
      { key: 'published', label: 'Objavi recenziju', type: 'checkbox' },
    ],
  },
  redirects: {
    label: 'Preusmjeravanja',
    table: 'seo_redirects',
    fields: [
      { key: 'source_path', label: 'Stara javna putanja', required: true },
      { key: 'target_path', label: 'Nova javna putanja', required: true },
      { key: 'status', label: 'HTTP status', type: 'select', options: ['301', '308'] },
      { key: 'enabled', label: 'Aktivno preusmjeravanje', type: 'checkbox' },
    ],
  },
  integrations: {
    label: 'Integracije',
    table: 'seo_integrations',
    fields: [
      { key: 'google_verification', label: 'Google verifikacijski meta token (ne cijela oznaka)' },
      { key: 'bing_verification', label: 'Bing verifikacijski meta token (ne cijela oznaka)' },
      { key: 'ga_measurement_id', label: 'Google Analytics Measurement ID (G-...)' },
      {
        key: 'search_console_property',
        label: 'Search Console svojstvo (npr. sc-domain:formapoint.online)',
      },
      { key: 'bing_site_url', label: 'Bing adresa web-lokacije' },
    ],
  },
  geo: {
    label: 'GEO i konkurencija',
    table: 'seo_observations',
    fields: [
      {
        key: 'kind',
        label: 'Vrsta evidencije',
        type: 'select',
        options: ['geo_test', 'competitor', 'search_report', 'optimization'],
      },
      { key: 'title', label: 'Naziv zapisa', required: true },
      { key: 'engine', label: 'Platforma / konkurent' },
      { key: 'prompt', label: 'Točan upit korišten u testu', type: 'textarea' },
      { key: 'source_url', label: 'Dokaz / izvor (HTTPS)', type: 'url' },
      { key: 'observed_at', label: 'Datum opažanja', type: 'datetime-local' },
      { key: 'data', label: 'Stvarni podaci (JSON objekt)', type: 'json' },
      { key: 'notes', label: 'Odgovor, spominjanja i bilješke', type: 'textarea' },
    ],
  },
};
const labels: Record<string, string> = {
  geo_test: 'GEO test',
  competitor: 'Konkurent',
  search_report: 'Izvještaj pretraživanja',
  optimization: 'Rezultat optimizacije',
  queued: 'Pripremljeno',
  sent: 'Prihvaćeno',
  failed: 'Neuspjelo',
};
export function SeoCenter() {
  const [tab, setTab] = useState('overview'),
    [editing, setEditing] = useState<Row | null | undefined>(),
    [deleting, setDeleting] = useState<Row | null>(null),
    [busy, setBusy] = useState(false),
    [audit, setAudit] = useState<Row | null>(null),
    [urls, setUrls] = useState(SITE_ORIGIN + '/'),
    [reportEngine, setReportEngine] = useState('Google Search Console');
  const module = modules[tab],
    table =
      module?.table ||
      (tab === 'indexnow' ? 'seo_indexnow_jobs' : tab === 'history' ? 'audit_logs' : 'seo_pages');
  const q = useRows<Row>(table);
  const cache = useQueryClient(),
    { session } = useAuth();
  const missing = ['PGRST205', '42P01'].includes((q.error as { code?: string })?.code || '');
  async function request(body: Row) {
    const r = await fetch('/api/seo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + session?.access_token,
      },
      body: JSON.stringify(body),
    });
    let data;
    try {
      data = await r.json();
    } catch {
      throw new Error('SEO API još nije objavljen na Vercelu.');
    }
    if (!r.ok) throw new Error(data.error || data.message || 'Provjera nije uspjela.');
    return data;
  }
  const runAudit = () =>
    void action(async () => {
      setBusy(true);
      try {
        const result = await request({ action: 'audit' });
        setAudit(result);
        const { error } = await requireDb().from('seo_observations').insert({
          kind: 'optimization',
          title: 'Tehnička provjera generiranog HTML-a',
          engine: 'FormaPoint',
          data: result,
          notes: result.scope,
        });
        if (error)
          throw new Error(
            'Provjera je završena, ali povijest nije spremljena. Provjerite SEO nadogradnju.',
          );
        await cache.invalidateQueries({ queryKey: ['seo_observations'] });
      } finally {
        setBusy(false);
      }
    });
  return (
    <div className="seo-center">
      <PageHeader
        title="SEO & GEO centar"
        description="Javni sadržaj, tehnička provjera i evidencija stvarnih rezultata. Indeksiranje i AI preporuke nisu zajamčeni."
      />
      <nav className="seo-center-tabs" aria-label="Moduli SEO centra">
        {[
          ['overview', 'Pregled'],
          ...Object.entries(modules).map(([k, v]) => [k, v.label]),
          ['indexnow', 'Sitemap i IndexNow'],
          ['reports', 'Uvoz izvještaja'],
          ['history', 'Povijest'],
        ].map(([key, label]) => (
          <Button
            key={key}
            variant={tab === key ? 'default' : 'outline'}
            onClick={() => {
              setTab(key);
              setEditing(undefined);
            }}
          >
            {label}
          </Button>
        ))}
      </nav>
      {q.isPending ? (
        <LoadingSkeleton />
      ) : q.isError ? (
        missing ? (
          <section className="notice">
            <div>
              <h2>Potrebna je SQL nadogradnja 027</h2>
              <p>
                Novi SEO moduli još nisu aktivirani. Postojeće usluge, narudžbe i naplata
                nastavljaju raditi.
              </p>
              <a href="/migracije/202612010027_seo_center.sql" target="_blank" rel="noreferrer">
                Otvori SQL nadogradnju SEO centra
              </a>
            </div>
          </section>
        ) : (
          <ErrorState retry={() => void q.refetch()} />
        )
      ) : (
        <>
          {tab === 'overview' && (
            <section className="panel">
              <h2>Tehnička provjera generiranog HTML-a</h2>
              <p>
                Provjerava se javni sadržaj i aktualne cijene iz baze, H1, naslovi, opisi, canonical
                adrese i sitemap. Produkcijski DNS, WAF, indeksiranje i Core Web Vitals provjeravaju
                se zasebno.
              </p>
              <Button disabled={busy} onClick={runAudit}>
                Pokreni tehničku provjeru
              </Button>
              {audit && (
                <>
                  <p>{audit.scope}</p>
                  <p>
                    Provjereno stranica: {audit.pages.length}. Upozorenja: {audit.problems}.
                    Vrijeme: {audit.checked_at}
                  </p>
                  <div className="data-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Putanja</th>
                          <th>Canonical</th>
                          <th>Strukturirani podaci</th>
                          <th>Provjera</th>
                        </tr>
                      </thead>
                      <tbody>
                        {audit.pages.map((p: Row) => (
                          <tr key={p.path}>
                            <td>
                              {p.path}
                              <br />
                              {p.title}
                            </td>
                            <td>{p.canonical}</td>
                            <td>{p.schema.join(', ')}</td>
                            <td>{p.problems.join('; ') || 'Bez upozorenja'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {!!audit?.redirects?.length && (
                <>
                  <h3>Preusmjeravanja</h3>
                  <pre>{JSON.stringify(audit.redirects, null, 2)}</pre>
                </>
              )}
              {!!audit?.rules?.length && (
                <>
                  <h3>Neobjavljene putanje SEO pravila</h3>
                  <pre>{JSON.stringify(audit.rules, null, 2)}</pre>
                </>
              )}
              <h2>Dokumentacija robota</h2>
              <p>
                Pretraživački roboti razlikuju se od robota za treniranje. Provjera robots.txt ne
                potvrđuje pristup kroz WAF. Poveznice služe za provjeru aktualne dokumentacije.
              </p>
              <ul>
                {crawlerSources.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.name}
                    </a>{' '}
                    — {s.note}
                  </li>
                ))}
              </ul>
              <a
                href="https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fwww.formapoint.online"
                target="_blank"
                rel="noreferrer"
              >
                PageSpeed Insights — stvarni podaci ako su dostupni
              </a>
            </section>
          )}
          {module && (
            <section className="panel">
              <div className="actions">
                <h2>{module.label}</h2>
                <Button
                  onClick={() =>
                    setEditing(tab === 'integrations' ? q.data?.[0] || { id: true } : null)
                  }
                >
                  {tab === 'integrations' ? 'Uredi postavke' : 'Dodaj zapis'}
                </Button>
              </div>
              {tab === 'pages' && (
                <p>
                  Naslovi i opisi mogu nadjačati automatske vrijednosti. Noindex se primjenjuje samo
                  javnim stranicama; privatni dijelovi uvijek ostaju zaštićeni. Canonical treba
                  voditi na postojeću javnu stranicu. JSON-LD se izrađuje iz sadržaja; ovdje ga
                  možete isključiti, bez dodavanja izmišljenih tvrdnji.
                </p>
              )}
              {tab === 'blog' && (
                <p>
                  Koristite stvarnog autora i urednički provjeren sadržaj. Odvojite odlomke praznim
                  retkom; naslove pišite kao „## Naslov” i „### Podnaslov”. HTML se ne izvršava.
                  Cijene navodite poveznicom na aktualni cjenik.
                </p>
              )}
              {tab === 'reviews' && (
                <p>
                  Za objavu su obavezni provjera autentičnosti i dopuštenje korisnika. Nema
                  automatskih ocjena ili izmišljenih iskustava.
                </p>
              )}
              {tab === 'integrations' && (
                <>
                  <p>
                    Ovo su konfiguracijski podaci, a ne dokaz povezanog računa. Google Analytics
                    učitava se samo uz privolu i na javnim stranicama. API ključevi i OAuth tajne ne
                    upisuju se ovdje.
                  </p>
                  <p>
                    <a
                      href="https://search.google.com/search-console"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Google Search Console
                    </a>{' '}
                    ·{' '}
                    <a href="https://www.bing.com/webmasters/" target="_blank" rel="noreferrer">
                      Bing Webmaster Tools
                    </a>{' '}
                    ·{' '}
                    <a href="https://analytics.google.com/" target="_blank" rel="noreferrer">
                      Google Analytics
                    </a>
                  </p>
                  <p>
                    Potvrdite vlasništvo meta tokenom ili postojećom HTML/DNS potvrdom, prijavite
                    sitemap te uvozite stvarne CSV izvještaje u modulu „Uvoz izvještaja”. OAuth
                    automatizacija zahtijeva zasebnu autorizaciju i ovdje nije lažno označena kao
                    povezana.
                  </p>
                </>
              )}
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Zapis</th>
                      <th>Stanje / odredište</th>
                      <th>Akcije</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data?.map((row) => (
                      <tr key={String(row.id)}>
                        <td>
                          {row.title ||
                            row.path ||
                            row.source_path ||
                            row.display_name ||
                            'Postavke integracija'}
                          {row.kind && <p>{labels[row.kind]}</p>}
                        </td>
                        <td>
                          {row.canonical_path
                            ? SITE_ORIGIN + row.canonical_path
                            : row.target_path ||
                              (row.published !== undefined
                                ? row.published
                                  ? 'Objavljeno'
                                  : 'Nacrt'
                                : row.indexable === false
                                  ? 'Noindex'
                                  : row.path
                                    ? SITE_ORIGIN + row.path
                                    : 'Spremljena konfiguracija')}
                        </td>
                        <td>
                          <Button variant="outline" size="sm" onClick={() => setEditing(row)}>
                            Uredi
                          </Button>
                          {tab !== 'integrations' && (
                            <Button variant="ghost" size="sm" onClick={() => setDeleting(row)}>
                              Izbriši
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!q.data?.length && (
                <p>Još nema zapisa. Rezultati i sadržaj ne popunjavaju se izmišljenim podacima.</p>
              )}
            </section>
          )}
          {tab === 'indexnow' && (
            <section className="panel">
              <h2>Sitemap i obavijesti</h2>
              <p>
                <a href={SITE_ORIGIN + '/sitemap.xml'} target="_blank" rel="noreferrer">
                  Otvori aktualni sitemap
                </a>{' '}
                ·{' '}
                <a href={SITE_ORIGIN + '/robots.txt'} target="_blank" rel="noreferrer">
                  Otvori robots.txt
                </a>
              </p>
              <p>
                IndexNow ključ postavlja se kao INDEXNOW_KEY u Vercel Environment Variables (32 mala
                heksadecimalna znaka). Nakon Redeploya javno mora biti dostupna adresa /KLJUČ.txt.
                Ne šaljite privatne URL-ove. Obavijest se šalje tek pritiskom gumba; automatsko
                periodično slanje nije uključeno.
              </p>
              <label>
                Javne URL adrese (jedna po retku, do 100)
                <textarea value={urls} onChange={(e) => setUrls(e.target.value)} />
              </label>
              <Button
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    setBusy(true);
                    try {
                      await request({
                        action: 'indexnow',
                        urls: urls
                          .split(/\n/)
                          .map((x) => x.trim())
                          .filter(Boolean),
                      });
                    } finally {
                      setBusy(false);
                      await cache.invalidateQueries({ queryKey: ['seo_indexnow_jobs'] });
                    }
                  }, 'IndexNow je prihvatio obavijest; to nije potvrda indeksiranja.')
                }
              >
                Pošalji IndexNow obavijest
              </Button>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Vrijeme</th>
                      <th>Status</th>
                      <th>HTTP</th>
                      <th>Rezultat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.data?.map((j) => (
                      <tr key={j.id}>
                        <td>{j.created_at}</td>
                        <td>{labels[j.status]}</td>
                        <td>{j.response_code ?? '—'}</td>
                        <td>
                          {j.message}
                          <pre>{JSON.stringify(j.urls, null, 2)}</pre>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {tab === 'reports' && (
            <section className="panel">
              <h2>Uvezi stvarni izvještaj</h2>
              <p>
                Izvezite CSV iz Search Consolea, Binga ili Analyticsa. Podaci se spremaju kao
                privatna evidencija s izvorom i datumom. Uvoz ne daje pristup tim računima.
              </p>
              <label>
                Izvor izvještaja
                <select value={reportEngine} onChange={(e) => setReportEngine(e.target.value)}>
                  {[
                    'Google Search Console',
                    'Bing Webmaster Tools',
                    'Google Analytics',
                    'Drugi izvor',
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label>
                CSV izvještaj (do 900 kB)
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) =>
                    void action(async () => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const data = parseReportCsv(await file.text());
                      const { error } = await requireDb().from('seo_observations').insert({
                        kind: 'search_report',
                        title: file.name,
                        engine: reportEngine,
                        data,
                        notes:
                          'Ručni uvoz stvarnog CSV izvještaja; datum opažanja označava datum uvoza.',
                      });
                      if (error) throw error;
                      await cache.invalidateQueries({ queryKey: ['seo_observations'] });
                    }, 'Izvještaj je uvezen. Pregled je u modulu GEO i konkurencija.')
                  }
                />
              </label>
            </section>
          )}
          {tab === 'history' && (
            <section className="panel">
              <h2>Povijest promjena</h2>
              <p>
                Evidencija stvarnih promjena SEO modula. Rezultate optimizacije i izvještaje
                spremite u modul GEO i konkurencija.
              </p>
              {q.data
                ?.filter((r) => r.action?.startsWith('seo_'))
                .map((r) => (
                  <p key={r.id}>
                    {r.created_at} — {r.action} — {r.entity_id}
                  </p>
                ))}
            </section>
          )}
        </>
      )}
      <ConfirmationDialog
        open={editing !== undefined}
        onOpenChange={() => setEditing(undefined)}
        title={module?.label || 'SEO zapis'}
      >
        <form
          key={String(editing?.id || 'new') + tab}
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setBusy(true);
            try {
              const ok = await action(async () => {
                const values: Row = {};
                for (const field of module.fields) {
                  const value = String(form.get(field.key) || '');
                  values[field.key] =
                    field.type === 'checkbox'
                      ? form.get(field.key) === 'on'
                      : field.type === 'json'
                        ? JSON.parse(value || '{}')
                        : field.type === 'datetime-local'
                          ? new Date(value || Date.now()).toISOString()
                          : field.key === 'status'
                            ? Number(value)
                            : [
                                  'canonical_path',
                                  'og_image_url',
                                  'cover_url',
                                  'source_url',
                                ].includes(field.key)
                              ? value.trim() || null
                              : value.trim();
                }
                if (tab === 'pages' && values.canonical_path) {
                  const report = await request({ action: 'audit' });
                  if (!report.pages.some((page: Row) => page.path === values.canonical_path))
                    throw new Error(
                      'Canonical mora voditi na postojeću indeksabilnu javnu stranicu.',
                    );
                }
                const db = requireDb();
                const { error } = await (editing?.id
                  ? db.from(module.table).update(values).eq('id', editing.id)
                  : db
                      .from(module.table)
                      .insert(tab === 'integrations' ? { id: true, ...values } : values));
                if (error)
                  throw new Error(
                    'Spremanje nije uspjelo. Provjerite obavezna polja, duljinu teksta, dopuštenja za objavu i ispravnost putanja.',
                  );
                await cache.invalidateQueries();
              });
              if (ok) setEditing(undefined);
            } finally {
              setBusy(false);
            }
          }}
        >
          {module?.fields.map((field) => (
            <label key={field.key}>
              {field.label}
              {field.type === 'checkbox' ? (
                <input
                  name={field.key}
                  type="checkbox"
                  defaultChecked={
                    editing?.[field.key] ??
                    ['indexable', 'schema_enabled', 'faq_enabled', 'enabled'].includes(field.key)
                  }
                />
              ) : field.type === 'select' ? (
                <select
                  name={field.key}
                  defaultValue={String(editing?.[field.key] ?? field.options?.[0])}
                >
                  {field.options?.map((option) => (
                    <option key={option} value={option}>
                      {labels[option] || option}
                    </option>
                  ))}
                </select>
              ) : ['textarea', 'json'].includes(field.type || '') ? (
                <textarea
                  name={field.key}
                  required={field.required}
                  className={field.type === 'json' ? 'seo-json' : ''}
                  defaultValue={
                    field.type === 'json'
                      ? JSON.stringify(editing?.[field.key] || {}, null, 2)
                      : editing?.[field.key] || ''
                  }
                />
              ) : (
                <input
                  name={field.key}
                  required={field.required}
                  type={field.type || 'text'}
                  defaultValue={
                    field.type === 'datetime-local'
                      ? new Date(
                          new Date(editing?.[field.key] || Date.now()).getTime() -
                            new Date().getTimezoneOffset() * 60000,
                        )
                          .toISOString()
                          .slice(0, 16)
                      : editing?.[field.key] || ''
                  }
                />
              )}
            </label>
          ))}
          <Button disabled={busy}>Spremi zapis</Button>
        </form>
      </ConfirmationDialog>
      <ConfirmationDialog
        open={!!deleting}
        onOpenChange={() => setDeleting(null)}
        title="Izbrisati SEO zapis?"
      >
        <p>
          Brisanje uklanja ovaj zapis. Ne briše uslugu ili narudžbu. Brisanje SEO pravila vraća
          automatske vrijednosti.
        </p>
        <Button
          variant="destructive"
          onClick={() =>
            void action(async () => {
              const { error } = await requireDb()
                .from(module.table)
                .delete()
                .eq('id', deleting!.id);
              if (error) throw error;
              setDeleting(null);
              await cache.invalidateQueries();
            })
          }
        >
          Izbriši zapis
        </Button>
      </ConfirmationDialog>
    </div>
  );
}
