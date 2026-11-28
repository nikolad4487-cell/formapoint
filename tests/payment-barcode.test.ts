import { describe, expect, it } from 'vitest';
import { paymentBarcodePayload } from '../src/lib/payment-barcode';
import { paymentDescription } from '../supabase/functions/_shared/payment-description';
const data = {
  amountCents: 2501,
  recipient: 'Nikola Đurić',
  iban: 'HR1210010051863000160',
  model: 'HR00',
  reference: '001234567890',
  description: 'Završni rad - izrada',
};
describe('bankovni barkod', () => {
  it.each([2501, 1251, 1250])(
    'kodira točan iznos u centima %s i ne mijenja poziv',
    (amountCents) => {
      const fields = paymentBarcodePayload({ ...data, amountCents }).split('\n');
      expect(fields).toEqual([
        'HRVHUB30',
        'EUR',
        String(amountCents).padStart(15, '0'),
        '',
        '',
        '',
        'Nikola Đurić',
        '',
        '',
        data.iban,
        'HR00',
        '001234567890',
        'COST',
        'Završni rad - izrada',
        '',
      ]);
    },
  );
  it('ne skraćuje neispravan poziv ili nevaljani IBAN', () => {
    expect(() => paymentBarcodePayload({ ...data, reference: '1'.repeat(23) })).toThrow(
      /neće se skraćivati/,
    );
    expect(() => paymentBarcodePayload({ ...data, iban: 'HR1210010051863000161' })).toThrow(/IBAN/);
    expect(() => paymentBarcodePayload({ ...data, reference: '' })).toThrow();
    expect(() => paymentBarcodePayload({ ...data, amountCents: 12.51 })).toThrow();
  });
  it('poštuje UTF-8 ograničenja opisa i uklanja nove retke', () => {
    const description = paymentBarcodePayload({
      ...data,
      description: 'Ž'.repeat(40) + '\nTest',
    }).split('\n')[13];
    expect(description).toBe('Ž'.repeat(17));
    expect(new TextEncoder().encode(description).length).toBeLessThanOrEqual(35);
  });
  it('običan IBAN bez poziva koristi HR99', () => {
    expect(
      paymentBarcodePayload({ ...data, model: null, reference: null })
        .split('\n')
        .slice(10, 12),
    ).toEqual(['HR99', '']);
  });
});
it('opis koristi nazive naručenih usluga, pakete i količine', () => {
  expect(
    paymentDescription(
      [
        { name: ' Završni rad - izrada ', quantity: 1 },
        { name: 'E-pošta', variant_name: 'Tjedno', quantity: 2 },
      ],
      'Narudžba',
    ),
  ).toBe('Završni rad - izrada; E-pošta — Tjedno × 2');
  expect(paymentDescription([], '  Završni rad  ')).toBe('Završni rad');
});
