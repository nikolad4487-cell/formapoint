import { money } from '../lib/utils';
export interface ProcessingPlan {
  base: number;
  fee: number;
  total: number;
  installments: { base: number; fee: number; total: number }[];
}
export function ProcessingCost({ plan }: { plan: ProcessingPlan }) {
  return (
    <div className="processing-cost">
      <dl>
        <dt>Vrijednost usluge nakon popusta</dt>
        <dd>{money(plan.base)}</dd>
        <dt>Trošak obrade plaćanja</dt>
        <dd>{money(plan.fee)}</dd>
        <dt>
          <strong>Ukupno za plaćanje</strong>
        </dt>
        <dd>
          <strong>{money(plan.total)}</strong>
        </dd>
      </dl>
      {plan.installments.length > 1 && <p>Trošak obrade izračunat je zasebno za svaku uplatu.</p>}
    </div>
  );
}
