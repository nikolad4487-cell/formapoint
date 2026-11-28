import { describe, it, expect } from 'vitest';
import { validBirthday, zagrebToday } from '../src/lib/birthday';
import {
  promotionEmail,
  promotionText,
  promotionThemes,
  type PromotionEmail,
} from '../supabase/functions/_shared/promotion-email';
describe('puni datum rođenja', () => {
  it('provjerava prijestupnu godinu, nedostajuće podatke i budućnost', () => {
    expect(validBirthday(29, 2, 2000, '2026-11-28')).toBe(true);
    expect(validBirthday(29, 2, 2001, '2026-11-28')).toBe(false);
    expect(validBirthday(0, 2, 2000, '2026-11-28')).toBe(false);
    expect(validBirthday(31, 4, 2000, '2026-11-28')).toBe(false);
    expect(validBirthday(1, 12, 2026, '2026-11-28')).toBe(false);
    expect(validBirthday(28, 11, 2026, '2026-11-28')).toBe(true);
  });
  it('granica dana koristi hrvatsko vrijeme', () => {
    expect(zagrebToday(new Date('2026-11-30T23:00:00Z'))).toBe('2026-12-01');
  });
});
const job: PromotionEmail = {
  recipient_name: 'Ana',
  code: 'RODJENDAN-TEST',
  kind: 'percent',
  value: 15,
  starts_at: '2026-11-28T00:00:00Z',
  expires_at: '2026-12-28T00:00:00Z',
  subject: promotionThemes.birthday.subject,
  message: promotionThemes.birthday.message,
  image_url: 'https://example.invalid/birthday.png',
  occasion: 'birthday',
  birthday_age: 18,
};
it('naslov, poruka i HTML čestitaju navršeni rođendan', () => {
  const mail = promotionEmail(
    job,
    'https://www.formapoint.online',
    'https://example.invalid/odjava',
  );
  expect(mail.subject).toContain('Sretan 18. rođendan, Ana!');
  expect(mail.text).toContain('Sretan 18. rođendan, Ana!');
  expect(mail.html).toContain('Sretan 18. rođendan');
  expect(mail.text).toContain('RODJENDAN-TEST');
});
it('postojeći predlošci rade s godinama, a bez godine ne izmišljaju dob', () => {
  expect(promotionText('Sretan rođendan, {ime}!', job)).toBe('Sretan 18. rođendan, Ana!');
  expect(promotionText('{rodendan}, {ime}!', { ...job, birthday_age: null })).toBe(
    'Sretan rođendan, Ana!',
  );
  expect(promotionText('{rodendan}, {ime}!', { ...job, birthday_age: NaN })).toBe(
    'Sretan rođendan, Ana!',
  );
});
