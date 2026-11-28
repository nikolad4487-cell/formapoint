export interface PaymentLine {
  name: string;
  variant_name?: string | null;
  quantity?: number;
}
export const paymentReferenceHint = '(Dodaj poziv na broj ako nemaš posebno polje za njega)';
export function paymentDescription(items: readonly PaymentLine[], fallback: string): string {
  const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
  const names = items
    .filter((item) => typeof item.name === 'string' && clean(item.name))
    .map((item) => {
      const name = clean(item.name) + (item.variant_name ? ` — ${clean(item.variant_name)}` : '');
      return (
        name + (Number.isInteger(item.quantity) && item.quantity! > 1 ? ` × ${item.quantity}` : '')
      );
    });
  return names.join('; ') || clean(fallback);
}
