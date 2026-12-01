import savedConfig from '../src/config/supabase.public.json' with { type: 'json' };
import { publicConfig, loadPublicSnapshot } from '../seo/load-public.mjs';
import { cleanPath, isPrivatePath, SITE_ORIGIN } from '../seo/pages.mjs';
import { auditSnapshot } from '../seo/audit.mjs';
export function createSeoHandler({ environment = process.env, fetcher = fetch } = {}) {
  return async (req, res) => {
    const respond = (status, data) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex,nofollow');
      res.end(JSON.stringify(data));
    };
    if (req.method !== 'POST') return respond(405, { error: 'Metoda nije dopuštena.' });
    try {
      const config = publicConfig(environment, savedConfig),
        authorization = req.headers.authorization;
      if (!authorization?.startsWith('Bearer '))
        return respond(401, { error: 'Prijava je potrebna.' });
      const headers = {
        apikey: config.key,
        Authorization: authorization,
        'Content-Type': 'application/json',
      };
      const backend = async (path, { method = 'GET', body } = {}) => {
        const r = await fetcher(config.url + path, {
          method,
          headers,
          signal: AbortSignal.timeout(10000),
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const data = r.status === 204 ? null : await r.json();
        if (!r.ok) throw new Error('BackendUnavailable');
        return data;
      };
      const user = await backend('/auth/v1/user');
      if (!user?.id) return respond(401, { error: 'Sesija nije važeća.' });
      const roles = await backend(
        '/rest/v1/user_roles?select=role&user_id=eq.' + encodeURIComponent(user.id),
      );
      if (!roles.some((r) => r.role === 'ADMIN'))
        return respond(403, { error: 'Potrebne su administratorske ovlasti.' });
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (body?.action === 'audit')
        return respond(200, auditSnapshot(await loadPublicSnapshot(config, fetcher)));
      if (body?.action !== 'indexnow') return respond(400, { error: 'Nepoznata radnja.' });
      const key = environment.INDEXNOW_KEY;
      if (!key || !/^[a-f0-9]{32}$/.test(key))
        return respond(409, {
          error: 'IndexNow ključ nije postavljen u Vercelu. Pogledajte upute u SEO centru.',
        });
      if (!Array.isArray(body.urls) || body.urls.length < 1 || body.urls.length > 100)
        return respond(400, { error: 'Pošaljite od 1 do 100 javnih URL adresa.' });
      const urls = [
        ...new Set(
          body.urls.map((value) => {
            const u = new URL(value);
            const path = cleanPath(u.pathname);
            if (
              u.origin !== SITE_ORIGIN ||
              !path ||
              isPrivatePath(path) ||
              u.search ||
              u.hash ||
              u.username ||
              u.password ||
              /^\/migracije(?:\/|$)/.test(decodeURIComponent(path))
            )
              throw new Error('InvalidUrl');
            return SITE_ORIGIN + path;
          }),
        ),
      ];
      // Reserve a real attempt before sending. Count recent attempts to limit accidental abuse.
      const recent = await backend(
        '/rest/v1/seo_indexnow_jobs?select=id&created_at=gte.' +
          encodeURIComponent(new Date(Date.now() - 60000).toISOString()) +
          '&limit=5',
      );
      if (recent.length >= 5)
        return respond(429, { error: 'Previše slanja. Pričekajte jednu minutu.' });
      const created = await fetcher(config.url + '/rest/v1/seo_indexnow_jobs', {
        method: 'POST',
        headers: { ...headers, Prefer: 'return=representation' },
        body: JSON.stringify({
          urls,
          status: 'queued',
          message: 'Pokušaj slanja započet; rezultat još nije potvrđen.',
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!created.ok) throw new Error('JobUnavailable');
      const [job] = await created.json();
      let code = null,
        status = 'failed',
        message = 'Slanje nije potvrđeno. Provjerite status prije ponavljanja.';
      try {
        const r = await fetcher('https://api.indexnow.org/indexnow', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: 'www.formapoint.online',
            key,
            keyLocation: SITE_ORIGIN + '/' + key + '.txt',
            urlList: urls,
          }),
          signal: AbortSignal.timeout(15000),
        });
        code = r.status;
        status = [200, 202].includes(code) ? 'sent' : 'failed';
        message =
          status === 'sent'
            ? 'Obavijest je prihvaćena; indeksiranje nije zajamčeno.'
            : 'IndexNow nije prihvatio obavijest. Provjerite HTTP status i dostupnost datoteke ključa.';
      } catch {
        /* The persisted attempt remains visible with an honest failure state. */
      }
      await backend('/rest/v1/seo_indexnow_jobs?id=eq.' + encodeURIComponent(job.id), {
        method: 'PATCH',
        body: { status, response_code: code, message },
      });
      return respond(status === 'sent' ? 200 : 502, { status, response_code: code, message });
    } catch {
      return respond(400, {
        error:
          'Provjera ili slanje nije uspjelo. Provjerite podatke, ovlasti i dostupnost servisa.',
      });
    }
  };
}
export default createSeoHandler();
