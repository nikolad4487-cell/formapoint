// Portfolio accepts arbitrary formats. Serve uploads as downloads, never inline active content.
export const PORTFOLIO_MAX_BYTES = 20 * 1024 * 1024;
export const PORTFOLIO_CONTENT_TYPE = 'application/octet-stream';
export async function portfolioUpload(form: FormData) {
  const file = form.get('file');
  const title = String(form.get('title') || '').trim();
  const description = String(form.get('description') || '').trim();
  if (
    !(file instanceof File) ||
    file.size < 1 ||
    file.size > PORTFOLIO_MAX_BYTES ||
    title.length < 3 ||
    title.length > 150 ||
    description.length < 10 ||
    description.length > 10000
  )
    throw new Error('InvalidPortfolioFile');
  const extension = /\.([a-z0-9]{1,16})$/i.exec(file.name)?.[1].toLowerCase();
  return {
    title,
    description,
    path: crypto.randomUUID() + (extension ? '.' + extension : ''),
    bytes: new Uint8Array(await file.arrayBuffer()),
    contentType: PORTFOLIO_CONTENT_TYPE,
  };
}
