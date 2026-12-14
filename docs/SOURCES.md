# Izvori

> **Mali freelance projekti (dec. 2026):** ocena više ne kažnjava budžete od nekoliko stotina evra (samo ispod 150 €), AI ih ocenjuje po tome koliko nam odgovaraju, a pravila prepoznaju konkretan posao i na francuskom/nemačkom. Freelancer.com pretražuje i manje poslove (WordPress, Shopify, landing page, bug fix, API integracije, skripte, n8n, Chrome ekstenzije).

Pravilo: **zvanični API ili RSS > dozvoljeni scraping (robots.txt + uslovi) > ručno/email upozorenja**.
Pre uključivanja svakog izvora: proveriti uslove korišćenja i zabeležiti ovde datum provere.

Legenda statusa: ✅ može odmah · 🟡 proveriti uslove pre upotrebe · 🔴 ne automatizovati

## Svetski — Faza 1 (zvanični pristup, besplatno)

| Izvor | Pristup | Status | Napomena |
|---|---|---|---|
| RemoteOK | Javni JSON API | 🟡 | Traže link ka njima uz prikaz oglasa |
| We Work Remotely | RSS po kategorijama | 🟡 | |
| Hacker News "Who is hiring" | Zvanični HN API (Firebase) | ✅ | Mesečna tema, mnogo startapa iz SAD |
| Remotive | Javni API | 🟡 | Proveriti limite |
| Arbeitnow | Javni API | 🟡 | Dobar za Nemačku/EU |
| EU TED (tenderi) | Search API v3, anonimno | ✅ radi | CPV 72*/48*, otvoreni pozivi, poslednja 3 dana (Faza 8) |
| UK Contracts Finder | OCDS API, Open Government Licence | ✅ radi | Faza 8 |
| UK Find a Tender | OCDS API | ✅ radi | Faza 8 |
| CanadaBuys | Dnevni CSV otvorenih tendera | ✅ radi | Samo usluge (SRV) + IT ključne reči (Faza 8) |
| Himalayas | Javni API | ✅ | Uslov: navesti Himalayas i koristiti njihov applicationLink — ispunjeno |
| Jobicy | Javni API | ✅ | Uslov: navesti Jobicy i linkovati originalni oglas — ispunjeno |
| SAM.gov (US tenderi) | Zvanični API (besplatan ključ, 10 poziva/dan bez uloge) | ✅ uz ključ | Jednom dnevno; preskaču se set-aside tenderi; za ponudu obično treba SAM registracija (strani dobavljači do $40k za rad van SAD) |
| Freelancer.com | Zvanični API, pretraga bez tokena (200/min, 1000/h) | ✅ radi | Uslovi: samo za naše licitiranje, bez objavljivanja dalje, podaci najviše 24 h (opis se briše) |
| e-Nabavke BiH | Otvoreni podaci (OData, open.ejn.gov.ba), bez ključa | ✅ radi | Licenca nije objavljena — „slobodan pristup“; pitanja: kontakt@javnenabavke.gov.ba |
| Codeur.com (FR, freelance) | Javni RSS `codeur.com/projects.rss` (robots dozvoljava; zabranjeni su samo URL-ovi sa `?`) | ✅ radi | Manji web/app projekti sa budžetom (< 500 € do 10 000 €+). Uzimamo samo programerske kategorije; naslov, odlomak i link (dec. 2026) |
| simap.ch (CH tenderi) | Zvanični API `simap.ch/api/publications` (isti kao na sajtu), bez ključa | ✅ radi | Pretraga: Software, Informatik, Applikation, Webseite, Plattform; samo usluge. Podaci od danas tek posle 08:00 po švajcarskom vremenu (uslov izdavača) |
| Arbeitnow Switzerland | Isti javni API kao Arbeitnow (`arbeitnow.ch/api/job-board-api`) | ✅ radi | Hiring signal; ugovorni/freelance oglasi postaju projekti |
| Working Nomads | Javni API `workingnomads.com/api/exposed_jobs/` | ✅ radi | Samo kategorija Development; robots dozvoljava |

## Svetski — kasnije / ograničeno

