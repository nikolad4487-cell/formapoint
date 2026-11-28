# Aircash i PayPal naplata

## Aktivacija nakon objave koda

1. U Supabase SQL Editoru pokreni cijelu [nadogradnju 022](../public/migracije/202611280022_aircash_paypal.sql), nakon 020. Kompatibilna je i s naknadnom nadogradnjom paketa 021. Skripta čuva postojeće metode, učitane ikone, narudžbe i uplate. Postojeći prilagođeni PayPal zapis povezuje sa Stripe adapterom uz zadržavanje ID-ja i ikone. PayPal se uključuje na temelju vlasnikove potvrde da je račun povezan u Stripeu. Aircash ostaje isključen dok nisu uneseni podaci.
2. U Codespaces terminalu ažuriraj kod i objavi funkcije:

   ```bash
   git pull --ff-only
   npm run deploy:stripe
   npm run deploy:ai
   ```

   Ako CLI zatraži prijavu, pokreni `npx supabase login`, završi prijavu, pa ponovi objavu. GitHub/Vercel objava sama ne objavljuje Supabase funkcije.

3. Nakon što Vercel objava dobije status Ready, otvori Administracija → Postavke → Uplate i pravila.
4. U **Podaci za Aircash uplatu** unesi primatelja, Aircash broj telefona i upute. Klikni **Spremi Aircash podatke**, pa uz Aircash karticu klikni **Prikaži kupcima**. Spremanje čuva IBAN podatke kao zasebne postavke.
5. Zadani Aircash logo je originalni JPG iz priloženog ZIP-a, spremljen u `public/payment-icons/aircash.jpg`. Prikazuje se u administraciji, košarici i javnom popisu metoda kad nema vlastite ikone. Za zamjenu koristi **Učitaj ikonu Aircash**; učitana ikona ima prednost, a njezino uklanjanje vraća zadani logo. Nije potrebna nova SQL nadogradnja samo zbog logotipa.

## Aircash

Ovo je ručna uplata prema spremljenim podacima, poput IBAN uplate. Nije Aircashova automatska Merchant API naplata. Kupac dobiva primatelja, telefon, iznos, broj narudžbe i upute nakon potvrde narudžbe. Upute su snimljene uz narudžbu: kasnija izmjena postavki ih ne prepisuje.

Jednokratno plaćanje podržano je za sve dostupne artikle. Model 50/50 pojavljuje se samo kad cijela košarica zadovoljava postojeće uvjete. Administrator nakon provjere stvarno primljene Aircash transakcije klikne **Evidentiraj primljenu Aircash uplatu**, unosi iznos i jedinstvenu referencu transakcije. Za potvrdu mora odgovarati cijeli iznos trenutačne uplate. Kupac ne može sam potvrditi uplatu. Ponovljena potvrda iste reference ne povećava iznos dvaput.

Kod 50/50 prva potvrda pokreće rad. Završne datoteke otključavaju se nakon potvrde druge uplate; postojeći rok i pravila pregleda ostaju isti. Isključivanje ili uklanjanje Aircash metode onemogućuje je za nove narudžbe, a već spremljene upute i uplate ostaju sačuvane. Eventualni povrat ručne uplate dogovara se i izvršava kroz Aircash, bez Stripe povrata.

## PayPal preko Stripe Checkouta

Vlasnik je potvrdio da je PayPal račun povezan sa Stripeom. Provjera u Stripeu nalazi se pod **Settings → Payment methods → PayPal**. Treba biti uključen u odgovarajućem Stripe okruženju (testnom odnosno produkcijskom). Ako Stripe navodi da račun ili metoda nisu podržani, PayPal u aplikaciji treba ostati isključen dok se to ne riješi.

Aplikacija za PayPal šalje Stripeu `payment_method_types: ['paypal']`, bez zamjene kartičnom naplatom. Metoda podržava jednokratno plaćanje; ne nudi se za 50/50. Vlasnik ne mora unositi PayPal lozinku ili API tajne u aplikaciju. Zadržavaju se postojeći Stripe ključevi, webhook i `STRIPE_LIVE_ENABLED` postavka. Posebni ručni PayPal podaci za primatelja nisu dio ove naplate.

Uplatu potvrđuje postojeći potpisani Stripe webhook nakon stvarnog uspješnog plaćanja. Sam povratak kupca na stranicu ne označava narudžbu plaćenom. Zaštita od ponovljene obrade, točan iznos, valuta EUR, pripadnost narudžbe i postojeći zaključani checkout pokušaji ostaju na poslužitelju.

Nova funkcija koristi privatni RPC `reserve_checkout_payment`. Stari `reserve_payment` nastavlja raditi za kartice, ali odbija PayPal narudžbu. Tako instalacija SQL-a prije objave Edge funkcije neće naplatiti PayPal narudžbu karticom. Dok nova funkcija nije objavljena, PayPal naplata neće se otvoriti; narudžba ostaje dostupna za ponovni pokušaj.

POPUST10 i svi kuponi ograničeni na jednokratnu karticu ostaju isključivo za `card/full`; ne vrijede za Aircash i PayPal. U aplikaciji i na poslužitelju vrijedi isto pravilo.

## Provjere

`npm run db:test` provjerava dostupnost metoda, prava potvrde, snimku uputa, stvarne iznose, 50/50, idempotentne potvrde, zaštitu od zamjene metode i privatni Stripe pokušaj naplate. Edge test provjerava da PayPal šalje PayPal metodu i da jednostruka uplata ima točan naziv. Browser testovi provjeravaju košaricu, ručnu potvrdu i odvojeno spremanje IBAN/Aircash podataka na računalu i mobitelu. Testovi koriste izoliranu bazu i zamjene pružatelja; nisu izvršene stvarne uplate.
