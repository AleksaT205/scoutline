# Vrsta angažmana — za koga je posao (Faza 22)

Scoutline traži samo dve vrste prilika:

| Vrsta | Značenje | Primer |
|---|---|---|
| **team** (Company) | klijent traži spoljni tim, agenciju ili izvođača; na tome rade radnici firme. Svaki tender je `team`. | „We are looking for a development agency to build our MVP“, tender na TED-u |
| **freelance** | konkretan, ograničen posao ili ugovor koji može da uzme jedan čovek | Freelancer.com, Codeur.com, „Job type: Contractor“, „3-month contract“, satnica |
| **employment** (Job ads) | stalni posao — **nije prilika**, najviše znak da firma raste | „Job type: Full Time“, godišnja plata, benefits, Festanstellung, CDI |
| unknown | ne zna se (vest o investiciji); u filteru ide uz Company | TechCrunch funding |

## Kako se određuje (`packages/shared/src/engagement.ts`)
1. **Sigurni znaci** (AI ih ne menja): tender → team; Freelancer.com, Codeur.com i mejlovi sa Upwork-a → freelance; vest → unknown; naslov sa „Freelance“/„Contract“; vrsta posla koju oglasna tabla sama navodi („Job type: Full Time“ → employment, „Contractor“ → freelance, „Indefinite contract“ → employment).
2. **AI ocena** vraća polje `engagement` (uputstvo: plata nije budžet, stalni posao najviše 30).
3. **Procena iz teksta**: jasno traženje agencije → team; ugovor, satnica, fiksna cena → freelance; plata, benefits, full-time → employment. Na oglasnim tablama za posao reči kao „outsourcing“ ili „technology partner“ ne važe, jer firma njima obično opisuje sebe.

Kad ima znakova i za ugovor i za stalni posao, pobeđuje ugovor (Roadmap 5).

## Posledice u oceni (`packages/scoring/src/score.ts`)
- `employment` → tip `hiring_signal`, ocena najviše **30**, **bez budžeta**, a prvi razlog je „Permanent job ad, not a project…“.
- Plata (godišnja ili mesečna) i satnica nikad nisu budžet projekta (`isPeriodicPay`, i u `budgetFromSalary`).
- Ugovor sa oglasne table postaje `project`.

## Gde se vidi
- Filter **Work for** na stranici Leads: Company · Freelance · Job ads. Podrazumevano su uključeni Company i Freelance (`GET /leads?workFor=`, broj po grupi u `GET /leads/facets`).
- Značka na leadu: Tender, **Company**, **Freelance**, Intent ili **Job ad**.
- Today: „Best new leads“ ne prikazuje stalne poslove.
- Scout: `best_leads` nikad ne vraća stalni posao; oba alata imaju filter `workFor`.

## Stari leadovi
Worker jednom popunjava vrstu za leadove bez nje (`backfillEngagement`): do 5.000 po krugu, samo pravila, bez AI-ja. Stalni posao dobija ocenu najviše 30, a budžet iz plate ili satnice se briše (budžet iz izvora, npr. tendera, ostaje). Prekid je bezbedan, jer sledeći krug nastavlja tamo gde je stao.

Lokalno (22.000 leadova, 14. 12. 2026): 16.040 stalnih poslova, 4.426 freelance, 3.409 za firmu (od toga 3.387 tendera), 11 vesti.
