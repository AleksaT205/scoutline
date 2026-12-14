# Campaigns — kampanje i učenje iz ishoda (Faza 21)

**Sales → Insights → Campaigns** (`#/campaigns`).

## Kampanja

Kampanja je jedna niša: **kome se obraćamo i šta nudimo**. Ima ime, ponudu, pravila za tim i agente i pravila koji
leadovi joj pripadaju:

- zemlje (ISO kodovi), tipovi leada (tender / project / intent / hiring signal), usluge, ključne reči (bar jedna u
  naslovu, firmi ili opisu) i najmanja ocena.
- Prazno polje znači „bez tog uslova“.

Lead se **ne upisuje** u kampanju: pripada joj svaki lead koji odgovara pravilima. Zato izmena pravila odmah menja
brojeve, nema ručnog razvrstavanja, a isti lead može da bude u više kampanja. Dok se pravila kucaju, forma uživo
pokazuje koliko leadova obuhvataju.

## Šta se vidi

- **Tri broja na vrhu** (svi leadovi): zainteresovani odgovori, sastanci, dobijeni poslovi.
- **Levak kampanje**: Matched → Contacted → Replied → Meetings → Won, sa stopama odgovora, sastanaka i dobijenih.
- **Best next leads**: leadovi iz kampanje kojima se još nismo javili, najbolja ocena prva. Klik otvara lead, gde su
  Find contacts i Prepare email.
- **In progress**: oni kojima smo se javili i čekamo ishod.
- Kampanja može da se pauzira (agenti je tada ne uzimaju u obzir).

## Agenti rade po kampanjama

Aktivne kampanje (ime, cilj, ponuda, pravila) ulaze u uputstvo svakog agenta, pa prednost daju leadovima koji im
odgovaraju. Alat `search_leads` ima polje `campaign`, pa možeš da pitaš: „Koja su tri najbolja leada u kampanji
Swiss fintech?“ ili na sastanku „Writer, napiši poruke za prva dva iz kampanje …“.

## What works — učenje iz ishoda

Iz leadova kojima smo se javili računa se stopa odgovora po **zemlji, tipu, usluzi, izvoru i rasponu ocene** i poredi sa
prosekom. Bez modela, samo brojevi:

- **Radi**: bar 5 javljanja, bar 2 odgovora i stopa bar 1,5× veća od proseka (i bar 10 poena iznad).
- **Ne radi**: bar 8 javljanja bez ijednog odgovora.
- Ispod 10 javljanja ukupno ništa se ne tumači — stranica kaže da je uzorak premali.

To su predlozi za čoveka: koja pravila kampanje da proširi ili ugasi. Ocenjivanje leadova se ne menja samo.

## Kod

- `packages/shared/src/campaigns.ts`: pravila, stope levka, uvidi (sa testovima).
- `apps/api/src/campaigns.ts`: rute `/campaigns*` i `/insights/outcomes`, uslovi poklapanja koje koriste i agenti.
- `apps/web/src/components/CampaignsPage.tsx`. Tabela `campaigns` (migracija 0027).

## Ostaje

- Marža po projektu u uvidima (sada se gleda samo odgovor / sastanak / dobijeno).
- Posebno sanduče po kampanji i automatsko korišćenje ponude kampanje u „Write with AI“.
- Predlozi izmene pravila ocenjivanja (kao „učenje“ AI Router-a).
