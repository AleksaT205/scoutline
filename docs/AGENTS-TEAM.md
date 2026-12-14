# Agents — tim AI agenata i jutarnji sastanak (Faza 20)

**AI Ops → Agents** (`#/agents`).

## Tim

| Agent | Posao | Alati (samo nad bazom Scoutline-a) |
|---|---|---|
| **Tragač** (Scout) | traži nove leadove i njihove kontakte | todays_picks, best_leads, search_leads, get_lead, find_contacts, add_lead_note, save_lead, list_talent, match_talent, propose_candidate |
| **Proverivač** (Qualifier) | proverava leadove, odbacuje slabe uz razlog | todays_picks, best_leads, search_leads, get_lead, add_lead_note, hide_lead, set_follow_up, save_lead, list_talent, match_talent, propose_candidate |
| **Pisac** (Writer) | piše prve poruke za odobrenje | todays_picks, best_leads, search_leads, get_lead, draft_outreach, list_outreach_queue, save_lead, list_talent, get_talent, match_talent, save_tailored_cv, prepare_application |
| **Prijemni** (Inbox) | čita odgovore, predlaže sledeći korak | list_replies, get_lead, set_follow_up, add_lead_note, save_lead |
| **Sastanci** (Meetings) | prati zaključke sa sastanaka i podsetnike | list_meetings, get_lead, set_follow_up, add_lead_note, save_lead |
| **Vođa projekata** (Project lead) | prati projekte, rokove i zakasnele taskove | list_projects, list_overdue_tasks |

**Današnji izbor (`todays_picks`):** pet leadova koje Scout bira svako jutro u 07:00, sa razlozima i statusom (sačuvan, odbačen uz razlog). Na jutarnjem sastanku Scout kreće od njega. Vidi [SCOUT-PICKS.md](SCOUT-PICKS.md).

**Najbolji leadovi sada (`best_leads`):** rang lista za pitanja „šta je najbolje / najnovije / šta da jurimo“. Osnova je ocena leada, a na nju idu: svežina oglasa, otvoren rok (prošao rok se izbacuje, rok ispod 3 dana spušta), naveden budžet, nađen kontakt i aktivna kampanja. Ne nudi leadove koji su već u obradi, nikad ne nudi stalni posao, a oglase za posao samo kad se traže, i najviše dva po firmi. Uz svaki lead vraća razloge. Logika je u `packages/shared/src/lead-rank.ts` (testirana), a isti rang bira „najbolji lead“ na jutarnjem sastanku.

**Pretraga (`search_leads`):** za koga je posao (`workFor`: team / freelance / employment, vidi [ENGAGEMENT.md](ENGAGEMENT.md)), tekst, države, tipovi, vrsta posla, industrija, izvor, ocena, budžet (od / do), remote, starost oglasa, status, kampanja, Saved, čovek iz Talenta; redosled po oceni, datumu, budžetu ili roku. Vraća i ukupan broj. Prošli rokovi se izostavljaju osim uz `includeExpired`.

**Saved:** `save_lead` stavlja lead na stranicu Saved, sa razlogom i imenom agenta. Tako na jutarnjem sastanku možeš da kažeš „sačuvaj taj lead“. Ljudi čuvaju dugmetom Save (zastavica) u tabeli, na kartici i u detalju leada (`PUT/DELETE /leads/:id/save`). `search_leads` sa `saved: true` vraća samo sačuvane.

**Talent:** agenti vide ljude za koje tražimo posao i preporučuju ko odgovara leadu. Writer piše prilagođen CV samo iz pravih podataka iz CV-ja. Više u [TALENT.md](TALENT.md).

Granice:

- Agenti smeju samo interne radnje: beleška, podsetnik, pretraga kontakata, sakrivanje **novog** leada uz razlog i
  **nacrt** poruke. Nacrt ide u Outreach → To approve. Ništa ne ide klijentu bez odobrenja čoveka.
- Nemaju pristup fajlovima, komandama ni internetu. Ugrađeni alati Claude Code-a su isključeni (`tools: []`).
- Svaki poziv alata se beleži uz odgovor (u razgovoru se vidi „Started a contact search for …“) i u istoriji leada, uz
  ime agenta i osobe za koju je radio.
- Vlasnik za svakog agenta podešava **pravila tima**, **dnevni budžet tokena** (podrazumevano 300k) i može da ga
  **pauzira**.

## Kako radi (tehnika)

