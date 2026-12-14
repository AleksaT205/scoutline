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
