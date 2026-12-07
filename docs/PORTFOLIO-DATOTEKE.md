# Portfolio — sve vrste datoteka do 1 GB

Portfolio prihvaća neprazne datoteke svih formata do **1 GB (1024 MiB / 1073741824 bajta)**. Prijenos koristi TUS u dijelovima do 6 MiB, s napretkom, ponovnim pokušajima i nastavkom nakon kratkog prekida dok je stranica otvorena. Cijela datoteka ne prolazi kroz Vercel/Edge niti se učitava u njihov RAM. Ne pohranjuje se prijenosni token u localStorage; nastavak nakon zatvaranja stranice nije implementiran.

## Aktivacija na FormaPointu

1. U **FormaPoint** Supabase projektu `heseilggogbtmqeuwlku` postavite globalni **Storage → Settings → File size limit** na najmanje 1 GB. Supabase paket projekta mora podržavati taj limit. Bucket SQL ne mijenja globalni limit niti paket/naplatu.
2. U istom projektu pokrenite cijeli `public/migracije/202612070029_portfolio_any_file_type.sql`. Generirani paket sada uključuje migracije **0029 i 0030**; ponovna primjena provjerava evidenciju. Ne pokretati u AdmiNova bazi. Četiri rezultata moraju biti true.
3. U repozitoriju ili preuzetom paketu pokrenite `npx supabase login`, zatim `node scripts/deploy-portfolio.mjs`. Objavljuju se samo `admin-tools` i `portfolio-download`. Token ne slati u chat. Ne koristiti široki deploy:admin.
4. Izvorna FormaPoint administracija koristi novi klijent iz ove grane; AdmiNova ima zasebno objavljen klijent i metadata API. Osvježite aplikaciju i provjerite prijenos, sigurnosni status i preuzimanje. Produkcijski upload nije potvrđen bez aktivacije.

## Kontrola prijenosa

Admin započinje prijenos slanjem naziva, opisa, imena i veličine. Poslužitelj dodjeljuje nasumičnu putanju i potpisano odobrenje samo za tu datoteku u postojećem privatnom bucketu. To nije korisnički ni servisni JWT. Izravni TUS prijenos koristi application/octet-stream i ne mijenja bajtove. Nakon pohrane Edge provjerava stvarnu Storage veličinu i vrstu; transakcijski RPC stvara točno jedan Portfolio zapis u karanteni. Nepotpuna/veća datoteka ne može se potvrditi, ponovljena potvrda ne duplicira zapis, a otkazivanje ne uklanja već dovršeni rad.

Evidencija prijenosa je privatna i RPC-ovi su dostupni samo service_role. Postoje najviše tri aktivna prijenosa po izvornom administratoru, uz rok od dva sata. Pri novim prijenosima čiste se istekli nedovršeni objekti; to nije zaseban pozadinski cron. Već izdano odobrenje Storagea nije moguće odmah opozvati, ali otkazana/istekla evidencija ne dopušta objavu. Za AdmiNova korisnike dodatno se provjeravaju projekt, modul, lokalna prijava i šifrirana potvrda vezana uz korisnika/sesiju/projektnu vezu.

Javna objava i dalje zahtijeva stvarni pregled i potvrdu prava. Preuzimanje koristi privremenu download poveznicu. Automatski antivirus nije uveden. Stari multipart endpoint ostaje za male datoteke do 20 MiB; novi klijenti za Portfolio uvijek koriste TUS.

## Provjera

Deno testovi provjeravaju granicu 1 GB bez alokacije gigabajta, stvarnu Storage veličinu, karantenu, uloge i završavanje. SQL testovi provjeravaju privatne ovlasti, graničnu veličinu, nedovršeni prijenos, idempotenciju i očuvanje dovršenog rada pri otkazivanju. Chromium je prenio 32 MiB preko sintetičkog TUS endpointa, simulirao izgubljenu potvrdu dijela i nastavak s HEAD, pratio napredak i otkazivanje. To nije dokaz stvarnog produkcijskog prijenosa od 1 GB. Puna produkcijska aktivacija i globalni Storage limit još nisu potvrđeni.

Signal health potvrđuje postoji li nova evidencija prijenosa. AdmiNova do aktivacije zadržava stari prijenos za datoteke do 20 MiB; veće datoteke ne šalje kroz proxy.
