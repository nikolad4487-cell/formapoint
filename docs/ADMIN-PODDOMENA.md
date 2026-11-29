# FormaPoint administracija na poddomeni

Pripremljena adresa: **https://admin.formapoint.online**. Koristi se isti Vercel projekt i ista Supabase baza. Nema kopiranja korisnika, artikala ili narudžbi.

## Kako radi

- Glavna domena i `www` zadržavaju javnu stranicu, kupnju i korisnički prostor `/app`. „Moj račun” vodi u korisnički prostor i za administratore.
- Na administratorskoj poddomeni početna adresa otvara `/admin`. Postojeće rute poput `/admin/narudzbe` i `/admin/postavke` ostaju iste, pa se zadržavaju izravne poveznice.
- Na poddomeni postoji posebna prijava bez registracije i kupnje kao gost. Račun mora imati postojeću ulogu ADMIN. Provjere uloge, RLS i poslužiteljske provjere ovlasti ostaju obavezne.
- Tipke „Administracija” / „Korisnički prikaz” uklonjene su iz bočnog izbornika. Korisnički i administracijski prostor otvaraju se svojim adresama.
- Prijave su odvojene po originu preglednika. Prvi put prijavite se na admin adresu istim administratorskim podacima. Tokeni se ne prenose poveznicama između domena. Odjava u radnom prostoru odjavljuje trenutačnu sesiju.
- Poddomena ne prikazuje javni katalog, newsletter, javnu navigaciju ili plutajući AI asistent. Javne/korisničke poveznice otvorene na poddomeni vode na glavnu stranicu.
- Administratorska domena ima `noindex, nofollow`, vlastiti robots.txt s `Disallow: /` i ne objavljuje sitemap. To ne zamjenjuje zaštitu pristupa.

## Aktivacija — redoslijed je bitan

1. U **Vercel → postojeći projekt FormaPoint → Settings → Domains → Add Domain** dodajte `admin.formapoint.online`. Povežite je s **Production** istog projekta; nemojte postaviti preusmjeravanje poddomene na glavnu domenu niti mijenjati postojeću glavnu domenu.
2. Ako Vercel traži DNS zapis, u upravljanju DNS-om domene dodajte zapis koji Vercel točno prikaže (najčešće CNAME za naziv `admin`). Odredište prepišite iz Vercela jer može biti specifično za projekt. Ako je domena na Vercel nameserverima, zapis se može dodati automatski. Pričekajte **Valid Configuration** i HTTPS certifikat.
3. U **Supabase → Authentication → URL Configuration → Redirect URLs** dodajte `https://admin.formapoint.online/reset-lozinke` i `https://admin.formapoint.online/potvrda-emaila`. Postojeći Site URL i korisničke povratne adrese ostaju na glavnoj domeni.
4. U Codespaces terminalu objavite funkcije s novom preciznom CORS listom:

   ```bash
   git pull --ff-only
   npm run deploy:admin
   ```

   Ako CLI traži prijavu, prvo pokrenite `npx supabase login`. Ova naredba objavljuje funkcije za administraciju, datoteke, naplatu, poruke i promocije. Ne kreira narudžbe, ne naplaćuje kupce i ne šalje promocije. `APP_URL` u Supabase Secrets ostaje `https://www.formapoint.online` radi korisničkih plaćanja i e-mail poveznica.

5. Otvorite novu adresu, prijavite se administratorom i provjerite narudžbe, postavke i prijenos datoteka.
6. Tek nakon uspješne provjere, u **Vercel → Settings → Environment Variables** postavite `VITE_ADMIN_PORTAL_ENABLED=true` za **Production** i pokrenite **Redeploy**. Tada će stare `/admin/...` poveznice na glavnoj domeni automatski voditi na istu stranicu na administratorskoj poddomeni. Lokalni razvoj i Vercel preview adrese ostaju dostupni bez preusmjeravanja.

Do aktivacije zastavice postojeći `/admin` na glavnoj domeni ostaje dostupan, kako povezivanje DNS-a ne bi prekinulo pristup poslu. Za ovu promjenu nije potrebna SQL migracija. Promjena zastavice zahtijeva novu Vercel objavu jer je riječ o Vite postavci pri izgradnji.

## Provjera

Provjeravaju se prijava i povratak na traženu administratorsku stranicu, zabrana korisniku bez ADMIN uloge, uklanjanje promjene prikaza, korisnički „Moj račun”, ograničavanje domena i preusmjeravanja, SEO izolacija te točna CORS lista. Browser provjere obuhvaćaju računalo i mobitel.
