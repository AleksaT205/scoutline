# Scout-ov dnevni izbor (Faza 24)

Svako jutro u **07:00 po Beogradu** Scout bira **5 glavnih prilika i do 15 dodatnih** (manje ako ih nema toliko; na Today se vidi prvih pet, ostale kad se lista pomeri) za taj dan. Izbor stoji na stranici **Today** i odvojen je od ručno sačuvanih leadova.

## Kako bira (`packages/shared/src/scout-picks.ts`, `packages/db/src/scout-picks.ts`)
- **Kandidati:** novi leadovi (status `new`), bez duplikata, sa ocenom 45+, objavljeni u poslednjih 60 dana, kojima rok nije prošao, koji nisu već u Saved, i samo posao za firmu ili freelance (nikad stalni posao).
- **Rang** je isti kao Scout-ov alat `best_leads` (`rankLeadsNow`): ocena, svežina, rok, budžet, nađen kontakt i aktivna kampanja.
- **Bez ponavljanja:** lead koji je bio u izboru u poslednjih 7 dana ne ulazi ponovo, a onaj koji je tim odbacio ne ulazi nikad.
- **Raznovrsnost:** bar jedan posao za firmu i bar jedan freelance, kad postoje; jedna firma najviše jednom.
- Za izabrane se odmah pokreće **pretraga kontakata** (`queueContactSearch`), ako je već nema.
- **Telegram** (ako je podešen): jedna jutarnja poruka sa pet naslova i linkom na Today.

## Kada
- Worker (`apps/worker/src/pipeline/picks.ts`) pravi izbor u 07:00 po Beogradu, a pri pokretanju odmah, ako za taj dan izbora još nema.
- Na Today, kad izbora još nema, dugme **Pick now** ga pravi odmah (`POST /scout/picks/run`).
- Izbor se pravi tek kad je vrsta angažmana (Faza 22) popunjena za sve leadove.

## Šta tim radi sa izborom
- **Open**: otvara lead.
- **Save**: lead ide u Saved (sa napomenom „From Scout's picks“), a izbor dobija status `saved`.
- **Not for us**: traži razlog (Wrong tech, Budget too small, Wrong country, Not for us) i čuva ga u `scout_picks.dismiss_reason` za učenje u Fazi 26. Može da se poništi.
- Istorija po danima je na stranici **Saved → Scout's picks**.

## Agenti i sastanak
- Alat `todays_picks` (Scout, Qualifier, Writer) vraća današnji izbor sa razlozima i šta je tim uradio. Ako izbora još nema, alat ga napravi.
- Jutarnji sastanak: Scout priča o današnjem izboru (bez odbačenih), a ne više o „najboljim novim“.

## API
`GET /scout/picks` (današnji), `GET /scout/picks?day=YYYY-MM-DD`, `GET /scout/picks?days=30` (istorija), `POST /scout/picks/run`, `PATCH /scout/picks/:id` `{ status: saved | dismissed | applied | new, reason }`.

Tabela `scout_picks` (migracija 0032), jedinstveno po (`day`, `lead_id`).

## Ljudi u izboru i Web3 izvori
- Jutarnji izbor gleda i ljude iz Talent: lead kome neko jako odgovara dobija +6 („Aleksa is a strong fit“), dobro poklapanje +3.
- Nova vrsta posla **Blockchain / Web3** (`blockchain`) — za filter, pravila ocenjivanja i poklapanje sa ljudima.
- Freelancer.com se pretražuje i po: blockchain, smart contract, solana, web3, crypto wallet, react native, angular, .net, ai agent.
- Novi izvori: **CryptoJobsList** i **Cryptocurrency Jobs** (RSS), a RemoteOK se čita i po oznaci web3. To su oglasi za posao: stalni poslovi ostaju sa ocenom do 30, ugovori prolaze kao freelance.
