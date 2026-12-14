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
