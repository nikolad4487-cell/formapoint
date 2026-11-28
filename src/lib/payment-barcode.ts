import { validIban } from './admin-tools';
export interface PaymentBarcodeData {
  amountCents: number;
  recipient: string;
  iban: string;
  model?: string | null;
  reference?: string | null;
  description: string;
}
function hubText(value: string, bytes: number) {
  const text = value
    .replace(/[\u0000-\u001f\u007f^]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  let output = '';
  for (const char of text) {
    if (new TextEncoder().encode(output + char).length > bytes) break;
    output += char;
  }
  return output;
}
export function paymentBarcodePayload(data: PaymentBarcodeData): string {
  const iban = data.iban.replace(/\s/g, '').toUpperCase();
  const model = (data.model || 'HR99').trim().toUpperCase();
  const reference = (data.reference || '').trim();
  if (
    !Number.isSafeInteger(data.amountCents) ||
    data.amountCents < 1 ||
    data.amountCents > 100000000
  )
    throw new Error('Iznos za uplatu nije dostupan.');
  if (!/^HR\d{19}$/.test(iban) || !validIban(iban))
    throw new Error('Za automatski barkod potreban je valjan hrvatski IBAN.');
  if (
    !/^HR\d{2}$/.test(model) ||
    !/^[0-9A-Za-z-]{0,22}$/.test(reference) ||
    (model !== 'HR99' && !reference)
  )
    throw new Error(
      'Model ili poziv na broj nisu podržani za automatski bankovni barkod. Poziv na broj neće se skraćivati.',
    );
  const recipient = hubText(data.recipient, 25);
  const description = hubText(data.description, 35);
  if (!recipient || !description) throw new Error('Podaci za uplatu još se učitavaju.');
  // HRVHUB30: EUR cents, three optional payer fields, recipient fields,
  // IBAN, model, unmodified reference, purpose and description, newline-delimited.
  return [
    'HRVHUB30',
    'EUR',
    String(data.amountCents).padStart(15, '0'),
    '',
    '',
    '',
    recipient,
    '',
    '',
    iban,
    model,
    reference,
    'COST',
    description,
    '',
  ].join('\n');
}
