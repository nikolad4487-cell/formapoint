import { strict as assert } from 'node:assert';
import {
  portfolioUpload,
  PORTFOLIO_MAX_BYTES,
  PORTFOLIO_CONTENT_TYPE,
} from '../_shared/portfolio-file.ts';
const form = (name: string, bytes: Uint8Array, type = '') => {
  const f = new FormData();
  f.set('title', 'Primjer rada');
  f.set('description', 'Opis sintetičkog rada.');
  f.set('file', new File([new Uint8Array(bytes)], name, { type }));
  return f;
};
Deno.test(
  'Portfolio accepts arbitrary formats and preserves their bytes under a private random path',
  async () => {
    for (const [name, type] of [
      ['rad.png', 'image/png'],
      ['rad.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['arhiva.zip', 'application/zip'],
      ['film.mp4', 'video/mp4'],
      ['zvuk.mp3', 'audio/mpeg'],
      ['projekt.psd', ''],
      ['model.blend', ''],
      ['README', ''],
      ['stranica.html', 'text/html'],
      ['vektor.svg', 'image/svg+xml'],
      ['program.exe', 'application/octet-stream'],
      ['stari.pdf', 'application/pdf'],
    ]) {
      const bytes = new Uint8Array([0, 1, 2, 255]);
      const result = await portfolioUpload(form(name, bytes, type));
      assert.deepEqual(result.bytes, bytes);
      assert.equal(result.contentType, PORTFOLIO_CONTENT_TYPE);
      assert.ok(!result.path.includes('/') && !result.path.includes('..'));
      if (name.includes('.')) assert.ok(result.path.endsWith('.' + name.split('.').at(-1)));
    }
    assert.equal((await portfolioUpload(form('one.bin', new Uint8Array([1])))).bytes.length, 1);
  },
);
Deno.test(
  'Portfolio retains size, metadata and path boundaries without trusting the MIME or extension',
  async () => {
    await assert.rejects(
      portfolioUpload(form('empty.zip', new Uint8Array())),
      /InvalidPortfolioFile/,
    );
    await assert.rejects(
      portfolioUpload(form('large.zip', new Uint8Array(PORTFOLIO_MAX_BYTES + 1))),
      /InvalidPortfolioFile/,
    );
    const invalid = form('x.zip', new Uint8Array([1]));
    invalid.set('title', 'a');
    await assert.rejects(portfolioUpload(invalid), /InvalidPortfolioFile/);
    const traversal = await portfolioUpload(
      form('../../unsafe.HTML', new Uint8Array([1]), 'text/html'),
    );
    assert.match(traversal.path, /^[a-f0-9-]+\.html$/);
  },
);
