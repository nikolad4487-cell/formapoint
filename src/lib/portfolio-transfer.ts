import { Upload } from 'tus-js-client';
export const PORTFOLIO_MAX_SIZE = 50 * 1024 * 1024;
export const PORTFOLIO_CHUNK_SIZE = 6 * 1024 * 1024;
const origin = 'https://heseilggogbtmqeuwlku.supabase.co';
const contentTypes: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odp: 'application/vnd.oasis.opendocument.presentation',
};
function fileContentType(file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  return file.type && file.type !== 'application/octet-stream'
    ? file.type
    : contentTypes[extension] || file.type || 'application/octet-stream';
}
export type PortfolioCapability = { endpoint: string; path: string; token: string };
export function transferPortfolioFile(
  file: File,
  capability: PortfolioCapability,
  onProgress: (sent: number, total: number) => void,
  signal?: AbortSignal,
) {
  if (file.size < 1 || file.size > PORTFOLIO_MAX_SIZE) throw Error('Odaberite datoteku do 50 MB.');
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
        contentType: fileContentType(file),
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

