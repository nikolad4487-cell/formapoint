import type { Order } from '../lib/domain';
export function paymentDate(value: string) {
  return new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', dateStyle: 'long' }).format(
    new Date(value),
  );
}
export function FinalPaymentInfo({ order }: { order: Order }) {
  if (order.payment_model !== 'split') return null;
  const days = order.final_payment_window_days ?? 14;
  const paid = order.total_cents !== null && order.paid_cents >= order.total_cents;
  return (
    <section className="notice final-payment-info" aria-label="Rok druge uplate">
      <div>
        <h3>Druga uplata — rok i preuzimanje</h3>
        {order.work_published_at && (
          <p>
            Rad predan na pregled: <strong>{paymentDate(order.work_published_at)}</strong>.
          </p>
        )}
        {order.final_payment_due_at ? (
          <p>
            Datum dospijeća druge uplate:{' '}
            <strong>
              {order.work_published_at
                ? paymentDate(order.final_payment_due_at)
                : new Intl.DateTimeFormat('hr-HR', {
                    timeZone: 'Europe/Zagreb',
                    dateStyle: 'long',
                    timeStyle: 'short',
                  }).format(new Date(order.final_payment_due_at))}
            </strong>
            {order.work_published_at ? ' (do kraja dana).' : '.'}
          </p>
        ) : (
          <p>
            Rok druge uplate je{' '}
            <strong>{days} dana od dana predaje gotovog rada na pregled u FormaPointu</strong>.
            Točan datum dospijeća prikazat će se nakon predaje.
          </p>
        )}
        {order.final_payment_workday_adjustment && (
          <p>
            Ako posljednji dan pada u subotu, nedjelju ili blagdan u Hrvatskoj, dospijeće se pomiče
            na sljedeći radni dan.
          </p>
        )}
        <p>
          {paid
            ? 'Cijela uplata je potvrđena. Završni izvornik dostupan je za preuzimanje nakon sigurnosne provjere datoteke.'
            : 'Objavljeni pregled s vodenim žigom dostupan je prije druge uplate. Završni izvornik ostaje zaključan do potvrde cijele uplate. Istek roka ne otključava ga automatski.'}
        </p>
      </div>
    </section>
  );
}
