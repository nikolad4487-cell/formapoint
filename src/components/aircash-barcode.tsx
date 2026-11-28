import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { requireDb } from '../lib/supabase';
import { Button } from './ui/button';

const bucket = 'payment-barcodes';
export function AircashBarcode({ path }: { path: string }) {
  const q = useQuery({
    queryKey: ['aircash-barcode', path],
    queryFn: async () => {
      const { data, error } = await requireDb().storage.from(bucket).createSignedUrl(path, 300);
      if (error || !data?.signedUrl) throw new Error('Barkod nije dostupan.');
      const url = new URL(data.signedUrl);
      if (!['https:', 'http:'].includes(url.protocol))
        throw new Error('Neispravna adresa barkoda.');
      return data.signedUrl;
    },
    staleTime: 240000,
    refetchInterval: 240000,
    refetchOnWindowFocus: true,
  });
  if (q.isPending) return <p>Učitavam barkod…</p>;
  if (q.isError)
    return (
      <p role="alert">
        Barkod nije dostupan.{' '}
        <button type="button" className="text-link" onClick={() => void q.refetch()}>
          Pokušaj ponovno
        </button>
      </p>
    );
  return (
    <div className="aircash-barcode">
      <a href={q.data} target="_blank" rel="noopener noreferrer">
        <img src={q.data} alt="Barkod za Aircash uplatu" />
      </a>
      <a className="text-link" href={q.data} target="_blank" rel="noopener noreferrer">
        Otvori sliku barkoda u punoj veličini
      </a>
    </div>
  );
}
export function AircashBarcodeUpload({
  initialPath,
  onBusyChange,
}: {
  initialPath?: string | null;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [path, setPath] = useState(initialPath || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="aircash-barcode-upload">
      <input type="hidden" name="aircash_barcode_path" value={path} />
      <label>
        Slika Aircash barkoda (PNG, JPG ili WebP, do 5 MB)
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setBusy(true);
            onBusyChange?.(true);
            setError('');
            try {
              const extensions: Record<string, string> = {
                'image/png': 'png',
                'image/jpeg': 'jpg',
                'image/webp': 'webp',
              };
              const extension = extensions[file.type];
              if (!extension || file.size > 5242880 || file.size === 0)
                throw new Error('Odaberite PNG, JPG ili WebP sliku do 5 MB.');
              const bitmap = await createImageBitmap(file);
              const valid =
                bitmap.width > 0 &&
                bitmap.height > 0 &&
                bitmap.width <= 12000 &&
                bitmap.height <= 12000 &&
                bitmap.width * bitmap.height <= 40000000;
              bitmap.close();
              if (!valid) throw new Error('Slika barkoda je prevelika ili neispravna.');
              const next = `aircash/${crypto.randomUUID()}.${extension}`;
              const { error } = await requireDb()
                .storage.from(bucket)
                .upload(next, file, { contentType: file.type, upsert: false });
              if (error)
                throw new Error(
                  'Učitavanje barkoda nije uspjelo. Provjerite SQL nadogradnju 023 i pokušajte ponovno.',
                );
              setPath(next);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Učitavanje nije uspjelo.');
            } finally {
              setBusy(false);
              onBusyChange?.(false);
            }
          }}
        />
      </label>
      {busy && <p role="status">Učitavam barkod…</p>}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {path && (
        <>
          <AircashBarcode path={path} />
          <p>Za objavu ovog odabira kliknite „Spremi Aircash podatke”.</p>
          <Button type="button" variant="outline" disabled={busy} onClick={() => setPath('')}>
            Ukloni barkod iz postavki
          </Button>
        </>
      )}
      <p>
        Učitajte barkod s podacima za uplatu bez fiksnog iznosa. Iznos se prikazuje zasebno uz svaku
        narudžbu i uplatu. Izvorna slika se čuva bez smanjivanja.
      </p>
    </div>
  );
}
