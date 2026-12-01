# FormaPoint — SEO, GEO, AEO i tehnička nadogradnja

Datum: 1. prosinca 2026. Ovo je izvještaj o implementaciji i provjerama, a ne obećanje organskog rangiranja ili AI preporuka. Početna analiza: [ANALIZA-2026-12-01.md](ANALIZA-2026-12-01.md). Koraci za aktivaciju: [POVEZIVANJE-SERVISA.md](POVEZIVANJE-SERVISA.md).

## Sažetak po fazama

| Faza              | Izvršeno                                                                                                                                                                                                           | Granice / preostalo                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. Analiza        | Pregled React/Vite/Router, Vercel HTML funkcije, javnog Supabase izvora, metapodataka i indeksiranja. Baznih 10 SEO testova prolazilo je prije izmjena.                                                            | Produkcijska HTTP provjera i dohvat službene dokumentacije blokirani su mrežnim pravilima ovog okruženja.                                                                            |
| 2. Renderiranje   | Zadržan postojeći Vercel HTML renderer, proširen za blog, recenzije i SEO pravila. Novi javni moduli koriste isti sadržaj u izvornom HTML-u i Reactu.                                                              | Kupnja i privatni radni prostor i dalje trebaju JavaScript. Javnom tekstu i metapodacima nije potreban JS.                                                                           |
| 3. Tehnički SEO   | Uređivanje naslova/opisa/noindexa/canonicala, OG i Twitter slika, stvarni 301/308, 404, sitemap s objavljenim člancima i stvarnim lastmod datumima, robots, HR jezik.                                              | Canonical i indeksabilnost mogu se namjerno promijeniti administratorovim pravilom. Automatski sadržaj ima dijagnostiku ponovljenih naslova.                                         |
| 4. GEO/AEO        | Jasni odgovori i postupak naručivanja, namjena usluge, povezane usluge i izvorne uredničke upute. Pretraživački roboti navedeni u robots.txt; treniranje je dokumentirano odvojeno. Dopunski llms.txt.             | Treba provjeriti aktualnu službenu dokumentaciju, WAF i pristup autentičnih robota izvana. llms.txt ne jamči indeksiranje.                                                           |
| 5. JSON-LD        | Organization, WebSite, WebPage, Service, Offer, OfferCatalog, BreadcrumbList, BlogPosting (podvrsta Article), FAQPage gdje je vidljiv odgovarajući FAQ. Vrijednosti se izvode iz javnog sadržaja.                  | Nema lažnih zvjezdica, AggregateRating, referenci ili jamstva Google rich rezultata. U centru se može isključiti schema ili FAQ schema, bez slobodnog dodavanja izmišljenih tvrdnji. |
| 6. Usluge         | Svih 13 zatečenih aktivnih artikala zadržava zasebnu kategorijsku stranicu, aktualne cijene/pakete i postojeće rokove. Dodana namjena, postupak naručivanja, odgovori s aktualnom cijenom/rokom i povezane usluge. | Zasebna poslovna prezentacija nije izmišljena kao novi artikal; upit se može dogovoriti prema stvarno dostupnoj PowerPoint usluzi.                                                   |
| 7. Sadržaj        | Zadržane i dopunjene postojeće javne stranice, blog i provjerene recenzije; tri izvorna praktična vodiča. Portfolio zadržava provjeru prava i sigurnosti datoteka.                                                 | Prazne recenzije/portfolio nisu popunjeni fikcijom i ostaju noindex dok nema odgovarajućeg javnog sadržaja.                                                                          |
| 8. Administracija | Modularni /admin/seo na administracijskoj poddomeni: SEO pravila, blog, recenzije, preusmjeravanja, konfiguracija integracija, sitemap/IndexNow, CSV izvještaji, GEO testovi, konkurencija, rezultati i povijest.  | Search Console/Bing koriste stvarnu potvrdu vlasništva i ručni uvoz. Privatni OAuth pristup nije glumljen ni aktiviran bez autorizacije.                                             |
| 9. Provjera       | HTML bez JS-a i s JS-om, desktop i mobilni prikaz, RLS i privatnost, migracija u izoliranoj bazi, izračuni i naplata, košarica, gost, paketi, pregled/isporuka rada i admin prijava.                               | Potrebne su stvarna produkcijska provjera nakon objave, Rich Results/Schema Validator i PageSpeed/CrUX provjera.                                                                     |

