import { zagrebToday } from '../lib/birthday';
export function BirthdayFields({
  day,
  month,
  year,
}: {
  day?: number | null;
  month?: number | null;
  year?: number | null;
}) {
  return (
    <div className="form-row birthday-fields">
      <label>
        Dan rođenja
        <select
          aria-label="Dan rođenja"
          name="birthday_day"
          autoComplete="bday-day"
          defaultValue={day || ''}
        >
          <option value="">Dan</option>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}.
            </option>
          ))}
        </select>
      </label>
      <label>
        Mjesec rođenja
        <select
          aria-label="Mjesec rođenja"
          name="birthday_month"
          autoComplete="bday-month"
          defaultValue={month || ''}
        >
          <option value="">Mjesec</option>
          {[
            'Siječanj',
            'Veljača',
            'Ožujak',
            'Travanj',
            'Svibanj',
            'Lipanj',
            'Srpanj',
            'Kolovoz',
            'Rujan',
            'Listopad',
            'Studeni',
            'Prosinac',
          ].map((name, i) => (
            <option key={i + 1} value={i + 1}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Godina rođenja
        <input
          name="birthday_year"
          type="number"
          inputMode="numeric"
          autoComplete="bday-year"
          min={1900}
          max={Number(zagrebToday().slice(0, 4))}
          defaultValue={year || ''}
          placeholder="npr. 2000"
        />
      </label>
    </div>
  );
}
