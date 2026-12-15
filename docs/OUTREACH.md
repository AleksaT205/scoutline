# Outreach — javljanje leadovima uz odobrenje (Faza 18)

**Sales → Find work → Outreach** (`#/outreach`) i deo **Outreach** u detalju leada.

Osnovno pravilo: **ništa ne ide napolje bez odobrenja člana tima.** Scoutline piše nacrte, pamti razgovore, čita
odgovore i podseća. Odluku da poruka ode uvek donosi čovek, i za prvu poruku i za svaki podsetnik.

## Tok

1. **Lead → Find contacts** (Faza 17) daje predlog primaoca. Može i ručno uneta adresa.
2. **Write with AI** na leadu piše poruku iz dokaza (oglas, potreba, ponuda organizacije).
3. **Prepare email** stavlja poruku kao **nacrt** u red *To approve*.
4. U Outreach-u poruka može da se izmeni, pa:
   - **Approve & send** → *Scheduled*; worker je šalje u prvom dozvoljenom terminu;
   - **Open in mail** + **Sent it myself** → poruka je poslata iz ličnog mejla i samo se beleži;
   - **Reject**.
5. Posle slanja lead prelazi **New → Contacted**, a u istoriji leada ostaje zapis.
6. Kad nema odgovora, posle 4 i 9 dana (podesivo) nastaje **nacrt podsetnika** u istom razgovoru („Re: …“). Najviše
   dva podsetnika, i svaki opet čeka odobrenje.
7. **Odgovor** zaustavlja podsetnike i pomera lead u **Replied**, a adresa dobija oznaku *Replied* (Confirmed u
   Contacts). Stiže i obaveštenje na Telegram.

## Slanje (worker)

- **Podrazumevano ručno:** worker ne šalje ništa dok vlasnik ne uključi „Send approved messages automatically“ u Outreach → Settings; do tada se poruka šalje iz ličnog mejla (Open in mail → Sent it myself), a dugme Approve & send se ne prikazuje.
- Samo uz podešeno **posebno sanduče** (Outreach → Settings): poseban domen i adresa, npr. `hello@getacme.com`, koja
  je zagrejana pre pravog rada. Tako glavni mejl firme nikad nije u riziku. Lozinka se čuva šifrovano.
- Radnim danima 8–17 po Beogradu, najviše **dnevni limit** (podrazumevano 20), bar 3 minuta razmaka, jedna poruka po
  krugu.
- Samo običan tekst, bez praćenja otvaranja i bez slika. Uz svaku poruku idu potpis i red za odjavu („reply no thanks“),
  kao i zaglavlje `List-Unsubscribe`.
- Privremena greška se pokušava ponovo (najviše 3 puta, posle 30 min). Trajna greška (5xx) označava adresu kao
  *Bounced*.
- Pre slanja se još jednom proveravaju lista „Do not contact“ i oznaka *Bounced*.

## Odgovori

Worker na 5 minuta čita INBOX sanduča za javljanje (IMAP). Odgovor se vezuje za razgovor po `In-Reply-To` /
`References`, a ako toga nema, po adresi pošiljaoca. Pravila razvrstavaju odgovor na engleskom, nemačkom i srpskom,
bez citirane prethodne poruke:

| Vrsta | Posledica |
|---|---|
| Interested / Later / Wrong person / Reply | podsetnici staju, lead → Replied, adresa → Replied |
| Not interested | isto, bez daljih poruka |
| Unsubscribed | adresa na listu *Do not contact*, sve neposlato joj se otkazuje |
| Bounced | adresa → Bounced (Contacts je više ne nudi), razgovor staje |
| Auto-reply | ništa se ne menja (podsetnici ostaju) |

Vrsta odgovora može da se ispravi ručno. Odgovor koji je stigao drugim putem (lični mejl, telefon) beleži se dugmetom
**Log a reply**.

## Pravila i pristanak

- **Nemačka (UWG §7) i Austrija (TKG §174)** traže prethodni pristanak i za B2B reklamne mejlove. Scoutline zato
  upozorava na nacrtu i na leadu. Tamo je bolje odgovoriti na njihov oglas ili tender, javiti se preko preporuke ili
  pozvati telefonom.
- Lista **Do not contact** prima adresu ili ceo domen (`@firma.de`); sa nje može da ukloni samo vlasnik.
- LinkedIn se ne automatizuje (uslovi korišćenja).

## Kod

- `packages/outreach`: pravila (`rules.ts`, testovi), slanje i čitanje (`mail.ts`, nodemailer + imapflow) i rad sa
  bazom (`store.ts`) koji dele API i worker.
- API `apps/api/src/outreach.ts`, worker `apps/worker/src/pipeline/outreach.ts`, stranica
  `apps/web/src/components/OutreachPage.tsx`.
- Tabele: `outreach_messages`, `outreach_replies`, `outreach_opt_outs` (migracija 0024).

## Nije provereno

Pravo slanje i čitanje odgovora nisu probani, jer lokalno nije podešeno nijedno sanduče. Proverena su pravila
(testovi), ceo tok preko API-ja (nacrt → poslato ručno → odgovor → Replied → odjava) i nacrti podsetnika na lokalnoj
bazi. Pre pravog rada: podesi sanduče, klikni **Save & test connection** i pošalji jednu poruku na svoju adresu.
