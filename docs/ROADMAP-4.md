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

## Faza 18 ✅ — Javljanje leadovima (uz odobrenje)

Nacrt sa leada → red za odobravanje → slanje iz posebnog sanduča (radno vreme, dnevni limit) ili „poslao sam ručno“;
podsetnici kao nacrti (najviše dva), odgovori se čitaju i razvrstavaju (EN/DE/SR), lead → Replied, odjava i bounce
se poštuju svuda. Upozorenje o pristanku za Nemačku i Austriju. Detalji: [OUTREACH.md](OUTREACH.md).
Ostaje: probati sa pravim sandučetom; AI za preciznije razvrstavanje odgovora tipa „Reply“.

## Faza 19 ✅ — Sastanci

Transkript (zalepljen, fajl ili diktiran) → sažetak, odluke, zahtevi, primedbe, rizici, sledeći koraci, budžet i rok,
svaka stavka sa citatom koji se proverava u transkriptu. Primena na lead (Meeting, istorija, podsetnik), nacrt ponude
(i kao predlog mejla za Outreach), projekat sa taskovima u Delivery-ju. Detalji: [MEETINGS.md](MEETINGS.md).
Ostaje: probati AI izvlačenje sa podešenim LiteLLM-om; direktan uvoz iz Fathom/Fireflies-a.

## Faza 20 ✅ — Tim agenata i jutarnji sastanak

Urađeno: šest agenata na Claude Agent SDK-u (Claude Code token, bez API ključa), alati nad bazom, pravila i budžet po
agentu, razgovor kucanjem i glasom, jutarnji sastanak iz baze sa čitanjem naglas. Detalji: [AGENTS-TEAM.md](AGENTS-TEAM.md).
Ostaje: probati sa tokenom na produkciji; zakazan jutarnji sastanak (Telegram u 8h); agenti koji rade sami po rasporedu.

Plan (14. 12. 2026.):

Ideja vlasnika (14. 12. 2026.): agenti kao zaposleni. Svaki ima svoj posao, a ujutru se održi sastanak glasom:
„šta ima novo“, pa se javlja jedan po jedan.

- **Uloge** (svaka je jedan agent preko Claude Agent SDK, sa sopstvenim alatima i pravilima):
  - **Tragač** — traži nove leadove po profilu kampanje (izvori iz Faze 1–9, web pretraga sa dokazima);
  - **Proverivač** — boduje i proverava leadove i kontakte, odbacuje slabe sa razlogom;
  - **Pisac** — piše nacrte poruka i ponuda (idu u red za odobravanje, Faza 18);
  - **Prijemni** — čita i razvrstava odgovore, predlaže sledeći korak;
  - **Sastanci** — iz transkripta (Faza 19) pravi zaključke i taskove;
  - **Vođa projekata** — stanje projekata u Delivery-ju, rokovi, sati, marža.
- **Jutarnji sastanak (stand-up)**: dugme ili zakazano vreme. Svaki agent pripremi kratak izveštaj iz baze (šta je
  urađeno juče, šta je novo, šta čeka tebe). Sastanak teče redom, kao razgovor; izveštaji se čitaju glasom
  (text-to-speech u pregledaču), a ti odgovaraš glasom (speech-to-text, već postoji za beleške). Tvoja odluka („pošalji“,
  „odbaci“, „traži još u Švajcarskoj“) postaje zadatak tom agentu ili odobrenje u redu.
- **Kontakt sa agentom u svakom trenutku**: chat ili glas sa jednim agentom („Tragaču, šta si našao za fintech?“).
- **Pravila i granice**: svaki agent ima pravila sa verzijama (Skim projekat `scoutline` ili tabela pravila), dozvoljene
  alate, dnevni budžet tokena i dnevnik rada. Ništa ne ide napolje bez odobrenja (Faza 18). Pokretanje ručno ili po
  rasporedu (worker).
- **Tehnika**: Claude Agent SDK u workeru, jedan agent = jedna konfiguracija (sistemski prompt, alati nad API-jem
  Scoutline-a, model); troškovi kroz AI Router (po agentu i po kampanji). Dizajn stranice „Team“: kartica po agentu
  (stanje, poslednji posao, šta čeka), sastanak preko celog ekrana.

## Faza 21 — Učenje i više projekata

- **Kampanje**: svaka niša ima svoju ponudu, izvore, pravila ocene i sanduče; ista infrastruktura.
- Ishodi (dobijen/izgubljen, marža po projektu) → predlozi izmena ocenjivanja, kao „učenje“ AI Router-a.
- Tri broja na Overview-u: pozitivni odgovori, zakazani sastanci, zatvoreni poslovi — po kampanji.

## Redosled

17 → 18 → 19 → 20 → 21. Svaka faza = GitHub issue (epic) + manji taskovi; posle svake faze red u PROGRESS.md.
