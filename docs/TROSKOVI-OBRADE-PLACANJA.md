# Troškovi obrade plaćanja

Ovo nadograđuje postojeći FormaPoint, Stripe Checkout i njegov potpisani webhook. Cijene usluga, paketi i zakazani cjenik za 1. 1. 2027. ostaju nepromijenjeni.

## Aktivacija

1. U Supabase SQL Editoru pokrenuti cijelu [nadogradnju 025](../public/migracije/202611280025_payment_processing.sql), nakon 024. Skripta je ponovljiva i ne prepisuje spremljene postavke. Početni obračun uključen je uz 1,5 % i 0,25 € po transakciji. Ne treba ponovno pokretati početnu shemu ni prethodne migracije.
2. U Codespaces terminalu pokrenuti:

   ```bash
   git pull --ff-only
   npm run deploy:stripe
   npm run deploy:ai
   ```

   Ako CLI traži prijavu, prvo `npx supabase login`. Vercel automatski preuzima korisničko sučelje, a Supabase SQL i funkcije objavljuju se navedenim koracima. Novi ključevi nisu potrebni. Ažurirani Checkout radi i sa starom shemom; postojeće otvorene sesije ponovno se koriste bez promjene dogovorenih iznosa.

3. Otvoriti **Administracija → Postavke → Uplate i pravila → Troškovi obrade plaćanja**. Moguće je uključiti/isključiti obračun, promijeniti postotak (dvije decimale) i fiksni iznos u eurima te provjeriti primjer izračunat na poslužitelju.

Dok 025 nije primijenjen, obračun ostaje dosadašnji, a administracija prikazuje poveznicu na nadogradnju. Nakon 025 košarica dobiva sve planove naplate od poslužitelja. Stari prikaz nakon uvođenja obračuna online naplate traži osvježavanje umjesto stvaranja narudžbe s neprikazanim dodatkom. Pri potvrdi novi prikaz šalje očekivani ukupni iznos; baza ga ponovno izračunava i odbija promijenjene iznose umjesto neprimjetne naplate po novim uvjetima.

## Izračun i prikaz

Najprije se primjenjuje popust na vrijednost usluga. Za Stripe metode (kartice, omogućeni Apple Pay/Google Pay i PayPal) koristi se `(osnovica + fiksni trošak) / (1 − postotak / 100)`. Iznosi su integer centi, postotak integer bazni bodovi, a konačno zaokruživanje koristi PostgreSQL numeric. Provjerava se da bruto minus standardna naknada, zaokružena na cent, ostavlja barem osnovicu. Zato primjer od 30 € daje 30,71 €, a ne nepotrebnih 30,72 €.

- Jednokratno 30 €: osnovica 30,00 €, trošak 0,71 €, ukupno 30,71 €.
- Model 50/50 za 30 €: osnovice 15,00 € + 15,00 €, bruto uplate 15,48 € + 15,48 €, ukupni trošak 0,96 €.
- Kupon 10 % za 30 €: osnovica nakon popusta 27,00 €, trošak 0,66 €, ukupno 27,66 €.
- IBAN/Aircash: bez ovog dodatka, ukupno 30,00 € odnosno izvorne polovice. Eventualne naknade samog pružatelja ili banke nisu predmet ovog obračuna.

Kod neparnih centi prva osnovica dobiva višak jednog centa; svaka naknada računa se na svoju osnovicu. Naknada se ne primjenjuje na drugu već uvećanu naknadu. Promjena metode bira nov gotov plan iz baze, a naknadna promjena na neplaćenoj narudžbi ažurira i ukupni iznos i rate. Pokrenuti pokušaj naplate zaključava tu promjenu.

## Podaci i ovlasti

`payment_processing_settings` čuva konfiguraciju uz RLS samo za administratore. Uređivanje ide kroz administratorski RPC s validacijom i audit zapisom; kupac ne može promijeniti postotak ili iznose.

Nove narudžbe snimaju `processing_policy`, `base_total_cents`, `processing_fee_cents` i bruto `total_cents`. Rate i pokušaji naplate snimaju svoje osnovice i dodatke. Postojeće narudžbe imaju praznu snimku pravila pa nastavljaju po dosadašnjim iznosima, uključujući postojeće Stripe pokušaje. Prihvaćanje nove individualne ponude računa rate prema spremljenim pravilima nove narudžbe; stare ponude ostaju bez novog dodatka.

Stripe Checkout prima odvojene stavke za uslugu i trošak obrade, čiji zbroj mora odgovarati rezerviranoj bruto uplati. Iznosi iz tijela korisničkog HTTP zahtjeva ne određuju cijenu. Idempotentni pokušaji, vlasništvo, valuta i postojeći potpisani webhook ostaju na snazi. Kod 50/50 konačno preuzimanje ovisi o plaćenoj ukupnoj bruto cijeni, pa plaćanje samo prve rate ne otključava rad.

`payments.processing_fee_cents` je dodatak kupcu, a postojeći `payments.fee_cents` stvarna Stripe naknada iz balance transaction zapisa. To su odvojeni podaci. Administratorski pregled transakcija i CSV prikazuju osnovicu, dodatak kupcu, bruto naplatu, povrat, stvarnu naknadu i neto nakon naknade/povrata. Ako stvarna naknada nije dostupna, neto se ne izmišlja. Vrsta kartice i uvjeti pružatelja mogu dati stvarnu naknadu drukčiju od konfigurirane procjene; postavke ne obećavaju identičan neto za svaku moguću Stripe metodu.

POPUST10 zadržava ograničenje prve narudžbe i jednokratne kartice; novi obračun ga ne proširuje na 50/50, IBAN ili Aircash.

## Provjere

PostgreSQL integracijski testovi provjeravaju postotke/zaokruživanje, neparne polovice, kupone, serversku potvrdu iznosa, prava pristupa, nepromijenjene stare narudžbe, snimke pravila, zamjenu načina plaćanja, nepromijenjen cjenik, rezervacije, idempotenciju, webhook iznose, otključavanje nakon druge uplate i povrate. Edge test provjerava stvarno tijelo poziva Stripeu s dvije stavke i odbijanje neusklađenog plana. Browser testovi pokrivaju iznose pri promjeni metoda i modela, kupon, potvrdu i postavke na računalu i mobitelu. Testovi ne stvaraju stvarne naplate niti šalju poruke kupcima.