## Konkretne promjene

- Cijene, kuponi, zakazane promjene za 1. 1. 2027., narudžbe i obrada plaćanja nisu izmijenjeni. Cijene u HTML-u i Offer podacima dolaze iz istog aktivnog kataloga i paketa.
- Ispravljeno je preširoko robots pravilo `/admin`, koje je moglo blokirati i javnu kategoriju `/administracija`. Privatni segmenti i administracijska poddomena i dalje su isključeni iz indeksiranja; stvarna zaštita ostaje Auth/RLS/poslužiteljske provjere.
- SEO pravila ne stvaraju nove stranice. Canonical prema nepostojećem odredištu ne primjenjuje se; administracijski unos provjerava postojeće indeksabilne adrese. Povučene objave vraćaju 404, a noindex i preusmjerene adrese izostavljaju se iz sitemapa.
- Vanjska preusmjeravanja, privatna odredišta i ciklusi nisu dopušteni. Standardno trajno preusmjeravanje ima status 301; podržan je i 308. Javna apex domena vodi na postojeći canonical www, uz uvjet da Vercel domena nije konfigurirana u suprotnom smjeru.
- Urednički format namjerno podržava običan tekst, H2/H3 i popise. Sirovi HTML se ne izvršava. JSON u HTML-u se sigurno kodira. Naslovne slike zahtijevaju ALT i imaju zadane dimenzije; dodana je stvarna FormaPoint slika za dijeljenje 1200 × 630.
- Novi javni blog vodiči: priprema Word dokumenta, priprema PowerPoint materijala te dogovor online administracije/e-pošte. Autor je stvarna platforma FormaPoint (Organization); nisu navedeni izmišljeni osobni autori, certifikati ili rezultati.
- Recenzije se objavljuju samo ako administrator potvrdi provjeru izvora i dopuštenje objave. Nisu dodane probne recenzije u produkcijski sadržaj.

## Vanjski servisi i stvarnost rezultata

IndexNow je poslužiteljski integriran s javnom datotekom potvrde i provjerom administratora. Svako slanje najprije se evidentira, potom se bilježi stvarni HTTP rezultat. Privatne, vanjske i kodirane privatne URL adrese odbijaju se. 200/202 znači prihvaćenu obavijest, ne indeksiranje. Slanje se pokreće iz administracije; nema pozadinskog periodičnog slanja koje bi bilo pogrešno predstavljeno kao aktivno.

Google/Bing meta potvrde i Google Analytics Measurement ID uređuju se u centru. Google Search Console i Bing imaju poveznice i uvoz stvarnih CSV izvještaja. Nema izmišljenih klikova, impresija, pozicija, prihoda ili statusa povezanosti. Izvezeni CSV ostaje privatan; GEO i konkurentska evidencija pohranjuje stvarni upit, odgovor, datum i izvor. Rezultat pokrenute tehničke provjere sprema se u privatnu povijest optimizacije.

Google Analytics se učitava samo nakon izričitog prihvaćanja analitike. Odbijanje je dostupno odmah. Aplikacija sama ne šalje privatne stranice, parametre URL-a i fragmente u page_view. Prije aktivacije treba isključiti GA4 Enhanced measurement kako Googleova skripta ne bi samostalno dodavala automatske događaje izvan tog ručnog praćenja. Bez konfiguriranog ID-a nema GA skripte. Povlačenje privole zaustavlja daljnje mjerenje i briše dostupne GA kolačiće; ne briše podatke ranije poslane Googleu. Pravila obrade na GA računu treba uskladiti u vlastitim postavkama i politici privatnosti.

## Performanse

Administracijski moduli učitavaju se odgođeno. PDF engine, ranije spojen u zajednički vendor paket, izdvojen je za učitavanje pri korištenju pregleda rada. Na usporedivim lokalnim buildovima tijekom ove nadogradnje vendor paket smanjen je s 840,63 kB (gzip 257,28 kB) na 424,94 kB (gzip 133,74 kB). Izdvojeni PDF paket iznosi 414,76 kB i nije potreban za početni javni prikaz. To je mjerenje veličine builda, ne izmišljeni Lighthouse rezultat ili dokaz prolaznog LCP/INP/CLS u stvarnom prometu.

