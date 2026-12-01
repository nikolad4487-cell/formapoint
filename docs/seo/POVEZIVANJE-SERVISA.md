# Ručni koraci za objavu i vanjske servise

## Aktivacija novih modula

1. Pričekajte uspješnu Vercel Production objavu novog commita iz main grane. Novu aplikaciju ili bazu ne treba stvarati.
2. Otvorite `https://www.formapoint.online/migracije/202612010027_seo_center.sql`, kopirajte cijeli sadržaj u **Supabase → SQL Editor** i pokrenite jednom. Nadogradnja pretpostavlja postojeću osnovnu administraciju (006), koju ova aplikacija već koristi. Čuva postojeće usluge, cijene, pakete, zakazane cijene za 2027., kupce i narudžbe. Dodaje samo SEO tablice i tri javna vodiča autora FormaPoint.
3. Prijavite se na **admin.formapoint.online → SEO & GEO centar**. Bez migracije ovaj dio prikazuje točnu uputu za nadogradnju, a postojeći katalog i kupnja nastavljaju raditi.
4. Pokrenite tehničku provjeru. Ona provjerava generirani HTML iz javnih podataka, ne izmišlja rezultate Googlea ili mjerenja Core Web Vitals.

## Google Search Console

Postojeća HTML potvrda `google009c75011ca535f8.html` ostaje u projektu. Ako je vlasništvo već potvrđeno, nije potrebno ponovno ga potvrđivati. Za novo Domain svojstvo upišite `formapoint.online` u Search Consoleu, a traženi TXT zapis prepišite točno u DNS kod upravitelja domene. Za URL-prefix svojstvo koristite `https://www.formapoint.online/`; može se koristiti HTML datoteka ili meta token koji se upisuje u SEO centar → Integracije.

- Pošaljite sitemap: `https://www.formapoint.online/sitemap.xml`.
- U URL Inspection provjerite početnu stranicu, aktivnu uslugu i jedan članak. Otvorite **Test live URL** i prikaz dohvaćenog HTML-a. Zatražite indeksiranje samo stvarno objavljenih stranica.
- Provjeravajte izvještaje Pages i Core Web Vitals. Otkrivena stranica u sitemapu nije isto što i indeksirana stranica.
- Izvezite Performance izvještaj kao CSV i uvezite u SEO centar → Uvoz izvještaja. Dokumentirajte vremenski raspon u bilješkama zapisa.
- Polje Search Console svojstvo pohranjuje konfiguraciju, ne daje OAuth ovlasti. Automatsko povlačenje privatnih podataka zahtijeva Google Cloud OAuth klijent, ovlaštenje računa i sigurno poslužiteljsko spremanje refresh tokena; ovo izdanje namjerno koristi stvarni ručni uvoz, bez lažnog statusa povezanosti.

## Bing Webmaster Tools i Copilot

Otvorite `https://www.bing.com/webmasters/`. Dodajte javnu web-lokaciju ili uvezite potvrđeno svojstvo iz Search Consolea. Ako se traži meta potvrda, sam token upišite u SEO centar → Integracije → Bing verifikacijski meta token. Pošaljite isti sitemap i provjerite URL Inspection / Site Scan. Izvezite stvarni CSV izvještaj i uvezite ga u centar uz oznaku Bing Webmaster Tools.

Bing indeksiranje ne jamči prikaz u Copilotu. Polje Bing adresa web-lokacije nije automatska autorizacija računa. API ključevi i OAuth tajne ne upisuju se u javne SEO postavke; u ovom izdanju koristi se potvrda vlasništva i uvoz stvarnih izvještaja.

## IndexNow

1. U terminalu generirajte ključ: `node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))"`.
2. U **Vercel → projekt FormaPoint → Settings → Environment Variables** dodajte `INDEXNOW_KEY` s dobivenom vrijednošću, za Production. Ovo **nije VITE\_ postavka**. Napravite Redeploy. Ključ je dokaz vlasništva koji protokol objavljuje javno; nije Supabase service role ili korisnička lozinka.
3. Otvorite `https://www.formapoint.online/KLJUČ.txt` zamijenivši KLJUČ točnom vrijednošću. Mora vratiti sam ključ kao tekst uz HTTP 200. Pogrešan ključ i administratorska domena vraćaju 404.
4. U SEO centru → Sitemap i IndexNow unesite promijenjene javne URL-ove i pošaljite obavijest. Privremene gostujuće poveznice, narudžbe i parametri računa ne smiju se slati.
5. Evidencija prikazuje stvarni HTTP rezultat i stanje pokušaja. HTTP 200 ili 202 znači prihvaćenu obavijest, ne indeksiranje. Slanje je ručno i evidentirano; nema nevidljivog periodičnog slanja ili obećanja da je Google podržan IndexNowom.

