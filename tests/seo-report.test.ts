import { test, expect } from 'vitest';
import { parseReportCsv } from '../src/lib/seo-report';
test('CSV import preserves quoted commas, newlines and actual report values', () => {
  expect(
    parseReportCsv('Query,Clicks,Impressions\n"word, document",12,300\n"two\nlines",2,10'),
  ).toEqual({
    columns: ['Query', 'Clicks', 'Impressions'],
    rows: [
      ['word, document', '12', '300'],
      ['two\nlines', '2', '10'],
    ],
  });
  expect(parseReportCsv('Stranica;Klikovi\r\n/usluge;12\r\n').rows).toEqual([['/usluge', '12']]);
});
test('CSV import refuses malformed and oversized reports instead of inventing data', () => {
  expect(() => parseReportCsv('Query,Clicks\n"broken,12')).toThrow();
  expect(() => parseReportCsv('x'.repeat(900001))).toThrow();
});
