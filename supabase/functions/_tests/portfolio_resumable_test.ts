import { strict as assert } from 'node:assert';
import {
  portfolioMetadata,
  portfolioResumable,
  PORTFOLIO_MAX_SIZE,
} from '../_shared/portfolio-resumable.ts';
import { admin } from '../_shared/http.ts';
Deno.test(
  'Portfolio validates the exact 1 GB boundary using metadata rather than file buffers',
  () => {
    const input = {
      title: 'Veliki rad',
      description: 'Dovoljno dug opis.',
      name: 'projekt.zip',
      size: PORTFOLIO_MAX_SIZE,
    };
    assert.equal(portfolioMetadata(input).size, 1073741824);
    assert.equal(portfolioMetadata(input).extension, '.zip');
    for (const size of [0, -1, 1.5, PORTFOLIO_MAX_SIZE + 1, NaN])
      assert.throws(() => portfolioMetadata({ ...input, size }));
    assert.equal(portfolioMetadata({ ...input, name: '../../arhiva.HTML' }).extension, '.html');
  },
);
Deno.test(
  'Resumable finalization checks actual Storage metadata and never publishes an incomplete file',
  async (t) => {
    const oldFetch = globalThis.fetch;
    const uid = '33333333-3333-4333-8333-333333333333',
      id = '22222222-2222-4222-8222-222222222222';
    let size = 1073741824,
      status = 'pending',
      completed = 0;
    let removed = 0;
    Deno.env.set('SUPABASE_URL', 'https://resumable-test.supabase.invalid');
    Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-key');
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init),
        url = new URL(request.url);
      assert.equal(url.origin, 'https://resumable-test.supabase.invalid');
      if (url.pathname === '/rest/v1/portfolio_uploads')
        return Response.json(
          url.searchParams.has('id')
            ? {
                id,
                path: 'file.zip',
                expected_size: 1073741824,
                status,
                portfolio_id: status === 'completed' ? id : null,
                expires_at: new Date(Date.now() + 3600000).toISOString(),
              }
            : [],
        );
      if (url.pathname === '/rest/v1/rpc/begin_portfolio_upload')
        return Response.json({ id, path: 'file.zip' });
      if (url.pathname === '/storage/v1/object/upload/sign/portfolio-files/file.zip')
        return Response.json({
          url: '/object/upload/sign/portfolio-files/file.zip?token=OBJECT_ONLY',
        });
      if (url.pathname === '/storage/v1/object/info/portfolio-files/file.zip')
        return Response.json({ size, content_type: 'application/octet-stream' });
      if (url.pathname === '/rest/v1/rpc/complete_portfolio_upload') {
        assert.equal((await request.json()).p_size, 1073741824);
        completed++;
        return Response.json(id);
      }
      if (url.pathname === '/rest/v1/rpc/cancel_portfolio_upload')
        return Response.json(status === 'completed' ? null : 'file.zip');
      if (url.pathname === '/storage/v1/object/portfolio-files' && request.method === 'DELETE') {
        removed++;
        return Response.json([]);
      }
      throw Error('Unexpected mocked endpoint ' + url.pathname);
    };
    try {
      const db = admin();
      await t.step(
        'start issues an object-specific capability and uploads no file bytes through Edge',
        async () => {
          const cap = await portfolioResumable(db, uid, {
            action: 'portfolio-upload-start',
            title: 'Veliki rad',
            description: 'Dovoljno dug opis.',
            name: 'rad.zip',
            size: 1073741824,
          });
          assert.equal('token' in cap && cap.token, 'OBJECT_ONLY');
        },
      );
      await t.step('short stored objects cannot become Portfolio records', async () => {
        size = 123;
        await assert.rejects(
          portfolioResumable(db, uid, { action: 'portfolio-upload-complete', upload_id: id }),
          /UploadSizeMismatch/,
        );
        assert.equal(completed, 0);
      });
      await t.step('the exact 1 GB object can finalize after Storage confirms it', async () => {
        size = 1073741824;
        assert.deepEqual(
          await portfolioResumable(db, uid, { action: 'portfolio-upload-complete', upload_id: id }),
          { ok: true, id },
        );
        assert.equal(completed, 1);
      });
      await t.step('cancellation never removes an already completed Portfolio item', async () => {
        status = 'completed';
        await portfolioResumable(db, uid, { action: 'portfolio-upload-cancel', upload_id: id });
        assert.equal(removed, 0);
      });
    } finally {
      globalThis.fetch = oldFetch;
    }
  },
);
