export function parseReportCsv(text: string) {
  if (text.length > 900000) throw new Error('CSV izvještaj mora biti manji od 900 kB.');
  const delimiter = text.split('\n')[0].includes(';') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === delimiter && !quoted) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' && !quoted) {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (quoted) throw new Error('CSV ima nezatvorene navodnike.');
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  if (rows.length < 2) throw new Error('Izvještaj treba zaglavlje i barem jedan redak.');
  const result = { columns: rows[0], rows: rows.slice(1).filter((row) => row.some(Boolean)) };
  if (JSON.stringify(result).length > 950000)
    throw new Error(
      'Izvještaj ima previše podataka. Izvezite kraće razdoblje ili manji broj redaka.',
    );
  return result;
}
