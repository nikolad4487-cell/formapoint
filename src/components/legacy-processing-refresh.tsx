import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '../hooks/use-auth';
import { rpc, invoke } from '../lib/supabase';
import type { Order } from '../lib/domain';
import { Button } from './ui/button';
import { ConfirmationDialog } from './ui/dialog';
import { ProcessingCost, type ProcessingPlan } from './processing-cost';
export function LegacyProcessingRefresh({ order }: { order: Order }) {
  const { session, role } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const eligible =
    role === 'ADMIN' &&
    session?.user.id === order.user_id &&
    order.status === 'deposit_pending' &&
    order.paid_cents === 0 &&
    order.base_total_cents == null &&
    !!order.total_cents &&
    !['bank', 'aircash'].includes(order.payment_method || '');
  const preview = useQuery({
    queryKey: ['legacy-processing-preview', order.id, order.total_cents],
    enabled: eligible && open,
    retry: false,
    queryFn: () =>
      rpc<ProcessingPlan>('preview_payment_processing', {
        p_base: order.total_cents,
        p_model: order.payment_model,
      }),
  });
  if (!eligible) return null;
  return (
    <>
      <p>
        Ova narudžba čuva cijenu prije uvođenja obračuna. Promjenu neplaćene narudžbe mora izričito
        potvrditi administrator.
      </p>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Primijeni aktualni trošak obrade
      </Button>
      <ConfirmationDialog
        open={open}
        onOpenChange={(v) => {
          if (!busy) setOpen(v);
        }}
        title="Promijeniti obračun ove neplaćene narudžbe?"
      >
        <p>
          Prethodna Stripe stranica za plaćanje prvo će se zatvoriti. Ovaj korak ne izvršava uplatu.
        </p>
        {preview.data && <ProcessingCost plan={preview.data} />}
        {preview.isError && <p role="alert">Obračun nije dostupan. Provjerite nadogradnju 025.</p>}
        <Button
          disabled={busy || !preview.data || preview.isFetching}
          onClick={async () => {
            setBusy(true);
            try {
              const r = await invoke<{ ok?: boolean; repriced?: boolean }>('checkout', {
                order_id: order.id,
                action: 'refresh_legacy_processing',
                expected_total: preview.data!.total,
              });
              if (!r.ok || !r.repriced)
                throw new Error(
                  'Za ovu opciju najprije objavite novu Supabase funkciju checkout naredbom npm run deploy:stripe.',
                );
              await cache.invalidateQueries();
              setOpen(false);
              toast.success('Aktualni obračun primijenjen je na narudžbu.');
            } catch (e) {
              toast.error(e instanceof Error ? e.message : 'Obračun nije promijenjen.');
              await preview.refetch();
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Spremanje…' : 'Potvrdi novi obračun'}
        </Button>
      </ConfirmationDialog>
    </>
  );
}
