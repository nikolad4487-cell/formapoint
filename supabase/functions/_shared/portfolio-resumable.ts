import { admin, checked, uuid } from './http.ts';
export const PORTFOLIO_MAX_SIZE = 1024 * 1024 * 1024;
export function portfolioMetadata(body: Record<string, unknown>) {
  const title = typeof body.title === 'string' ? body.title.trim() : '',
    description = typeof body.description === 'string' ? body.description.trim() : '';
  if (
    title.length < 3 ||
    title.length > 150 ||
    description.length < 10 ||
    description.length > 10000 ||
    typeof body.name !== 'string' ||
    body.name.length < 1 ||
    body.name.length > 1024 ||
    !Number.isSafeInteger(body.size) ||
    (body.size as number) < 1 ||
    (body.size as number) > PORTFOLIO_MAX_SIZE
  )
    throw Error('InvalidPortfolioMetadata');
  const extension = /\.([a-z0-9]{1,16})$/i.exec(body.name)?.[1].toLowerCase();
  return {
    title,
    description,
    size: body.size as number,
    extension: extension ? '.' + extension : '',
  };
}
export async function portfolioResumable(
  db: ReturnType<typeof admin>,
  uid: string,
  body: Record<string, unknown>,
) {
  if (body.action === 'portfolio-upload-start') {
    const data = portfolioMetadata(body);
    // Reap only expired unpublished uploads. An issued capability itself lasts up to two hours.
    const expired = await checked(
      db
        .from('portfolio_uploads')
        .select('id')
        .eq('user_id', uid)
        .neq('status', 'completed')
        .is('cleaned_at', null)
        .lt('expires_at', new Date(Date.now() - 5 * 60 * 1000).toISOString())
        .limit(10),
    );
    for (const item of expired || []) {
      const path = await checked(db.rpc('cancel_portfolio_upload', { p_id: item.id, p_user: uid }));
      if (path) {
        await checked(db.storage.from('portfolio-files').remove([path]));
        await checked(
          db
            .from('portfolio_uploads')
            .update({ cleaned_at: new Date().toISOString() })
            .eq('id', item.id)
            .eq('status', 'cancelled'),
        );
      }
    }
    const row = await checked(
      db
        .rpc('begin_portfolio_upload', {
          p_user: uid,
          p_title: data.title,
          p_description: data.description,
          p_extension: data.extension,
          p_size: data.size,
        })
        .single<{ id: string; path: string }>(),
    );
    if (!row) throw Error('MissingUpload');
    try {
      const signed = await checked(
        db.storage.from('portfolio-files').createSignedUploadUrl(row.path, { upsert: false }),
      );
      if (!signed) throw Error('MissingUploadCapability');
      return {
        uploadId: row.id,
        path: row.path,
        token: signed.token,
        endpoint: 'https://heseilggogbtmqeuwlku.supabase.co/storage/v1/upload/resumable',
      };
    } catch (error) {
      await db.rpc('cancel_portfolio_upload', { p_id: row.id, p_user: uid });
      throw error;
    }
  }
  if (!uuid(body.upload_id)) throw Error('InvalidUpload');
  if (body.action === 'portfolio-upload-cancel') {
    const path = await checked(
      db.rpc('cancel_portfolio_upload', { p_id: body.upload_id, p_user: uid }),
    );
    if (path) await checked(db.storage.from('portfolio-files').remove([path]));
    return { ok: true };
  }
  const row = await checked(
    db
      .from('portfolio_uploads')
      .select('id,path,expected_size,status,portfolio_id,expires_at')
      .eq('id', body.upload_id)
      .eq('user_id', uid)
      .single(),
  );
  if (!row) throw Error('MissingUpload');
  if (row.status === 'completed') return { ok: true, id: row.portfolio_id };
  if (row.status !== 'pending' || Date.parse(row.expires_at) <= Date.now())
    throw Error('UploadExpired');
  const info = await checked(db.storage.from('portfolio-files').info(row.path));
  if (
    !info ||
    !Number.isSafeInteger(info.size) ||
    info.size !== Number(row.expected_size) ||
    info.size! < 1 ||
    info.size! > PORTFOLIO_MAX_SIZE ||
    info.contentType !== 'application/octet-stream'
  )
    throw Error('UploadSizeMismatch');
  const id = await checked(
    db.rpc('complete_portfolio_upload', { p_id: row.id, p_user: uid, p_size: info.size }),
  );
  return { ok: true, id };
}
