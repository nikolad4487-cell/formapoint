import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRows } from '../hooks/use-data';
import { rpc } from '../lib/supabase';
import { eurosToCents } from '../lib/currency';
import { Button } from './ui/button';
import { EuroInput } from './euro-input';
import { ProcessingCost, type ProcessingPlan } from './processing-cost';
import { toast } from 'sonner';
export function ProcessingSettings() {
  const q = useRows<{
    id: boolean;
    enabled: boolean;
    percent_bps: number;
    fixed_cents: number;
    updated_at: string;
  }>('payment_processing_settings', {}, 'updated_at');
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [base, setBase] = useState('30,00');
  const [model, setModel] = useState('full');
  let amount = 0;
  try {
    amount = eurosToCents(base, 1);
  } catch {
    /* Unos ostaje dostupan dok se iznos dovršava. */
  }
  const preview = useQuery({
    queryKey: ['processing-preview', amount, model, q.data?.[0]?.updated_at],
    enabled: amount > 0 && q.isSuccess && !!q.data?.[0],
    queryFn: () =>
      rpc<ProcessingPlan>('preview_payment_processing', { p_base: amount, p_model: model }),
  });
  const setting = q.data?.[0];
  return (
    <section className="panel processing-settings">
      <h2>Troškovi obrade plaćanja</h2>
      {q.isPending ? (
        <p>Učitavam postavke…</p>
      ) : q.isError || !setting ? (
        <p>
          Za obračun troška primijenite{' '}
          <a href="/migracije/202611280025_payment_processing.sql" target="_blank" rel="noreferrer">
            SQL nadogradnju 025
          </a>
          .
        </p>
      ) : (
        <>
          <form
            key={setting.updated_at}
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              try {
                const percent = String(f.get('percent')).replace(',', '.');
                if (!/^\d+(\.\d{1,2})?$/.test(percent))
                  throw new Error('Unesite valjan postotak s najviše dvije decimale.');
                await rpc('save_payment_processing', {
                  p_enabled: f.get('enabled') === 'on',
                  p_percent: percent,
                  p_fixed: eurosToCents(String(f.get('fixed'))),
                });
                await Promise.all([
                  cache.invalidateQueries({ queryKey: ['payment_processing_settings'] }),
                  cache.invalidateQueries({ queryKey: ['processing-preview'] }),
                  cache.invalidateQueries({ queryKey: ['cart-price'] }),
                ]);
                toast.success('Troškovi obrade plaćanja su spremljeni.');
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Spremanje nije uspjelo.');
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="checkbox">
              <input type="checkbox" name="enabled" defaultChecked={setting.enabled} />
              Automatski obračunaj trošak Stripe naplate
            </label>
            <div className="form-row">
              <label>
                Postotna naknada (%)
                <input
                  name="percent"
                  type="number"
                  min="0"
                  max="50"
                  step="0.01"
                  required
                  defaultValue={setting.percent_bps / 100}
                />
              </label>
              <label>
                Fiksna naknada po transakciji (€)
                <EuroInput name="fixed" defaultCents={setting.fixed_cents} required />
              </label>
            </div>
            <p>
              Primjenjuje se na online naplate preko Stripea, uključujući omogućene novčanike i
              PayPal. IBAN i Aircash nemaju ovaj dodatni trošak. Kod modela 50/50 obračun je zaseban
              za svaku uplatu. Spremljeni uvjeti postojećih narudžbi ostaju isti.
            </p>
            <Button disabled={busy}>{busy ? 'Spremanje…' : 'Spremi troškove obrade'}</Button>
          </form>
          <h3>Pregled prema spremljenim postavkama</h3>
          <div className="form-row">
            <label>
              Osnovni iznos za primjer (€)
              <input inputMode="decimal" value={base} onChange={(e) => setBase(e.target.value)} />
            </label>
            <label>
              Model za primjer
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="full">Jednokratno</option>
                <option value="split">50/50</option>
              </select>
            </label>
          </div>
          {preview.data && !preview.isFetching && <ProcessingCost plan={preview.data} />}
          {(preview.isFetching || preview.isPending) && amount > 0 && <p>Izračunavam…</p>}
          {preview.isError && <p role="alert">Izračun nije dostupan.</p>}
          <p>
            Stvarna Stripe naknada i neto primitak vide se uz uspješnu transakciju u{' '}
            <a href="/admin/placanja">Plaćanja</a>, kada ih Stripe dostavi. Mogu se razlikovati od
            procjene prema vrsti kartice i uvjetima pružatelja.
          </p>
        </>
      )}
    </section>
  );
}
