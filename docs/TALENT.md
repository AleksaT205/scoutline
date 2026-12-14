# Talent — ljudi za koje tražimo posao

Stranica **Talent** (`#/talent`, meni Sales) čuva profile ljudi koje agencija nudi klijentima: tim i saradnike.

## Profil
- Ime, uloga, nivo (junior / mid / senior / lead), veštine, vrsta posla (iste kategorije kao leadovi), jezici, lokacija, cena po satu, sati nedeljno, email i beleške.
- **Dostupnost:** Available, Part-time ili Busy (uz datum „free from“). Opcija „Not looking for work now“ isključuje čoveka iz poklapanja.
- **CV:** PDF, DOCX ili TXT do 5 MB. Fajl se čuva u bazi (`talent_profiles.cv_data`), a tekst se izvlači (`unpdf` 0.12, radi na Node 20; DOCX preko `fflate`). Skenirani PDF nema tekst, pa se tekst tada nalepi ručno.
- **Fill profile:** AI iz CV-ja popunjava samo prazna polja (uloga, nivo, veštine, jezici, vrsta posla, lokacija).

## Poklapanje (`packages/shared/src/talent.ts`)
- Rezultat 0–100: veštine iz profila koje se pominju u leadu (cele reči, „Node.js“ hvata i „Node“), ista vrsta posla i dostupnost.
- U aplikaciji se prikazuje rečima: Strong fit (75+), Good fit (55+), Possible fit. Broj služi za redosled i agentima.
- **Matching leads** (u profilu): otvoreni leadovi iz poslednjih 45 dana, sa ocenom 40+.
- **People for this lead** (u detalju leada): najbolja tri čoveka iz Talenta.

## CV prilagođen leadu
- Dugme **CV** (u detalju leada i u Matching leads): AI prepisuje pravi CV za taj posao. Na vrh ide ono što posao traži, a ništa se ne izmišlja.
- Jezik: engleski, nemački ili srpski. Piše Claude preko Claude Code tokena (`aiText`), a ako tokena nema, besplatni modeli.
- Tim ga pregleda i ispravi, pa ga kopira ili sačuva kao PDF (štampa pregledača). Svi prilagođeni CV-jevi su pod **Tailored CVs**.

## Agenti
- `list_talent`, `match_talent`: Scout, Qualifier i Writer.
- `get_talent` (profil i tekst CV-ja) i `save_tailored_cv`: Writer.
- `search_leads` sa `forPerson` sužava pretragu na leadove koji pominju veštine tog čoveka.

## API
`GET/POST /talent`, `GET/PATCH/DELETE /talent/:id`, `PUT/GET /talent/:id/cv`, `POST /talent/:id/autofill`, `GET /talent/:id/leads`, `GET /leads/:id/talent`, `POST /talent/:id/tailor`, `GET /talent/:id/cvs`, `PATCH/DELETE /talent/cvs/:cvId`.

## Prijava jednim klikom (Faza 25)

Lead i čovek se povezuju u **detalju leada**, u delu **Who goes**:
- Gore stoji **najbolji slobodan čovek** iz Talenta, sa ocenom poklapanja i razlozima.
- **Prepare application** jednim klikom pravi njegov CV za taj posao i kratku propratnu poruku (3–5 rečenica, samo činjenice iz CV-ja). Upisuje ga kao kandidata sa statusom **CV ready**. Jezik se bira pored naslova (EN, DE, SR).
- **Change person** prikazuje ostale ljude sa poklapanjem, a za svakog je isto dugme.
- **Freelance posao** podrazumevano ide jednom čoveku. Kad je neko već predložen, ostali su pod „Add another person“. **Posao za firmu** može da ima više ljudi (tim).
- Za svakog predloženog postoje:
  - status (Proposed, CV ready, Sent, Interview, Won, Rejected),
  - **Open** (CV i poruka, mogu da se izmene),
  - **Message** (kopija poruke),
  - **CV PDF**,
  - **Mark as sent**,
  - **Add to Outreach**: ako lead ima nađene kontakte, nacrt ide u red za odobrenje.
- **Won**: lead se označava kao dobijen, a aplikacija pita da li da čovek postane „Busy“.
- Status ide samo napred: kad se CV ponovo napravi, poslata prijava se ne vraća na „CV ready“. Isti čovek se ne nudi dvaput za isti lead. Brisanje CV-ja ne briše prijavu.

**Talent** ima tri kartice:
- **Profile**: CV (otpremanje, Fill profile) na vrhu, pa polja profila.
- **Opportunities**: leadovi koji odgovaraju, a na svakom je **Prepare**.
- **Applications**: za šta je čovek ponuđen, sa statusom i CV-jem. Ova kartica zamenjuje „Tailored CVs“.

Na kartici čoveka piše npr. „2 applications · 1 interview · 1 won“.

**Agenti:**
- `propose_candidate` (Scout, Qualifier) predlaže čoveka; bez `personId` uzima najboljeg.
- `prepare_application` (Writer) pravi CV i poruku.
- `save_tailored_cv` sada upisuje i prijavu.

**API:** `GET/POST /leads/:id/candidates`, `POST /leads/:id/apply` (`personId` nije obavezan), `PATCH/DELETE /candidates/:id`, `GET /talent/:id/applications`. Tabela `lead_candidates` (migracija 0033), jedinstveno po (`lead_id`, `person_id`).
