export function zagrebToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Zagreb',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function validBirthday(
  day: number,
  month: number,
  year: number,
  today = zagrebToday(),
): boolean {
  if (
    ![day, month, year].every(Number.isInteger) ||
    year < 1900 ||
    month < 1 ||
    month > 12 ||
    day < 1
  )
    return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day &&
    iso <= today
  );
}
