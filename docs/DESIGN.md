# Dizajn

Cilj: da na prvi pogled izgleda kao proizvod ozbiljne firme (nivo Linear / Vercel / Stripe dashboard-a), a ne kao interni alat. Poverenje dolazi iz **mira, doslednosti i detalja**, ne iz šarenila.

Mockup: [design/mockup.html](../design/mockup.html)

## Principi

1. **Jedna akcentna boja.** Sve ostalo su nijanse sive. Boja znači "ovde gledaj" (ocena, glavno dugme, aktivan filter).
2. **Puno praznog prostora.** Mreža od 4 px, razmaci 8 / 12 / 16 / 24 / 32.
3. **Tanke ivice umesto senki.** 1 px, niskog kontrasta; senke samo za plutajuće elemente (meni, modal).
4. **Brojevi su heroji.** Tabularne cifre, krupni KPI-jevi, jasni trendovi (↑ 12% vs juče).
5. **Brzo i tiho.** Animacije 150–200 ms, samo za prelaze stanja; skeleton umesto spinnera.
6. **Tastatura prvo.** ⌘K paleta komandi, `J/K` kroz listu, `E` email, `S` status.
7. **Svako stanje je dizajnirano.** Prazno, učitavanje, greška, bez rezultata — sa jasnim sledećim korakom.
8. **Tamna i svetla tema** od prvog dana, prati sistem.

## Tokeni

| Token | Tamna | Svetla | Upotreba |
|---|---|---|---|
| `--bg` | `#09090B` | `#FAFAFA` | Pozadina |
| `--surface` | `#111113` | `#FFFFFF` | Kartice, tabela |
| `--surface-2` | `#18181B` | `#F4F4F5` | Hover, inputi |
| `--border` | `#232326` | `#E4E4E7` | Ivice |
| `--text` | `#FAFAFA` | `#09090B` | Glavni tekst |
| `--muted` | `#A1A1AA` | `#52525B` | Sekundarni tekst |
| `--accent` | `#7C6CFF` | `#5B4BFF` | Akcenat (ljubičasto-indigo) |
| `--success` | `#22C55E` | `#16A34A` | Visoka ocena, ↑ |
| `--warning` | `#F59E0B` | `#D97706` | Srednja ocena |
| `--danger` | `#EF4444` | `#DC2626` | Greške, crvene zastavice |

Radijusi: 6 px (dugmad, inputi), 10 px (kartice), 14 px (modali).

## Tipografija

- **Geist** (ili Inter) za UI, **Geist Mono** za brojeve/ID-jeve/kod.
- Veličine (samo ove, u px): **12** oznake i brojači · **13** sporedni tekst i kontrole od 34px · **15** osnovni tekst i kontrole od 40px · **16** naslovi kartica, duži tekst, naslov u gornjoj traci · **18** naslovi dijaloga · **22 / 26 / 30** veliki naslovi i brojke. Polovične veličine se ne koriste.
- Na telefonu su polja za unos 16px (index.css), da iOS ne uvećava stranicu.
- Težine samo 400 / 500 / 600.

## Komponente i biblioteke

| Potreba | Biblioteka |
|---|---|
| Osnova komponenti | shadcn/ui (Radix) + Tailwind |
| Ikone | lucide-react (jedna debljina linije svuda) |
| Tabele | TanStack Table (sortiranje, kolone, virtuelno skrolovanje) |
| Grafikoni | Recharts (ili Tremor) — tanke linije, bez 3D i bez legendi gde nisu potrebne |
| Paleta komandi | cmdk (⌘K) |
| Obaveštenja | sonner |
| Animacije | Framer Motion (samo prelazi) |
| Zastave zemalja | flag-icons (SVG) |

## Ključni ekrani

1. **Pregled (Overview)** — 4 KPI kartice, grafikon leadova po danu po tier-u, "Najbolji danas" lista.
2. **Leadovi** — filter traka (čipovi), tabela, panel sa detaljima sa desne strane (bez napuštanja liste).
3. **Detalj leada** — ocena sa objašnjenjem AI-a, signali (budžet, remote, zemlja), predlog email-a sa dugmetom "Kopiraj / Otvori u mail-u", istorija.
4. **Pipeline** — kanban (Novo → Kontaktiran → Odgovorio → Sastanak → Dobijen/Izgubljen) sa vrednošću po koloni.
5. **Izvori** — status svakog izvora (zeleno/žuto/crveno), poslednje preuzimanje, broj oglasa.
6. **Podešavanja** — tim i pozivnice, linkovi za pregled, pragovi, Telegram.
7. **Javni link za pregled** — ista estetika, oznaka "Samo za pregled", bez osetljivih podataka.

## Detalji koji prave "wow"

- Ocena kao mali prsten (0–100) u boji, ne samo broj.
- Suptilan gradijent/sjaj iza KPI-ja i na login ekranu; ostalo ravno.
- Relativno vreme ("pre 12 min") sa tačnim datumom na hover.
- Hover na redu → pojave se brze akcije (email, status, sakrij).
- Prazno stanje sa ilustracijom u liniji i jednim dugmetom.
- Prvi utisak: login/landing sa jakim naslovom i čistim screenshot-om proizvoda.


## Komponente (apps/web/src/lib/ui.tsx)
- Dve veličine kontrola: **md = 40px** (glavna dugmad, polja, padajući meniji, `rounded-lg`) i **sm = 34px** (dugmad u redovima, čipovi, tabovi, `rounded-md`). Druge visine se ne koriste.
- Dugmad: `btnPrimary`, `btnSecondary`, `btnGhost`, `btnDanger`, `btnSm`, `btnSmPrimary`, `btnIcon`. Polja: `input` (40px), `field` (bez visine, za textarea), `select`.
- Prekidač: `Segmented` (ili `segWrap` + `segItem`). Kartica: `Card`. Prazno stanje: `EmptyState`. Oznaka: `Badge` (neutral / accent / success / warning / danger).
- Nova stranica koristi ove komponente — bez novih ručno pisanih visina i zaobljenja.

## Okvir aplikacije (redizajn, decembar 2026)

- **Naslov stranice je samo u gornjoj traci** (16px). Stranice nemaju veliki naslov ni opis ispod njega; `h1` postoji samo za čitače ekrana (`sr-only`). Dugmad stranice idu desno, u prvi red.
- **Meni:** Sales (Today, Leads, Pipeline, Outreach, Meetings, Campaigns, Agents, pa „More“: Contacts, Overview, Sources, AI Router) i Delivery (Projects, My tasks, Inbox, Clients, Cycles, Assistant, „More“: Reports). Prekidač Sales/Delivery je na vrhu menija.
- **Telefon:** donja traka sa pet dugmadi (Sales: Today, Leads, Outreach, Agents, Menu · Delivery: Projects, My tasks, Inbox, Assistant, Menu); „Menu“ otvara ceo meni. Sadržaj ima donji razmak da ga traka ne pokrije.
- **Početna:** aplikacija bez adrese otvara **Today** (`#/today`): šta čeka tebe, najbolji novi leadovi, tim agenata i ulaz u jutarnji sastanak. `#/` ostaje Leads.
- **Bez prelivanja na telefonu:** mreže od dve kolone imaju `grid-cols-[minmax(0,1fr)]` kao osnovu, inače dugačak tekst (`truncate`) raširi stranicu. Tabovi koji ne staju idu u jedan red sa horizontalnim skrolom.
- **Tekst:** jedna kratka rečenica gde objašnjenje stvarno pomaže; bez opisa koji ponavljaju naslov.
