# Portfolio — sve vrste datoteka

Promjena od 7.12.2026. dopušta sve neprazne datoteke do 20 MiB, uključujući ZIP, Office, slike, video, audio i formate projektnih alata. Uploader ne filtrira MIME/ekstenzije, datoteke ne pretvara i ne mijenja njihove bajtove. Pohranjuje ih u postojeći privatni portfolio-files spremnik s nasumičnim nazivom i sigurnom završnom ekstenzijom te application/octet-stream vrstom. Preuzimanje koristi privremenu poveznicu s opcijom download. Ovo ne uvodi automatski antivirus: postojeći pregled i odobrenje prava objave ostaju obvezni za javno objavljivanje.

## Aktivacija na FormaPointu

1. U **FormaPoint** Supabase projektu `heseilggogbtmqeuwlku` otvorite SQL Editor i pokrenite cijeli `public/migracije/202612070029_portfolio_any_file_type.sql`. Ne pokretati u AdmiNova projektu. Tri rezultata moraju biti true.
2. U ovom repozitoriju ili preuzetom paketu pokrenite `npx supabase login`, zatim `node scripts/deploy-portfolio.mjs`. Prijava je lokalna; tokene nemojte slati u chat. Objavljuju se samo `admin-tools` i `portfolio-download`; ostale funkcije ostaju iste. Ne koristiti široki deploy:admin za ovu promjenu.
3. Osvježite AdmiNova → Sadržaj → Portfolio i prenesite ne-PDF datoteku. Provjerite status karantene i administratorsko preuzimanje. Prije javne objave zasebno pregledajte datoteku i potvrdite prava objave kao i do sada.

Samo uklanjanje filtra u obrascu nije dovoljno: postojeća Edge funkcija i MIME postavka spremnika do aktivacije i dalje prihvaćaju samo PDF. Ova dokumentacija i testovi ne tvrde da je produkcijska aktivacija obavljena.

## Provjera

Deno testovi pokrivaju različite formate, točne bajtove, veličinu i putanju te stvarni handler s eksplicitno sintetičkim Auth/Storage adapterima. Provjeravaju zabranu kupcu, ADMIN prijenos ZIP-a, karantenu i download opciju. PostgreSQL test potvrđuje privatnost, 20 MiB i uklonjen MIME filtar. Produkcijski upload/preuzimanje nisu potvrđeni bez objave funkcija i SQL-a.