- **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`) u API procesu. Alati Scoutline-a su MCP server u istom
  procesu (`createSdkMcpServer`), dozvoljeni su samo alati tog agenta (`allowedTools`), `permissionMode: dontAsk`,
  `settingSources: []` (ne učitavaju se podešavanja sa diska) i najviše 8 koraka po odgovoru.
- Model: `claude-opus-5-5`.
- **Prijava:** isti Claude Code token kao za Delivery agente na GitHub-u: lični token (Settings → Integrations) →
  token firme → `CLAUDE_CODE_OAUTH_TOKEN` na serveru. API ključ nije potreban.
  > Napomena iz dokumentacije Agent SDK-a: Anthropic, osim uz posebno odobrenje, ne dozvoljava proizvodima da nude
  > claude.ai prijavu (pretplatu) za agente na Agent SDK-u, nego preporučuje API ključ. Scoutline je interni alat, ali o
  > korišćenju pretplate za tim odlučuje vlasnik. Prelazak na API ključ: postavi `ANTHROPIC_API_KEY` na serveru i
  > ukloni token.
- **Bez tokena** agent odgovara preko besplatnih modela (LiteLLM), samo iz pregleda iz baze i bez radnji, i to kaže.
- **Docker:** Agent SDK pokreće Claude Code program za platformu (Alpine/musl), pa se ne pakuje u `dist/`, nego se
  instalira u sliku API-ja (vidi `Dockerfile`).

## Jutarnji sastanak (kao video poziv)

Dugme **Morning stand-up** otvara sastanak preko celog ekrana, u stilu Teams-a:

- **Pločice učesnika** (šest agenata i ti). Učesnici ulaze jedan po jedan. Oko onoga ko govori svetli prsten sa
  talasima, a pored imena se pomeraju stubići zvuka. Agent koji ima pitanje za tebe drži **podignutu ruku**.
- Agenti se javljaju **redom i predaju reč jedan drugom** („Qualifier, ti nastavljaš.“). Izveštaj svakog nastaje
  direktno iz baze, bez modela, pa je brz i tačan.
- **Titlovi uživo** ispod pločica i **transkript** u panelu desno (sa radnjama koje je agent izvršio).
- **Ti učestvuješ kad hoćeš:** mikrofon prekida onoga ko govori i sluša tebe. Kad završiš, izgovoreno ide agentu kome je
  upućeno: po imenu („Writer, napiši…“), po temi (projekti → Project lead, poruke → Writer…), a kratak odgovor („može“)
  onome ko je pitao. Klik na pločicu se obraća baš tom agentu. Može i kucanjem u panelu.
- Agent odgovara **naglas**, zna šta je do tada rečeno na sastanku i može da izvrši zadatak svojim alatima.
- Kontrole dole: mikrofon, jezik koji govoriš (SR/EN), zvuk, titlovi, transkript, **Next** i **Leave**.

### Jezik

Sav tekst na sajtu je na engleskom, pa i imena agenata (Scout, Qualifier, Writer, Inbox, Meetings, Project lead).
Prekidač **Agents speak: Serbian / English** određuje samo jezik kojim agenti govore i odgovaraju.

### Glas

Zvuk se pravi **na serveru** (`POST /agents/tts`) i kešira, pa svako ko koristi aplikaciju čuje iste glasove, bez
instalacije kod sebe. Podešava vlasnik na Agents → **Voice**:

- **ElevenLabs** (preporučeno, najprirodniji glas, srpski i engleski): model `eleven_v4_turbo` (podržava srpski, pola
  kredita po znaku; menja se preko `ELEVENLABS_MODEL`). Pri čuvanju ključa Scoutline čita glasove sa naloga i dodeljuje
  po jedan svakom agentu (naizmenično muški i ženski). Besplatan nivo ima 10k kredita mesečno; za poslovnu upotrebu
  ElevenLabs traži plaćeni plan (Starter, sa komercijalnom licencom). Ključ može i kao `ELEVENLABS_API_KEY`.
- **Azure Speech**: `sr-Latn-RS-NicholasNeural` i `SophieNeural` (razlika među agentima visinom i brzinom); na engleskom
  svaki agent ima svoj glas. Ključ i region, ili `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION`.
- **Bez ključa: glas pregledača** (`apps/web/src/lib/speech.ts`). U **Microsoft Edge-u** su to ugrađeni prirodni glasovi,
  i za srpski (Nicholas i Sophie) — sastanak ih sam bira, svakom agentu drugi (uz malu razliku u visini i brzini). U
  Chrome-u i Safari-ju ostaje osnovni glas sistema; zaglavlje sastanka tada kaže da se otvori u Edge-u.

Probano i odbačeno: Piper (jedini „srpski“ model je učen na lužičkosrpskom i zvuči loše); Meta MMS nema srpski;
ostali srpski modeli su od nepoznatih autora, pa nisu skidani.

## Kod

- `packages/shared/src/agents.ts`: uloge, alati po agentu i tekst izveštaja (SR padeži), sa testovima.
- `apps/api/src/team-agents.ts`: činjenice iz baze, alati, Agent SDK petlja, rute `/agents*`.
- `apps/web/src/components/AgentsPage.tsx`: kartice, razgovor i podešavanje glasa; `MeetingRoom.tsx`: sastanak.
- Tabele `team_agents`, `team_agent_messages`, `standups` (migracija 0026).

## Provereno / nije provereno

Provereno lokalno: testovi (usmeravanje poruka, predaja reči, SSML), izveštaj na pravim lokalnim podacima, ceo sastanak
u pregledaču (ulazak, redosled, prsten govornika, titlovi, transkript, podignuta ruka, pitanje upućeno agentu po imenu).
**Nije provereno:** razgovor preko Agent SDK-a sa alatima (lokalno nema Claude Code tokena), ElevenLabs i Azure glas (nema ključa),
zvuk i mikrofon (pregledač u Claude aplikaciji ih nema) i Docker slika sa Agent SDK-om.
