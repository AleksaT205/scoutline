# Pravila ocenjivanja firme (Faza 23)

Stranica **Settings → Scoring** (član tima vidi, vlasnik menja). Ocena leada je:

> **osnovna ocena** (AI ili pravila iz `packages/scoring`, čuva se u `leads.base_score`) **+ pravila tima**

Zato pregled i ponovno ocenjivanje rade odmah, nad bazom, bez novih AI poziva.

## Pravila (`packages/shared/src/scoring-rules.ts`, testirano)

| Pravilo | Efekat |
|---|---|
| **What we look for**: Company · Freelance · Job ads | ono što je isključeno ima najviše 30 (podrazumevano je isključeno samo Job ads) |
| **Countries → Target** | +8 |
| **Countries → Only these** | ostale države −15 (ciljne i nepoznate se ne diraju) |
| **Countries → Never** | ocena 0 |
| **Budget** (posebno za posao za firmu i za freelance) | kad je budžet naveden i manji od najmanjeg: −10 (nenaveden budžet se ne kažnjava) |
| **Technologies → We work with** | +3 po pominjanju, najviše +10 |
| **Technologies → We don't do** | −15 kad je u naslovu (+5 za svaku sledeću), inače −8 po pominjanju; najviše −20 |
| **Kind of work** | leadovi druge vrste posla −10; ništa izabrano = sve vrste |
| **Stop phrases** | lead koji to pominje ima najviše 10 |
| **Languages we work in** | oglas koji traži tečan drugi jezik −15; ništa izabrano = bez provere |

- Reči se traže kao **cele reči** („React“ ne hvata „Reactive“).
- Svaka promena ima **razlog** koji ide na početak `leads.why` i vidi se u detalju leada, npr. „+8 target country (DE)“ ili „−15 tech we don't do: SAP“. Pri ponovnom ocenjivanju stari razlozi pravila se zamenjuju, ne gomilaju.
- Kad ograničenje (najviše 30) poništi promenu, razlog se ne upisuje.
- **Podrazumevana pravila ne menjaju nijednu ocenu.** To je provereno testom i na lokalnoj bazi: 0 od 23.562 otvorenih leadova.
- AI ocena dobija kratak opis pravila (`rulesSummary`): tehnologije koje radimo i ne radimo, države i jezike.

## Pregled i ponovno ocenjivanje (`apps/api/src/scoring-settings.ts`)
- `GET /settings/scoring` (član) i `PUT /settings/scoring` (vlasnik).
- `POST /settings/scoring/preview` sa pravilima u telu: ništa ne menja. Vraća koliko je leadova na 70+ pre i posle, koliko ih menja ocenu, i po 5 sa najvećim rastom i padom.
- `POST /settings/scoring/rescore` (vlasnik): primenjuje **sačuvana** pravila na otvorene leadove iz poslednjih 60 dana, po 500 u jednom upitu. Prekid ostavlja bazu ispravnom, a ponavljanje daje isti rezultat. Status leada se ne menja.
- Novi leadovi (worker i ručno dodati) se odmah ocenjuju po sačuvanim pravilima.

Lokalno (23.562 otvorenih leadova): pregled i ponovno ocenjivanje traju oko 2,5 s. Probna pravila (Nemačka ciljna, React/Node.js/TypeScript, stop „security clearance“) promenila su 1.621 ocenu, a leadova na 70+ je bilo 848 umesto 648. Povratak na podrazumevana pravila vratio je sve ocene.

## Učenje iz ishoda (Faza 26)
Ocene se pomeraju i prema onome što tim zaista uradi sa leadovima, malo i sa razlogom.

- **Ishod leada** je jedan broj, najjači signal koji ima (`packages/shared/src/outcome-boost.ts`): Won +1 · sastanak ili intervju +0,75 · odgovor +0,5 · sačuvan iz Scout-ovog izbora +0,25 · Lost ili odbijen kandidat −0,5 · „Not for us“ −1. Won pobeđuje sve, „Not for us“ sve ostalo.
- Signali dolaze iz statusa leada, Scout-ovih izbora (`scout_picks`) i prijava ljudi (`lead_candidates`) — `packages/db/src/outcome-boost.ts`.
- **Grupe**: država, vrsta posla, izvor, za koga je posao (firma / freelance / zaposlenje) i raspon budžeta. Grupa se poredi sa prosekom svih ishoda.
- Grupa utiče tek kad ima **bar 15 ishoda**, najviše **±6**, a ukupno na jedan lead najviše **±10**. Mala grupa se ublažava (15 ishoda daje pola razlike, 45 tri četvrtine).
- Razlog ide u `why`, npr. „+6 learned: CH does better than average (30 outcomes)“ ili „−10 learned: US, ai integration vs. average“. Pri ponovnom ocenjivanju stari razlog se zamenjuje.
- Naučeno se čuva u `settings.outcome_boost`. Worker ga računa jednom dnevno; dugme **Recompute** u Settings → Scoring (`POST /settings/scoring/learn`) računa odmah.
- Prekidač **Use what we learned in scores** (`rules.learning`, podrazumevano uključen) važi za nove leadove, pregled i ponovno ocenjivanje. Isključen ne menja nijednu ocenu.
- Kartica „What we learned“ pokazuje grupe sa uticajem ili koliko još ishoda treba.

Lokalno (probni podaci, posle vraćeni): 30 leadova iz Švajcarske kao Won i 30 iz SAD kao Lost dali su CH +6, US −6, a pregled je promenio 14.670 ocena za najviše ±10. Široke grupe (izvor, vrsta posla) pomeraju mnogo leadova već sa malo ishoda, zato je ukupna granica ±10. Bez probnih podataka: 4 ishoda, nijedna grupa još ne utiče.
