# Roadmap 4.0 — kompletan sistem: od leada do zarade

Datum: 14. 12. 2026. Cilj: Scoutline zatvara ceo krug za razvojnu agenciju — signal → provera → kontakt → javljanje →
sastanak → projekat → zarada, a ishodi se vraćaju u ocenu sledećeg leada. Agenti rade većinu posla; sve što ide ka
klijentu čeka odobrenje čoveka.

Već postoji (faze 0–16, R2): izvori i ocena leadova, pipeline/CRM, Delivery (projekti, taskovi, sprintovi, portal),
sati, profitabilnost, fakture, Claude iz aplikacije, AI Router.

## Faza 17 ✅ — Kontakti

Pretraga javno objavljenih adresa firme iz besplatnih izvora, prenesena iz *outsourcing-leads*. Stranica Contacts,
dugme na leadu, više firmi odjednom, Replied/Bounced za tim, GDPR brisanje, CSV. Detalji: [CONTACTS.md](CONTACTS.md).
Ostaje: PDF dokumenti kao izvor.

## Faza 18 — Javljanje leadovima (uz odobrenje)

- Poruka se piše iz dokaza na leadu (signal, kontakt, ponuda organizacije), ne iz šablona.
- **Red za odobravanje**: ništa ne ide napolje dok čovek ne odobri (izmena, odobri, odbij).
- Slanje sa **posebnog domena i sandučeta** (zagrevanje, mali dnevni limit), da se ne ugrozi glavni mejl firme.
  Odluka i trošak domena su na vlasniku.
- Najviše dva podsetnika, lista onih koji ne žele poruke (opt-out), GDPR legitimni interes zapisan po leadu.
- Odgovori se čitaju (postojeći Email-in), razvrstavaju (zainteresovan / kasnije / ne / pogrešna osoba / automatski
  odgovor) i lead se sam pomera u *Replied*; *Bounced* ide u oznake kontakata.
- LinkedIn ostaje ručni (uslovi korišćenja).

## Faza 19 — Sastanci

- Transkript (zalepljen, fajl ili iz Fathom/Fireflies izvoza) → zaključci, zahtevi, primedbe, budžet, rok, sledeći korak.
- Lead se ažurira i dobija podsetnik; kad je posao dobijen, nacrt projekta, klijenta i taskova u Delivery-ju.
- Predlog ponude iz sastanka i ranijih projekata (marža iz izveštaja).

## Faza 20 — Tim agenata

- Uski agenti: **Tragač** (traži leadove po profilu), **Proverivač** (boduje po pravilima, sa dokazima), **Pisac**
  (poruke), **Obrađivač odgovora**, **Agent za sastanke**.
- Svaki ima pravila (sa verzijama), raspored, budžet tokena i dnevnik rada; pokreće se ručno ili po rasporedu.
- Sve što ide napolje prolazi kroz red za odobravanje iz Faze 18.
- Pravila mogu da se drže u Skim-u (projekat `scoutline`): ista pravila dobijaju i agenti i Claude Code.

## Faza 21 — Učenje i više projekata

- **Kampanje**: svaka niša ima svoju ponudu, izvore, pravila ocene i sanduče; ista infrastruktura.
- Ishodi (dobijen/izgubljen, marža po projektu) → predlozi izmena ocenjivanja, kao „učenje“ AI Router-a.
- Tri broja na Overview-u: pozitivni odgovori, zakazani sastanci, zatvoreni poslovi — po kampanji.

## Redosled

17 → 18 → 19 → 20 → 21. Svaka faza = GitHub issue (epic) + manji taskovi; posle svake faze red u PROGRESS.md.
