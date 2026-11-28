# Rok druge uplate i dostupnost rada

Za 50/50 ugovoreni rok je zadano 14 kalendarskih dana od predaje gotovog rada na pregled na FormaPointu. Ne računa se od naručivanja, prve uplate, željenog roka izrade niti od preuzimanja završnog izvornika. Dan predaje ne broji se kao prvi dan roka. Dospijeće vrijedi do kraja posljednjeg dana, u vremenu Europe/Zagreb.

Ako zadnji dan pada u subotu, nedjelju ili hrvatski blagdan, pomiče se na prvi sljedeći radni dan. Kalendar obuhvaća stalne hrvatske blagdane, Uskrsni ponedjeljak i Tijelovo, uključujući promjenu godine i ljetnog računanja vremena.

- Predaja 30.11.2026. → 14 kalendarskih dana → ponedjeljak 14.12.2026. Tu nije potreban dodatni pomak.
- Predaja 29.11.2026. → nedjelja 13.12.2026. → pomak na ponedjeljak 14.12.2026.
- Predaja 11.12.2026. → Božić 25.12.2026. → nakon blagdana i vikenda, ponedjeljak 28.12.2026.

## Kako sada funkcionira predaja i preuzimanje

1. Kupac prvo plati jednokratni iznos ili prvu polovicu prema odabranom modelu.
2. Administrator objavljuje završni izvornik i zasebne slike pregleda s vodenim žigom. Za Word/Excel/PowerPoint treba zaseban PDF ili slika za pripremu pregleda. Izvornik se ne pretvara u javno dostupan PDF za pregled.
3. Objavom završnog rada kod nepodmirenog 50/50 modela aplikacija prelazi na čekanje druge uplate. Tada se bilježi prva predaja i izračunava datum dospijeća prema broju dana spremljenom uz narudžbu.
4. Kupac može pregledati odobrene slike s vodenim žigom. Završni izvornik ne dobiva poveznicu za preuzimanje dok sustav ne potvrdi cijeli dogovoreni bruto iznos. Stripe uplatu potvrđuje potpisani webhook; IBAN/Aircash administrator nakon provjere stvarno primljenog novca.
5. Završna datoteka mora proći i sigurnosnu provjeru. Administrator može pristupiti provjerenom izvorniku radi rada i kontrole. Provjera plaćanja provodi se na poslužitelju, pa promjena gumba u pregledniku ne zaobilazi zaključavanje.
6. Istek roka ne otključava rad, ne potvrđuje uplatu i ne otkazuje automatski narudžbu. Dodatna verzija rada i ponovno postavljanje istog statusa ne pokreću rok iznova.

Zaključan je završni izvornik. Pregled je zasebna slika s vodenim žigom, a ne obećanje da sadržaj prikazan na zaslonu nije moguće snimiti. Postojeći datumi dospijeća ostaju sačuvani, kao i ranije ugovoreni broj dana.

## Aktivacija

U Supabase SQL Editoru pokrenuti cijelu [nadogradnju 026](../public/migracije/202611280026_final_payment_deadline.sql), nakon 025. Može se ponoviti. Ne mijenja datume već dospjelih/objavljenih narudžbi niti otključavanje datoteka. Postavka broja dana za nove narudžbe ostaje u **Postavke → Uplate i pravila**; trenutačno je 14.

Za novi tekst AI asistenta i obnovu isteklog Stripe pokušaja u Codespaces pokrenuti:

```bash
git pull --ff-only
npm run deploy:stripe
npm run deploy:ai
```

Ako CLI traži prijavu: `npx supabase login`. Frontend preuzima Vercel objava. Nova logika samog zaključavanja datoteka ne zahtijeva objavu funkcije `download` jer se njezina sigurnosna pravila ne mijenjaju.

## Razlikovanje računa pri naplati

Narudžbu može platiti njezin vlasnik, uključujući izvornu gostujuću sesiju. Administratorsko pravo pregleda svih narudžbi ne daje automatski pravo pokretanja naplate iz tuđeg korisničkog konteksta. Prijava u postojeći drugi račun sama ne prenosi gostujuću narudžbu. Sučelje sada prikazuje tu razliku, a poslužitelj vraća jasnu poslovnu poruku. Povezivanje gostujuće narudžbe sa sadašnjim računom izvršava se samo nakon izričitog zahtjeva i provjere, uz audit zapis; ne povezuje se automatski prema neprovjerenoj kontaktnoj adresi gosta.

Isteklu Stripe sesiju poslužitelj može zamijeniti novim pokušajem tek nakon što Stripe potvrdi da je istekla i nije plaćena. Plaćena ili još obrađivana sesija ne stvara novu naplatu.

## Izričita provizija na staroj probnoj narudžbi

Stare narudžbe inače čuvaju izvornu cijenu. Za posebnu, izričito potvrđenu probu administrator koji je i vlasnik neplaćene narudžbe može u korisničkom prikazu odabrati **Primijeni aktualni trošak obrade**. Pregled najprije pokazuje novi poslužiteljski izračun.

Postupak odbija djelomično plaćene, refundirane i već obrađene narudžbe. Otvorenu staru Stripe sesiju mora najprije zatvoriti i provjeriti da nije plaćena. Tek zatim jednom transakcijom ažurira osnovicu, dodatak, ukupnu cijenu i pripadajuće rate, uz audit zapis. Ako drugi zahtjev u međuvremenu rezervira naplatu, baza odbija promjenu. Ponovljeni poziv ne dodaje naknadu dvaput.

Ova opcija koristi postojeću shemu 025 i novu objavu `checkout` funkcije, bez promjene cijena drugih narudžbi. Ne treba čekati 026 za samo usvajanje provizije; 026 je potrebna za novi kalendarski izračun roka druge uplate. Primjer za izričito odabranu staru probu: osnovica 30,00 €, obrada 0,71 €, ukupno 30,71 €.

### Promjena načina plaćanja nakon otvaranja Stripea

Zatvaranje Stripe kartice u pregledniku samo po sebi ne zatvara sesiju naplate na Stripeu. Pri odabiru drugog načina plaćanja aplikacija sada poziva `checkout` s radnjom `change_payment_method`: provjerava vlasnika, model, kupon i dostupnost metode, zatvara otvorene neplaćene Stripe sesije te tek zatim poziva postojeći zaključani `choose_order_payment` kao prijavljeni korisnik. Ne stvara novu naplatu i ne zahtijeva čekanje webhooka za istek. Plaćene sesije i uplate u obradi blokiraju promjenu. Nepovezani pokušaji naplate ne poništavaju se naslijepo. Prelazak na IBAN/Aircash uklanja trošak obrade u skladu sa spremljenom politikom narudžbe; povratak na karticu ponovno izračunava trošak bez udvostručavanja.

Za aktivaciju ovog ispravka potrebno je povući najnoviji kod i pokrenuti `npm run deploy:stripe`. Nova SQL migracija za samu promjenu načina plaćanja nije potrebna.