Nisu uvedeni agresivan HTML cache ili zastarjele kopije cijena. Vercel HTML funkcija čita aktualni javni katalog, a ne privatni administratorski prikaz. Neovisni javni upiti su paralelni. Rast količine uredničkog sadržaja i vrijeme odgovora baze treba pratiti u Vercelu; javna projekcija ima sigurnosne granice broja zapisa i veličine sadržaja.

## Testovi i dokaz

- `npm run build`: uspješna TypeScript provjera, provjera javne konfiguracije i produkcijski build.
- `npm test`: 70 prolaznih jediničnih testova, uključujući valute, kupone, pakete, datume i stvarni CSV uvoz.
- `npm run test:seo`: 24 prolazne provjere izvornog HTML-a, cijena, canonicala, 404, preusmjeravanja, bloga, XSS zaštite i IndexNow autorizacije/odgovora.
- `npm run db:test`: prolaz u izoliranom PostgreSQL 17, uključujući postojeće transakcijske/financijske provjere te nove provjere RLS-a, nacrta, recenzija, privatnih izvještaja, canonicala i ciklusa preusmjeravanja.
- `npm run test:edge`: 16 prolaznih skupina s 59 koraka, uključujući postojeću naplatu, webhookove i zaštitu datoteka. Nisu izvršene stvarne kartične naplate.
- Browser regresija: 113 prolaznih provjera i jedan namjerno preskočen desktop primjer testa koji vrijedi samo za mobilni izbornik. Obuhvaćene su košarica, gostujuća kupnja, paketi, naplata, predaja/pregled rada, administracija, nove SEO funkcije i javne stranice.
- Izgrađena aplikacija + stvarni javni HTML handler: provjera na 1440 px i 390 px, svaki s uključenim i isključenim JavaScriptom. Provjereni su sadržaj, cijene/paketi, blog, canonical, JSON-LD, noindex, 404 i preview zaštita.

Testni korisnici, recenzije i izvještaji postoje samo u izoliranim fixtureima/testnoj bazi. Produkcijska baza ovom nadogradnjom nije dobila probne narudžbe ili lažne rezultate.

## Što vlasnik još mora učiniti

1. Pričekati Production objavu GitHub izmjena i jednom pokrenuti javnu SQL nadogradnju **027** u Supabase SQL Editoru. Za ove SEO promjene nije potrebno ponovno objavljivati postojeće Stripe ili druge Edge funkcije.
2. Otvoriti administraciju → SEO & GEO centar, pregledati tri vodiča i dopuniti sadržaj stvarnim primjerima uz dopuštenje. Po potrebi prilagoditi SEO naslove/opise, bez pretjeranog ponavljanja ključnih riječi.
3. U Search Consoleu i Bingu provjeriti vlasništvo, poslati sitemap i napraviti live URL provjeru usluge/članka. Postojeća Google HTML potvrda ostaje sačuvana.
4. Po želji postaviti IndexNow ključ u Vercelu i Measurement ID u centru. Aktivacija tih servisa zahtijeva vlasnikovu konfiguraciju; nisu prikazani kao već povezani.
5. Izvan mrežnog ograničenja ovog okruženja pokrenuti `npm run audit:seo`. U Vercelu provjeriti WAF/Deployment Protection, HTTPS i pristup provjerenih robota. Provjeriti aktualne službene izvore navedene u centru; njihov sadržaj nije mogao biti neovisno potvrđen u ovom okruženju.
6. Pokrenuti Rich Results Test/Schema Validator i PageSpeed Insights; naknadno pratiti stvarne Search Console/CrUX podatke. Popunjen sitemap, validna schema ili IndexNow obavijest nisu jamstvo indeksiranja ili preporuke u AI odgovoru.

Detaljne upute, adrese i mjesta unosa nalaze se u [POVEZIVANJE-SERVISA.md](POVEZIVANJE-SERVISA.md).
