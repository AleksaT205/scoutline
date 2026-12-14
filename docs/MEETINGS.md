# Meetings — zaključci sa sastanaka (Faza 19)

**Sales → Find work → Meetings** (`#/meetings`) i link **Add meeting →** u delu Outreach na leadu.

## Unos

- Transkript se lepi iz Zoom-a, Meet-a, Teams-a, Fathom-a ili Fireflies-a, ili se otprema fajl `.txt`, `.vtt`, `.srt`
  ili `.md` (do 2 MB). Vremena i brojevi iz VTT/SRT fajla se uklanjaju.
- Beleške mogu da se **izdiktiraju** odmah posle poziva (mikrofon pored polja, srpski ili engleski).
- Sastanak može da se veže za lead (pretraga po firmi ili naslovu). Polje je opciono.

## Šta se izvlači

Sažetak, odluke, zahtevi, primedbe klijenta, rizici, **sledeći koraci** (naši / klijentovi, sa rokom kad je izgovoren),
budžet, rok i raspoloženje.

**Svaka stavka ima citat iz transkripta.** Scoutline proverava da taj citat stvarno postoji u transkriptu, a stavka
čiji citat nije nađen dobija oznaku **Unverified**. Tako model ne može neprimetno da „doda“ budžet, rok ili obećanje
koje niko nije izgovorio. Datum koji nije pravi datum (`tomorrow`) se ne prihvata kao rok.

- AI: besplatni modeli preko LiteLLM-a (`smart`). Dug transkript se deli na delove od ~12.000 znakova, a rezultati se
  spajaju bez duplikata.
- **Bez AI-a** (kad LiteLLM nije podešen ili ne odgovara) rade pravila: rečenice sa jasnim sledećim korakom, iznosom ili
  rokom. Sve je doslovan citat. Ekran tada kaže da je korišćena rezerva, pa obradu treba pokrenuti ponovo kasnije.
- Obrada ide u pozadini API procesa. Kad se server restartuje usred obrade, sastanak dobija status *Failed* i dugme
  „Process again“.

## Dalje sa sastanka

- **Apply to lead**: lead prelazi u **Meeting** (ako je bio New / Contacted / Replied), sažetak i naši sledeći koraci
  idu u istoriju leada, a podsetnik dobija datum našeg prvog roka (ili za 2 dana, kad rok nije izgovoren).
- **Draft proposal** (EN / DE / SR): ponuda sa delovima Understanding, Approach, Timeline, Team, Investment i Next
  step. Pravi se samo iz onoga što je klijent rekao, a cene se ne izmišljaju. Uz **as lead email** postaje predlog
  mejla na leadu, pa ide kroz Outreach (red za odobravanje).
- **Create project (N tasks)**: posao je dobijen. Klijent i projekat se prave u Delivery-ju (postojeća ruta „from
  lead“, lead → Won), a čekirani sledeći koraci postaju taskovi sa oznakom `meeting`, rokom i citatom.

## Kod

- `packages/shared/src/meetings.ts`: čišćenje transkripta, delovi, prompt, provera izlaza modela i citata, spajanje i
  pravila bez AI-a (testovi u `meetings.test.ts`).
- API `apps/api/src/meetings.ts`, stranica `apps/web/src/components/MeetingsPage.tsx`, tabela `meetings`
  (migracija 0025).

## Provereno / nije provereno

Provereno lokalno: testovi, unos u pregledaču, rezerva pravilima, primena na lead (status, istorija, podsetnik) i
poruka kad AI nije podešen. **Nije provereno** izvlačenje preko AI-a, jer lokalni API nema LiteLLM ključ. Na serveru gde
je `LITELLM_KEY` podešen radi isto kao „Write with AI“.
