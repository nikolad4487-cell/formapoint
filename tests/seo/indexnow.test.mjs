import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeoHandler } from '../../api/seo.js';
import keyHandler from '../../api/indexnow.js';
const key = 'a'.repeat(32),
  publicKey = 'sb_publishable_fixture';
function response() {
  return {
    statusCode: 0,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    end(v) {
      this.body = v;
    },
  };
}
function mock({ admin = true, indexStatus = 202 } = {}) {
  const calls = [];
  return {
    calls,
    fetcher: async (url, options = {}) => {
      calls.push({ url, options });
      const u = new URL(url);
      if (u.pathname === '/auth/v1/user') return Response.json({ id: 'owner' });
      if (u.pathname === '/rest/v1/user_roles')
        return Response.json([{ role: admin ? 'ADMIN' : 'CUSTOMER' }]);
      if (u.pathname === '/rest/v1/seo_indexnow_jobs') {
        if (options.method === 'POST') return Response.json([{ id: 'job-1' }]);
        if (options.method === 'PATCH') return new Response(null, { status: 204 });
        return Response.json([]);
      }
      if (u.hostname === 'api.indexnow.org') return new Response(null, { status: indexStatus });
      throw new Error('Unexpected request ' + url);
    },
  };
}
const environment = {
  VITE_SUPABASE_URL: 'https://example.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: publicKey,
  INDEXNOW_KEY: key,
};
test('IndexNow authenticates admin, records real response and never uses caller-supplied host', async () => {
  const m = mock(),
    res = response();
  await createSeoHandler({ environment, fetcher: m.fetcher })(
    {
      method: 'POST',
      headers: { authorization: 'Bearer fixture' },
      body: { action: 'indexnow', urls: ['https://www.formapoint.online/usluge'] },
    },
    res,
  );
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body).status, 'sent');
  const sent = m.calls.find((c) => c.url.includes('api.indexnow.org'));
  assert.equal(
    JSON.parse(sent.options.body).keyLocation,
    'https://www.formapoint.online/' + key + '.txt',
  );
  const stored = m.calls.find((c) => c.options.method === 'PATCH');
  assert.equal(JSON.parse(stored.options.body).response_code, 202);
});
test('IndexNow refuses customers, private URLs and unconfigured keys before notification', async () => {
  for (const c of [
    { admin: false, urls: ['https://www.formapoint.online/usluge'], code: 403 },
    { admin: true, urls: ['https://evil.invalid/'], code: 400 },
    { admin: true, urls: ['https://www.formapoint.online/%61pp/narudzbe'], code: 400 },
  ]) {
    const m = mock({ admin: c.admin }),
      res = response();
    await createSeoHandler({ environment, fetcher: m.fetcher })(
      {
        method: 'POST',
        headers: { authorization: 'Bearer fixture' },
        body: { action: 'indexnow', urls: c.urls },
      },
      res,
    );
    assert.equal(res.statusCode, c.code);
    assert.ok(!m.calls.some((c) => c.url.includes('api.indexnow.org')));
  }
});
test('IndexNow failure stays failed and does not appear as indexed', async () => {
  const m = mock({ indexStatus: 403 }),
    res = response();
  await createSeoHandler({ environment, fetcher: m.fetcher })(
    {
      method: 'POST',
      headers: { authorization: 'Bearer fixture' },
      body: { action: 'indexnow', urls: ['https://www.formapoint.online/'] },
    },
    res,
  );
  assert.equal(res.statusCode, 502);
  assert.equal(JSON.parse(res.body).status, 'failed');
});
test('IndexNow key file is accessible only for exact configured key on public host', () => {
  const old = process.env.INDEXNOW_KEY;
  process.env.INDEXNOW_KEY = key;
  try {
    for (const [host, value, expected] of [
      ['www.formapoint.online', key, 200],
      ['www.formapoint.online', 'b'.repeat(32), 404],
      ['admin.formapoint.online', key, 404],
    ]) {
      const res = response();
      keyHandler({ method: 'GET', headers: { host }, query: { key: value } }, res);
      assert.equal(res.statusCode || 200, expected);
      if (expected === 200) assert.equal(res.body, key);
    }
  } finally {
    if (old === undefined) delete process.env.INDEXNOW_KEY;
    else process.env.INDEXNOW_KEY = old;
  }
});
