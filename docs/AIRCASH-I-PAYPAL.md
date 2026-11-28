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

## Aircash IBAN i barkod — nadogradnja 023

U Supabase SQL Editoru jednom pokrenuti cijelu [nadogradnju 023](../public/migracije/202611280023_aircash_bank_barcode.sql), nakon 022. Skripta se može ponoviti. Za ovu nadogradnju nije potrebna nova objava Edge funkcija niti novi ključevi. Prikaz i raspored postavki dolaze automatskom Vercel objavom.

U **Postavke → Uplate i pravila → Podaci za Aircash uplatu** dostupni su Aircash IBAN, model (npr. HR00), obavezni poziv na broj i zasebni primatelj IBAN uplate ako se razlikuje od postojećeg primatelja. Podatke prepisati iz Aircash aplikacije. Uključeni Aircash može raditi preko telefona ili preko potpunih IBAN podataka; telefon nije obavezan ako je bankovna alternativa ispravno postavljena. Obični IBAN način plaćanja ima svoje neovisne postavke.

Uz IBAN su model i poziv na broj obavezni. To provjeravaju obrazac i baza, uključujući kontrolni broj IBAN-a. Kupcu se prikazuje istaknuta napomena: **Poziv na broj je OBAVEZAN. Ako nema zasebnog polja za poziv na broj, upišite ga u opis plaćanja.** Opis plaćanja prikazuje nazive naručenih usluga i paketa. Poziv na broj prikazuje se zasebno, uz napomenu da ga treba dodati opisu ako banka nema zasebno polje.

Slika barkoda učitava se iz PNG/JPG/WebP datoteke do 5 MB. Izvorni bajtovi ostaju nepromijenjeni: slika se ne smanjuje i ne prolazi pretvorbu ikona. Učitati barkod s podacima primatelja bez fiksnog iznosa, jer jednokratno i 50/50 plaćanje imaju zasebne iznose. Pregledati sliku te kliknuti **Spremi Aircash podatke**. Gumb čeka završetak učitavanja. Sam prijenos slike ne sprema cijeli obrazac u bazu.

Barkod se pohranjuje u privatni bucket `payment-barcodes`. Administrator vidi pregled u postavkama; kupac dobiva kratkotrajnu potpisanu poveznicu samo za sliku koja je spremljena uz njegovu narudžbu. Drugi kupci nemaju pristup datoteci. Kupac može otvoriti izvornu sliku u punoj veličini te prije uplate provjeriti IBAN, referencu i iznos trenutačne uplate.

Nova narudžba snima IBAN, model, referencu, bankovnog primatelja i putanju slike. Promjena postavki ili uklanjanje barkoda iz njih ne mijenja postojeće narudžbe i ne briše njihove slike. Postojeće narudžbe s telefonskim uputama zadržavaju izvorne upute. Plaćanje i dalje potvrđuje administrator nakon stvarnog primitka transakcije; prikaz ili skeniranje barkoda ne potvrđuje uplatu.

Raspored postavki grupira IBAN i Aircash podatke u lijevi stupac, a pravila i metode u desni. Obrasci se poravnavaju pri vrhu i ne rastežu na visinu susjednog stupca, čime se uklanjaju veliki prazni razmaci između polja.

## Automatski iznos i opis plaćanja

Za valjan hrvatski IBAN aplikacija generira HUB3/PDF417 barkod s točnim iznosom trenutačne uplate: cijeli iznos ili prva/druga uplata kod 50/50. Barkod preuzima primatelja, IBAN, model i poziv na broj iz spremljene narudžbe. Obični IBAN bez modela i reference koristi HR99. Prikaz je širok najviše 320 px, prilagođava se mobitelu i zadržava bijeli rub; preuzimanje daje izvornu PNG datoteku.

Opis koristi spremljene nazive usluga, paketa i količine. Napomena „(Dodaj poziv na broj ako nemaš posebno polje za njega)” prikazuje se odvojeno od podatka koji se kodira. Bankovni standard dopušta do 35 UTF-8 bajtova opisa, pa barkod može sadržavati kraći naziv, dok stranica prikazuje puni opis. Poziv na broj nikada se ne skraćuje: ako ne stane u dopuštena 22 znaka ili podaci nisu podržani, prikazuju se ručne upute.

Ranije učitana slika ostaje dostupna kao pričuvna. Njezin iznos ne mijenja se automatski, što je jasno označeno. Skeniranje i dalje ne potvrđuje uplatu; potrebno je provjeriti stvarni primitak.

Za naziv usluge u novim kartičnim/PayPal Stripe naplatama nakon ažuriranja koda pokrenuti `npm run deploy:stripe`. Postojeće otvorene Stripe sesije zadržavaju svoje podatke. Nova SQL nadogradnja za ovaj prikaz nije potrebna (za Aircash IBAN i privatne slike potrebna je ranija 023).