| Izvor | Pristup | Status | Napomena |
|---|---|---|---|
| Upwork | RSS ugašen avgusta 2024; zvanični API uslovi zabranjuju kontinuirano praćenje | 📧 Email-in | Sačuvane pretrage + email obaveštenja → Email-in (docs/EMAIL-IN.md); tim ručno šalje predloge |
| PeoplePerHour, Malt, Guru, Contra | Bez javnog API-ja | 📧 Email-in | Obaveštenja sačuvanih pretraga → Email-in |
| freelancermap, GULP, freelance.de, Workana, Truelancer | Nema javnog feed-a (404, HTML umesto RSS-a, 403 ili Cloudflare provera) — provereno 14. 12. 2026 | 🔴 | Ne automatizovati; po potrebi email obaveštenja → Email-in |
| HN „Freelancer? Seeking freelancer?“ | Zvanični HN API | ⏸ | Tema se ne objavljuje od oktobra 2025 (whoishiring sada objavljuje samo Who is hiring / Who wants to be hired) |
| LinkedIn | Uslovi zabranjuju scraping | 🔴 | Samo ručno (Sales Navigator ako se odlučite da platite) |
| Reddit | Komercijalna upotreba traži odobrenje Reddit-a (od nov. 2025 svi novi klijenti) | 🟡 | Podneti zahtev; do tada ručno |
| Indeed / Glassdoor | Ograničen pristup | 🔴 | Ne automatizovati |
| Wellfound | Bez javnog API-ja | 🟡 | Proveriti uslove |
| Vesti o investicijama | RSS | ✅ radi | TechCrunch venture + Startit (Faza 8); EU-Startups vraća 403 — preskočeno |

## Domaći i region (provereno 17. 11. 2026)

| Izvor | Pristup | Status | Napomena |
|---|---|---|---|
| TED · Srbija i region | TED API, `buyer-country IN (SRB BIH MNE MKD HRV ALB)` | ✅ radi | Najviše HR i MK; Srbija retko objavljuje na TED-u |
| Svetska banka | Otvoren API `search.worldbank.org/api/v2/procnotices` (`project_ctry_name`) | ✅ radi | RS, BA, ME, MK, XK; samo otvoreni IT tenderi (bez dodela) |
| HelloWorld.rs | RSS | 🟡 radi | Uslov: samo naslov i link, interno (hiring signal) |
| Startit poslovi | RSS | ✅ radi | Hiring signal |
| Netokracija, Forbes Srbija, Bizlife | RSS | 🟡 radi | Samo naslov i kratak odlomak; filter: investicije, runde, lansiranja |
| Portal javnih nabavki RS | robots `Disallow: /` (dozvoljena samo početna), `/api` traži prijavu; otvoreni podaci na data.gov.rs (Kancelarija za javne nabavke) staju na **2020** — stari portal, `portal.ujn.gov.rs` više ne odgovara (provereno 17. 11. 2026) | 📧 Email-in | Jedini legalan put za nove tendere: sačuvan filter (CPV 72/48) + email obaveštenja → Email-in |
| UNDP, UNGM, EBRD, EOJN (HR), CEJN (ME), e-nabavki (MK), eKapija, Joberty, Poslovi.rs | robots zabrana / nema feed-a / 403 | 🔴 | Ne koristiti (TED pokriva HR/MK/ME) |
| APR nove firme | Otvoreni podaci (58 MB mesečno) | ⏸ | Moguće kasnije; nove IT firme su uglavnom konkurencija, ne klijenti |

## Domaći (stara lista)

| Izvor | Pristup | Status | Napomena |
|---|---|---|---|
| Poslovi Infostud | robots.txt zabranjuje /search i /rss_feed | 🔴 automatski | Ručno dodavanje leada iz linka |
| HelloWorld.rs | Proveriti RSS/uslove | 🟡 | IT oglasi |
| Joberty | Proveriti uslove | 🟡 | |
| Halo oglasi / KupujemProdajem (usluge) | Proveriti uslove | 🟡 | Male firme |
| Portal javnih nabavki | Nema javnog API-ja (`/api` traži prijavu) | 📧 Email-in | Sačuvan filter (CPV 72/48, ključne reči) → email obaveštenja → Email-in |
| APR (nove firme) | Javni podaci | 🟡 | Kasnije, za obogaćivanje |

Ako sajt ne dozvoljava automatsko preuzimanje — pitati ih za partnerstvo/feed ili ostaviti ručno.

## Pravila za scraping (gde je dozvoljen)

- Poštovati `robots.txt`, max 1 zahtev na nekoliko sekundi po domenu, jasan User-Agent bez ličnih podataka.
- Čuvati samo poslovne podatke iz oglasa (firma, naslov, opis, lokacija, link). Bez ličnih podataka zaposlenih.
- Keširati i ne preuzimati isti oglas dva puta.
