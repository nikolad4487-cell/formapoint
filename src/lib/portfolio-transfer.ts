import { Upload } from 'tus-js-client';
export const PORTFOLIO_MAX_SIZE = 1024 * 1024 * 1024;
export const PORTFOLIO_CHUNK_SIZE = 6 * 1024 * 1024;
const origin = 'https://heseilggogbtmqeuwlku.supabase.co';
export type PortfolioCapability = { endpoint: string; path: string; token: string };
export function transferPortfolioFile(
  file: File,
  capability: PortfolioCapability,
  onProgress: (sent: number, total: number) => void,
  signal?: AbortSignal,
) {
  if (file.size < 1 || file.size > PORTFOLIO_MAX_SIZE)
    throw Error('Odaberite datoteku do 1 GB (1024 MiB).');
  if (
    capability.endpoint !== origin + '/storage/v1/upload/resumable' ||
    !/^([a-f0-9-]{36})(\.[a-z0-9]{1,16})?$/.test(capability.path) ||
    !capability.token
  )
    throw Error('Izvor nije potvrdio odobrenje prijenosa.');
  return new Promise<void>((resolve, reject) => {
    const done = (error?: Error) => {
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error);
      else resolve();
    };
    const upload = new Upload(file, {
      endpoint: capability.endpoint,
      chunkSize: PORTFOLIO_CHUNK_SIZE,
      uploadSize: file.size,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      removeFingerprintOnSuccess: true,
      storeFingerprintForResuming: false,
      headers: { 'x-signature': capability.token },
      metadata: {
        bucketName: 'portfolio-files',
        objectName: capability.path,
        contentType: 'application/octet-stream',
        cacheControl: '3600',
      },
      onBeforeRequest: (request) => {
        const url = new URL(request.getURL());
        if (
          url.origin !== origin ||
          (url.pathname !== '/storage/v1/upload/resumable' &&
            !url.pathname.startsWith('/storage/v1/upload/resumable/')) ||
          url.username ||
          url.password
        )
          throw Error('Neispravna adresa prijenosa.');
      },
      onProgress,
      onError: () =>
        done(Error('Prijenos je prekinut nakon ponovnih pokušaja. Pokušajte ponovno.')),
      onSuccess: () => done(),
    });
    function cancel() {
      void upload.abort(true).catch(() => {});
      done(new DOMException('Prijenos je otkazan.', 'AbortError'));
    }
    if (signal?.aborted) {
      cancel();
      return;
    }
    signal?.addEventListener('abort', cancel, { once: true });
    upload.start();
  });
}
