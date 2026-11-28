import { LegacyProcessingRefresh } from './legacy-processing-refresh';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/use-auth';
import { ProcessingCost } from './processing-cost';
import {
  paymentDescription,
  paymentReferenceHint,
  type PaymentLine,
} from '../../supabase/functions/_shared/payment-description.ts';
import { PaymentBarcode } from './payment-barcode';
import { AircashBarcode } from './aircash-barcode';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Order } from '../lib/domain';
import { money } from '../lib/utils';
import { eurosToCents } from '../lib/currency';
import { useRows } from '../hooks/use-data';
import { rpc, invoke } from '../lib/supabase';
import { Button } from './ui/button';
import { EuroInput } from './euro-input';
import { ConfirmationDialog } from './ui/dialog';

export function OrderPayment({ order, admin = false }: { order: Order; admin?: boolean }) {
  const { session, role } = useAuth();
  const site = useRows<{ stripe_enabled: boolean; maintenance: boolean }>('site_settings');
  const installments = useRows<{
    id: string;
    installment: number;
    amount_cents: number;
    base_amount_cents?: number | null;
    processing_fee_cents?: number;
  }>('payment_installments', { order_id: order.id }, 'installment');
  const items = useRows<PaymentLine>('order_items', { order_id: order.id }, 'name');
  const description = items.isSuccess ? paymentDescription(items.data || [], order.title) : '';
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const aircash = order.payment_method === 'aircash';
  const bank = order.payment_method === 'bank' || aircash;
  const methodName = aircash ? 'Aircash' : 'IBAN';
  const split = order.payment_model === 'split';
  const pending = ['deposit_pending', 'final_pending'].includes(order.status);
  const current = installments.data?.find(
    (i) => i.installment === (order.status === 'final_pending' ? 2 : 1),
  );
  if (!pending) return null;
  if (!admin && session && session.user.id !== order.user_id)
    return (
      <section className="notice">
        <div>
          <h3>Plaćanje iz drugog računa nije dostupno</h3>
          <p>
            Ova narudžba pripada drugom računu ili ranijoj gostujućoj kupnji. Otvorite je iz
            izvornog računa ili se obratite podršci za provjeru povezivanja.
          </p>
          {role === 'ADMIN' && (
            <Link to={`/admin/narudzbe/${order.id}`}>Otvori narudžbu u administraciji</Link>
          )}
        </div>
      </section>
    );
  if (bank)
    return (
      <section className="notice bank-instructions">
        <div>
          <h3>
            {split
              ? order.status === 'final_pending'
                ? `${methodName} 2. uplata · nakon izrade`
                : `${methodName} 1. uplata · prije izrade`
              : `${methodName} uplata · jednokratno`}
          </h3>
          <dl>
            <dt>Primatelj</dt>
            <dd>
              {(aircash
                ? order.aircash_instructions?.recipient
                : order.bank_instructions?.recipient) || 'Obratite se podršci'}
            </dd>
            {aircash ? (
              <>
                {order.aircash_instructions?.phone && (
                  <>
                    <dt>Aircash broj telefona</dt>
                    <dd>{order.aircash_instructions.phone}</dd>
                  </>
                )}
                {order.aircash_instructions?.iban && (
                  <>
                    <dt>Primatelj IBAN uplate</dt>
                    <dd>
                      {order.aircash_instructions.bank_recipient ||
                        order.aircash_instructions.recipient}
                    </dd>
                    <dt>Aircash IBAN</dt>
                    <dd>{order.aircash_instructions.iban}</dd>
                    <dt>Model</dt>
                    <dd>{order.aircash_instructions.model}</dd>
                    <dt>Poziv na broj (obavezan)</dt>
                    <dd>
                      <strong>{order.aircash_instructions.reference}</strong>
                    </dd>
                  </>
                )}
              </>
            ) : (
              <>
                <dt>IBAN</dt>
                <dd>{order.bank_instructions?.iban}</dd>
                <dt>Banka</dt>
                <dd>{order.bank_instructions?.bank || '—'}</dd>
              </>
            )}
            <dt>Iznos za uplatu</dt>
            <dd>{current ? money(current.amount_cents) : 'Provjera iznosa…'}</dd>
            <dt>Opis plaćanja</dt>
            <dd>
              <span>{description || 'Učitavam naziv usluge…'}</span>
              <small className="payment-reference-hint">{paymentReferenceHint}</small>
            </dd>
          </dl>
          <p>
            {aircash
              ? 'Uplata se evidentira nakon provjere Aircash transakcije.'
              : 'Uplata se evidentira nakon provjere bankovnog izvoda.'}{' '}
            {split
              ? 'Izrada počinje nakon prve uplate, a završne datoteke isporučuju se nakon cijele uplate.'
              : 'Izrada počinje nakon potvrde jednokratne uplate.'}
          </p>
          {aircash && order.aircash_instructions?.instructions && (
            <p>{order.aircash_instructions.instructions}</p>
          )}
          {aircash && order.aircash_instructions?.iban && (
            <p>
              <strong>Poziv na broj je OBAVEZAN.</strong> Ako nema zasebnog polja za poziv na broj,
              upišite ga u opis plaćanja.
            </p>
          )}
          {current &&
          description &&
          (aircash ? order.aircash_instructions?.iban : order.bank_instructions?.iban) ? (
            <PaymentBarcode
              data={{
                amountCents: current.amount_cents,
                recipient:
                  (aircash
                    ? order.aircash_instructions?.bank_recipient ||
                      order.aircash_instructions?.recipient
                    : order.bank_instructions?.recipient) || '',
                iban:
                  (aircash ? order.aircash_instructions?.iban : order.bank_instructions?.iban) ||
                  '',
                model: aircash ? order.aircash_instructions?.model : 'HR99',
                reference: aircash ? order.aircash_instructions?.reference : '',
                description,
              }}
              filename={`${order.number}-${current.installment}.png`}
              backupPath={aircash ? order.aircash_instructions?.barcode_path : null}
            />
          ) : aircash && order.aircash_instructions?.barcode_path ? (
            <AircashBarcode path={order.aircash_instructions.barcode_path} />
          ) : null}
          {!admin && <ChangePaymentMethod order={order} />}
          {admin && (
            <Button type="button" disabled={!current || busy} onClick={() => setOpen(true)}>
              Evidentiraj primljenu {methodName} uplatu
            </Button>
          )}
          <ConfirmationDialog
            open={open}
            onOpenChange={(v) => {
              if (!busy) setOpen(v);
            }}
            title={
              aircash ? 'Potvrdi primljenu Aircash uplatu' : 'Potvrdi primljenu bankovnu uplatu'
            }
          >
            <p>
              {aircash
                ? 'Provjerite da je novac stvarno zaprimljen u Aircash evidenciji transakcija.'
                : 'Provjerite da je novac stvarno zaprimljen na bankovnom izvodu.'}{' '}
              Ova potvrda mijenja plaćeni iznos i status narudžbe.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                setBusy(true);
                try {
                  await rpc(aircash ? 'confirm_aircash_payment' : 'confirm_bank_payment', {
                    p_order: order.id,
                    p_amount: eurosToCents(String(form.get('amount')), 1),
                    p_reference: String(form.get('reference')),
                  });
                  setOpen(false);
                  await cache.invalidateQueries();
                  toast.success(`${methodName} uplata je evidentirana.`);
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : 'Potvrda nije uspjela.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                {aircash ? 'Iznos primljen na Aircash (€)' : 'Iznos primljen na račun (€)'}
                <EuroInput name="amount" defaultCents={current?.amount_cents} required />
              </label>
              <label>
                {aircash
                  ? 'Jedinstvena referenca Aircash transakcije'
                  : 'Jedinstvena referenca transakcije s bankovnog izvoda'}
                <input name="reference" required minLength={6} maxLength={150} />
              </label>
              <Button variant="destructive" disabled={busy}>
                {busy ? 'Spremanje…' : 'Potvrdi provjerenu uplatu'}
              </Button>
            </form>
          </ConfirmationDialog>
        </div>
      </section>
    );
  if (admin)
    return current ? (
      <section className="panel">
        <h3>Pregled trenutačne uplate</h3>
        <ProcessingCost
          plan={{
            base: current.base_amount_cents ?? current.amount_cents,
            fee: current.processing_fee_cents ?? 0,
            total: current.amount_cents,
            installments: [],
          }}
        />
      </section>
    ) : null;
  const enabled = site.data?.[0]?.stripe_enabled && !site.data?.[0]?.maintenance;
  return (
    <div className="notice">
      <div>
        <p>
          {enabled
            ? 'Naplata se provodi na službenoj Stripe stranici. Uplatu potvrđuje Stripe, a ne povratak na ovu stranicu.'
            : 'Online plaćanje trenutačno nije aktivirano.'}
        </p>
        {['apple_pay', 'google_pay'].includes(order.payment_method || '') && (
          <p>
            Odabrano: {order.payment_method === 'apple_pay' ? 'Apple Pay' : 'Google Pay'}. Novčanik
            se prikazuje kada ga podržavaju uređaj i kartica; dostupno je i plaćanje karticom.
          </p>
        )}
        {current && (
          <>
            <h3>
              {split
                ? current.installment === 2
                  ? 'Druga uplata · nakon izrade'
                  : 'Prva uplata · prije izrade'
                : 'Jednokratna uplata'}
            </h3>
            <ProcessingCost
              plan={{
                base: current.base_amount_cents ?? current.amount_cents,
                fee: current.processing_fee_cents ?? 0,
                total: current.amount_cents,
                installments: [],
              }}
            />
          </>
        )}
        <p>
          <strong>Opis plaćanja: </strong>
          {description || 'Učitavam naziv usluge…'}
          <small className="payment-reference-hint">{paymentReferenceHint}</small>
        </p>
        <LegacyProcessingRefresh order={order} />
        <ChangePaymentMethod order={order} />
        {enabled && (
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const { url } = await invoke<{ url: string }>('checkout', { order_id: order.id });
                if (!url.startsWith('https://checkout.stripe.com/'))
                  throw new Error('Neočekivana adresa naplate.');
                window.location.assign(url);
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Naplata nije otvorena.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy
              ? 'Otvaranje…'
              : order.payment_method === 'paypal'
                ? 'Plati PayPalom'
                : 'Plati putem Stripea'}
          </Button>
        )}
      </div>
    </div>
  );
}

