# Agents — tim AI agenata i jutarnji sastanak (Faza 20)

**AI Ops → Agents** (`#/agents`).

## Tim

| Agent | Posao | Alati (samo nad bazom Scoutline-a) |
|---|---|---|
| **Tragač** (Scout) | traži nove leadove i njihove kontakte | search_leads, get_lead, find_contacts, add_lead_note |
| **Proverivač** (Qualifier) | proverava leadove, odbacuje slabe uz razlog | search_leads, get_lead, add_lead_note, hide_lead, set_follow_up |
| **Pisac** (Writer) | piše prve poruke za odobrenje | search_leads, get_lead, draft_outreach, list_outreach_queue |
| **Prijemni** (Inbox) | čita odgovore, predlaže sledeći korak | list_replies, get_lead, set_follow_up, add_lead_note |
| **Sastanci** (Meetings) | prati zaključke sa sastanaka i podsetnike | list_meetings, get_lead, set_follow_up, add_lead_note |
| **Vođa projekata** (Project lead) | prati projekte, rokove i zakasnele taskove | list_projects, list_overdue_tasks |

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

## Jutarnji sastanak

Dugme **Jutarnji sastanak** (SR / EN). Svaki agent se javlja redom sa izveštajem napravljenim **direktno iz baze, bez
modela**: novi leadovi i najbolji među njima, jaki leadovi bez kontakta, poruke koje čekaju odobrenje, neobrađeni
odgovori, podsetnici danas i zakasneli, aktivni projekti i zakasneli taskovi. Zato je brz, besplatan i tačan.

- Izveštaj se **čita naglas** (glas pregledača: srpski ako postoji, inače hrvatski / bosanski) i može da se utiša.
- Uz izveštaj su pitanje za tebe („Da li da tražim kontakte za njih?“) i linkovi ka leadovima, Outreach-u i projektima.
- **Odgovori** otvara razgovor sa tim agentom: kucaš ili pričaš (mikrofon, SR/EN), a odgovor se čita naglas. Agent
  izvršava zadatak svojim alatima.
- Razgovor sa bilo kojim agentom je dostupan i van sastanka (dugme **Razgovaraj**).

## Kod

- `packages/shared/src/agents.ts`: uloge, alati po agentu i tekst izveštaja (SR padeži), sa testovima.
- `apps/api/src/team-agents.ts`: činjenice iz baze, alati, Agent SDK petlja, rute `/agents*`.
- `apps/web/src/components/AgentsPage.tsx`: kartice, razgovor i sastanak glasom.
- Tabele `team_agents`, `team_agent_messages`, `standups` (migracija 0026).

## Provereno / nije provereno

Provereno lokalno: testovi, izveštaj na pravim lokalnim podacima (SR), stranica, sastanak (redom, „Sledeći“,
„Odgovori“ sa mikrofonom) i odgovor bez tokena. **Nije provereno:** razgovor preko Agent SDK-a sa alatima, jer lokalno
nema Claude Code tokena. Isto važi za čitanje naglas (pregledač u Claude aplikaciji nema zvuk) i za Docker sliku sa
Agent SDK-om. Na produkciji, gde token postoji, prvo probaj jedan razgovor („Tragaču, šta ima novo?“).
