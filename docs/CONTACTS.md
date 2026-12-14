# Contacts — pronalaženje kontakata firme (Faza 17)

**Sales → Find work → Contacts** (`#/contacts`) i dugme **Find contacts** u detalju leada. Za firmu (ime ili sajt) pronalazi
**javno objavljene poslovne adrese** i glavni **kontakt za saradnju**. Prikazuje se samo adresa koja stoji u nekom izvoru:
ništa se ne pogađa i ne sklapa iz obrasca.

Preneto iz timskog alata *outsourcing-leads* (ContactFinder, PHP) u paket `packages/contacts` (TypeScript).

## Kako radi

- **API** (`apps/api/src/contacts.ts`) samo prima pretragu i čita rezultat; pretraga se nikad ne izvršava u web zahtevu.
- **Worker** (`apps/worker/src/pipeline/contacts.ts`) ima poseban red: najviše 3 pretrage istovremeno, jedna po domenu,
  rok 240 s (prikupljanje staje ~25 s ranije). Log i međurezultati se upisuju dok traje; prekinuta pretraga postaje
  *Failed · interrupted*.
- Statusi: **Pending**, **Running**, **Done** (može *time limit* sa delimičnim rezultatom ili *no website*), **Blocked**
  (sajt se ne otvara i nigde nema adrese), **Failed**. **Choose website** čeka izbor kad imenu odgovara više sajtova.
- **Više firmi**: jedna po redu, do 100, najviše 30 strana po firmi, tabela sa glavnim kontaktom i CSV.
- Najviše 3 aktivne pretrage po korisniku.

## Izvori, redom (svi besplatni, bez ključeva)

1. **Ime → domen**: sajt iz leada kad adresa u oglasu liči na ime firme; Wikidata (P856); pogađanje domena iz imena bez
   pravne forme (.de .ch .at .com .eu .rs, pa .io .co .net .org .ai .dev .app .tech .agency .digital); parkirani domeni
   i preusmerenja na nepovezan sajt se odbacuju; OpenStreetMap unosi.
2. **Sajt firme**: robots.txt se poštuje, iskren User-Agent, 0,2 s pauze po hostu, najviše 4 zahteva odjednom.
   **Impressum prvi**, pa kontakt, „o nama“, tim, uprava, press, karijera, privatnost i relevantne strane iz sitemap-a.
3. **Sajtovi iste marke** (`brand.de/.ch/.at`) samo kad se međusobno linkuju sa sajtom firme.
4. **security.txt** i **JavaScript fajlovi** sajta (samo adrese na domenu firme).
5. **Wayback Machine** (upit kreće zajedno sa pretraživanjem) i **Common Crawl** kad se sajt ne otvara ili je nađeno malo.
6. **Drugi domeni firme** i **MX zapisi** (pružalac pošte; mail serveru se ništa ne šalje).
7. **Oglasi u Scoutline-u** koji navode adresu na domenu firme (oznaka *Likely*).
8. **Otvoreni podaci**: OpenStreetMap (Nominatim, najviše 1 zahtev/s, keš 7 dana; „© OpenStreetMap contributors“) i
   Wikidata (P968).

Samo za ručnu proveru (nikad se ne otvaraju automatski): LinkedIn, Facebook i Xing profili linkovani sa sajta firme i
registri Handelsregister, Unternehmensregister, Zefix i APR.

**Još nije preneto:** čitanje PDF dokumenata sa sajta (godišnji izveštaji, cenovnici). Treba biblioteka za PDF tekst;
dodaje se posebno.

## Pouzdanost

- **Confirmed** — objavljena sada na sajtu firme (ili je adresa odgovorila: oznaka *Replied*).
- **Likely** — samo u kodu sajta, u arhivi do 12 meseci, u oglasu u Scoutline-u ili u OpenStreetMap / Wikidata.
- **Uncertain** — samo u starijoj arhivi, ili domen nema MX zapis.

Kontakt za saradnju bira opšte adrese (saradnja/partnership pre info@/office@, pa marketing, prodaja, press, podrška).
hr@, jobs@, privacy@, noreply@, billing@ i slične se nikad ne nude.

## Tim i GDPR

- **Replied / Bounced** važe za ceo tim i za ranije pretrage: *Replied* → Confirmed; *Bounced* se prikazuje precrtano i
  nikad se više ne nudi.
- **Brisanje adrese** (samo vlasnik) uklanja je iz svih pretraga, logova i oznaka.
- CSV za jednu pretragu i za više firmi (ćelije koje počinju sa `= + - @` se neutrališu).

## Bezbednost mreže

Svaki URL i svako preusmerenje se proverava: samo http(s) na podrazumevanom portu, bez korisničkog imena, javno ime
hosta. DNS odgovor se proverava u trenutku povezivanja, pa privatne adrese (localhost, kućna mreža, Tailscale, Docker,
169.254.x) nisu dostupne ni preko drugog DNS upita. Najviše 5 preusmerenja, telo do 3 MB, timeout ograničen rokom.

## Provera

`pnpm --filter @radar/contacts test` — izdvajanje adresa (mailto, Cloudflare, `[at]`, ćirilica), izbor kontakta,
obrasci imena, robots.txt, mrežna zaštita i ceo tok na lažnom sajtu.