function ChangePaymentMethod({ order }: { order: Order }) {
  const cache = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const options = useQuery({
    queryKey: ['checkout-options'],
    enabled: open,
    queryFn: () => rpc<Record<string, boolean>>('checkout_options'),
  });
  if (String(order.checkout_details?.coupon_card_full) === 'true')
    return <p>Kupon uz ovu narudžbu vrijedi samo za jednokratno plaćanje karticom.</p>;
  if (order.status !== 'deposit_pending' || order.paid_cents !== 0) return null;
  return (
    <div className="actions">
      <Button type="button" variant="outline" onClick={() => setOpen(!open)}>
        Promijeni način plaćanja
      </Button>
      {open && (
        <label>
          Način plaćanja za ugovoreni model{' '}
          {order.payment_model === 'split' ? '50/50' : 'jednokratno'}
          <select
            disabled={busy || !options.data}
            value={order.payment_method || 'card'}
            onChange={async (e) => {
              setBusy(true);
              try {
                const result = await invoke<{ ok?: boolean; method_changed?: boolean }>(
                  'checkout',
                  {
                    order_id: order.id,
                    action: 'change_payment_method',
                    method: e.target.value,
                  },
                );
                if (!result.ok || !result.method_changed)
                  throw new Error(
                    'Promjena načina plaćanja zahtijeva objavu najnovije funkcije checkout.',
                  );
                await cache.invalidateQueries();
                setOpen(false);
              } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Promjena nije uspjela.');
              } finally {
                setBusy(false);
              }
            }}
          >
            {[
              ['card', 'Kartica'],
              ['bank', 'IBAN'],
              ['aircash', 'Aircash'],
              ['paypal', 'PayPal'],
              ['google_pay', 'Google Pay'],
              ['apple_pay', 'Apple Pay'],
            ]
              .filter(
                ([key]) =>
                  order.payment_model !== 'split' || ['card', 'bank', 'aircash'].includes(key),
              )
              .map(([key, label]) => (
                <option key={key} value={key} disabled={!options.data?.[key]}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      )}
    </div>
  );
}