Endpoint `api.indexnow.org` mora biti dostupan iz Vercel funkcije. Za provjeru ključa IndexNow mora moći dohvatiti javnu .txt adresu kroz hosting/WAF. Integracija ne zahtijeva plaćenu pretplatu.

## Google Analytics

U Google Analyticsu kreirajte ili odaberite GA4 web stream za glavnu domenu. U postavkama web streama isključite **Enhanced measurement / Poboljšano mjerenje**, uključujući automatsko mjerenje promjena povijesti i interakcija; aplikacija sama šalje očišćene page_view događaje. Njegov Measurement ID oblika `G-...` unesite u SEO centar → Integracije. To nije API ključ ni OAuth token.

Skripta se ne učitava dok posjetitelj ne prihvati analitiku. Odbijanje je jednako dostupno kao prihvaćanje. Privola se može promijeniti gumbom Postavke analitike. Aplikacija ne šalje page_view za privatne putanje računa, narudžbi i administracije; upitni parametri i URL fragmenti uklanjaju se iz poslanih adresa, a referrer se postavlja na javnu početnu adresu. Isključivanje poboljšanog mjerenja važno je kako Googleova skripta ne bi samostalno dodavala druge događaje mimo tih pravila. Nakon odabira odbijanja isključuje se daljnje mjerenje i brišu dostupni GA kolačići. Ne mogu se povući podaci koji su već poslani uz raniju privolu. Za konfiguraciju GA4 obrade i svoju politiku privatnosti odgovoran je vlasnik računa. Bez ID-a nema skripte ni bannera za analitiku.

## Roboti i hosting

`robots.txt` dopušta javno pretraživanje za Googlebot, Bingbot, OAI-SearchBot, PerplexityBot i Claude-SearchBot, uz iste zabrane privatnih putanja. Zabrana `/admin/` ne blokira javnu kategoriju `/administracija` (ranije preširoko pravilo moglo je blokirati i tu kategoriju). Na administracijskoj poddomeni ostaje potpuna zabrana indeksiranja.

GPTBot, ClaudeBot i Google-Extended nisu iste kontrole kao navedeni pretraživački roboti. Ovo izdanje ne mijenja zasebnu poslovnu odluku o treniranju; postojeće wildcard dopuštenje ostaje. Provjerite službene izvore navedene u SEO centru prije izmjene politike. `llms.txt` je informativni dodatak, nije obavezan standard ni jamstvo indeksiranja.

U Vercelu provjerite Production Deployment Protection, Firewall/Bot Protection, preusmjeravanje na www, HTTPS i odgovore za robots.txt/sitemap.xml. Legitimnim robotima ne smiju se zahtijevati prijava, CAPTCHA ili izvršavanje JavaScripta. Nemojte isključiti cijelu zaštitu: koristite mogućnosti za provjerene robote i službene upute/IP podatke. Sama promjena User-Agent zaglavlja nije dokaz identiteta pravog robota.

## Vanjska provjera nakon objave

U okruženju koje ima pristup javnom internetu pokrenite:

```bash
git pull --ff-only
npm run audit:seo
```

Rezultat je `artifacts/seo-production-audit.json`, sa stvarnim HTTP statusima, naslovima, H1, canonicalom i JSON-LD za URL-ove iz sitemapa. Ako mreža blokira provjeru, izvještaj označava pogreške; ne prikazuje ih kao uspjeh. Za mobilne performanse koristite PageSpeed Insights, za stvarne podatke Search Console/CrUX, a za strukturirane podatke Schema Markup Validator i Google Rich Results Test. Organization/Service/BlogPosting/FAQPage sami po sebi ne jamče Google rich result.

## Ako je SQL 027 bio prekinut pri kopiranju

Ispravljena javna instalacija uključuje SQL izvor samo jednom; povijest migracije sprema kratku oznaku umjesto druge kopije cijele datoteke. Otvorite novu verziju datoteke na GitHubu, u SQL Editoru napravite novi upit i kopirajte cijeli sadržaj, uključujući završni `COMMIT;` i `SELECT ... AS rezultat;`. Nemojte dodavati novu verziju na kraj ranijeg prekinutog teksta.

Instalacija je transakcijska. Ponovno pokretanje potpune instalacije čuva postojeće članke i SEO postavke; djelomično postavljanje prijavljuje za provjeru i ne briše podatke. U izoliranom PostgreSQL-u provjereni su prva instalacija stvarne javne datoteke i ponavljanje nakon izmjena SEO pravila.
