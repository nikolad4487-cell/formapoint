import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { paymentBarcodePayload, type PaymentBarcodeData } from '../lib/payment-barcode';
import { money } from '../lib/utils';
import { AircashBarcode } from './aircash-barcode';
export function PaymentBarcode({
  data,
  filename,
  backupPath,
}: {
  data: PaymentBarcodeData;
  filename: string;
  backupPath?: string | null;
}) {
  const [backupOpen, setBackupOpen] = useState(false);
  let payload = '',
    formatError = '';
  try {
    payload = paymentBarcodePayload(data);
  } catch (error) {
    formatError = error instanceof Error ? error.message : 'Barkod nije dostupan.';
  }
  const image = useQuery({
    queryKey: ['generated-payment-barcode', payload],
    enabled: Boolean(payload),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const { pdf417 } = await import('@bwip-js/browser');
      const canvas = document.createElement('canvas');
      // Explicit UTF-8 ECI preserves Croatian service/recipient names. References
      // are validated before encoding so they can never contain function codes.
      const options = {
        bcid: 'pdf417',
        text: `^ECI000026${payload}`,
        parsefnc: true,
        columns: 9,
        eclevel: 4,
        scale: 3,
        padding: 8,
        backgroundcolor: 'FFFFFF',
      };
      pdf417(canvas, options);
      return canvas.toDataURL('image/png');
    },
  });
  if (formatError || image.isError)
    return (
      <section className="generated-payment-barcode">
        <p>
          {formatError || 'Automatski barkod nije dostupan. Koristite prikazane podatke za uplatu.'}
        </p>
        {backupPath && (
          <>
            <p>
              Učitani barkod iz postavki nema automatski promijenjen iznos. Provjerite iznos uz ovu
              uplatu.
            </p>
            <AircashBarcode path={backupPath} />
          </>
        )}
      </section>
    );
  return (
    <section className="generated-payment-barcode">
      <h4>Uplata skeniranjem barkoda</h4>
      <p>
        Automatski popunjen iznos: <strong>{money(data.amountCents)}</strong>
      </p>
      {image.isPending ? (
        <p>Pripremam barkod…</p>
      ) : (
        <>
          <img src={image.data} alt="Barkod za uplatu s automatski popunjenim iznosom" />
          <a className="text-link" href={image.data} download={filename}>
            Preuzmi barkod za ovu uplatu
          </a>
        </>
      )}
      <p>Prije potvrde u banci provjerite iznos i podatke primatelja.</p>
      {backupPath && (
        <details onToggle={(e) => setBackupOpen(e.currentTarget.open)}>
          <summary>Učitani barkod iz postavki (pričuvni)</summary>
          <p>
            Učitana slika ne mijenja iznos automatski. Za iznos ove uplate koristite gornji barkod.
          </p>
          {backupOpen && <AircashBarcode path={backupPath} />}
        </details>
      )}
    </section>
  );
}
