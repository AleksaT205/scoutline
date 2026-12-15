/**
 * Faza 20 — tim agenata: uloge, ko koje alate sme da koristi i tekst jutarnjeg izveštaja (EN/SR) iz činjenica iz baze.
 * Bez mreže i baze (koriste ga API i web). Izveštaj se pravi iz brojeva, ne iz modela — brz je, besplatan i tačan.
 */
export const TEAM_AGENT_IDS = ["scout", "qualifier", "writer", "inbox", "meetings", "pm"] as const;
export type AgentId = (typeof TEAM_AGENT_IDS)[number];

export interface AgentDef {
  id: AgentId;
  name: { en: string; sr: string };
  role: { en: string; sr: string };
  color: string; // Tailwind klasa za oznaku
  tools: string[];
}

export const TEAM_AGENTS: AgentDef[] = [
  { id: "scout", name: { en: "Scout", sr: "Tragač" }, role: { en: "Finds new leads and their contacts", sr: "Traži nove leadove i njihove kontakte" }, color: "bg-sky-500", tools: ["todays_picks", "best_leads", "search_leads", "get_lead", "find_contacts", "add_lead_note", "save_lead", "list_talent", "match_talent", "propose_candidate"] },
  { id: "qualifier", name: { en: "Qualifier", sr: "Proverivač" }, role: { en: "Checks leads and drops weak ones with a reason", sr: "Proverava leadove i odbacuje slabe uz razlog" }, color: "bg-amber-500", tools: ["todays_picks", "best_leads", "search_leads", "get_lead", "add_lead_note", "hide_lead", "set_follow_up", "save_lead", "list_talent", "match_talent", "propose_candidate"] },
  { id: "writer", name: { en: "Writer", sr: "Pisac" }, role: { en: "Writes first emails and proposals for approval", sr: "Piše prve poruke i ponude za odobrenje" }, color: "bg-violet-500", tools: ["todays_picks", "best_leads", "search_leads", "get_lead", "draft_outreach", "list_outreach_queue", "save_lead", "list_talent", "get_talent", "match_talent", "save_tailored_cv", "prepare_application"] },
  { id: "inbox", name: { en: "Inbox", sr: "Prijemni" }, role: { en: "Reads replies and suggests the next step", sr: "Čita odgovore i predlaže sledeći korak" }, color: "bg-emerald-500", tools: ["list_replies", "get_lead", "set_follow_up", "add_lead_note", "save_lead"] },
  { id: "meetings", name: { en: "Meetings", sr: "Sastanci" }, role: { en: "Keeps meeting outcomes and follow-ups on track", sr: "Prati zaključke sa sastanaka i podsetnike" }, color: "bg-rose-500", tools: ["list_meetings", "get_lead", "set_follow_up", "add_lead_note", "save_lead"] },
  { id: "pm", name: { en: "Project lead", sr: "Vođa projekata" }, role: { en: "Watches projects, deadlines and overdue tasks", sr: "Prati projekte, rokove i zakasnele taskove" }, color: "bg-slate-500", tools: ["list_projects", "list_overdue_tasks"] },
];

export const teamAgentDef = (id: string) => TEAM_AGENTS.find((a) => a.id === id) ?? null;

/** Činjenice za jutarnji izveštaj (API ih računa iz baze). */
export interface StandupFacts {
  scout: { newLeads: number; top: Array<{ id: string; title: string; company: string | null; score: number }>; contactsFound: number };
  qualifier: { strongWithoutContacts: number; staleContacted: number };
  writer: { draftsWaiting: number; strongWithoutEmail: number };
  inbox: { unhandled: number; interested: number; latest: { from: string; cls: string; leadTitle: string | null } | null };
  meetings: { lastWeek: number; dueFollowUps: number; overdueFollowUps: number };
  pm: { activeProjects: number; overdueTasks: number; doneYesterday: number };
}

export interface StandupReport {
  agentId: AgentId;
  name: string;
  text: string;
  needsYou: string | null;
  links: Array<{ label: string; href: string }>;
}

const n = (x: number, en: [string, string], sr: [string, string, string], lang: "en" | "sr") => {
  if (lang === "en") return `${x} ${x === 1 ? en[0] : en[1]}`;
  const m10 = x % 10;
  const m100 = x % 100;
  return `${x} ${m10 === 1 && m100 !== 11 ? sr[0] : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? sr[1] : sr[2]}`;
};

/** „Aktivan je 1 projekat“ / „Aktivna su 3 projekta“ / „Aktivno je 5 projekata“. */
function srActive(x: number): string {
  const m10 = x % 10;
  const m100 = x % 100;
  if (m10 === 1 && m100 !== 11) return `Aktivan je ${x} projekat`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `Aktivna su ${x} projekta`;
  return `Aktivno je ${x} projekata`;
}

/** Tekst izveštaja svakog agenta, redom, na engleskom ili srpskom. */
export function standupReports(f: StandupFacts, lang: "en" | "sr"): StandupReport[] {
  const L = lang === "sr";
  const lead = (x: number) => n(x, ["lead", "leads"], ["lead", "leada", "leadova"], lang);
  const out: StandupReport[] = [];
  const name = (id: AgentId) => teamAgentDef(id)!.name.en; // imena agenata su uvek na engleskom, kao i ostatak sajta

  const top = f.scout.top[0];
  out.push({
    agentId: "scout",
    name: name("scout"),
    text: f.scout.newLeads
      ? L
        ? `Od juče imamo ${lead(f.scout.newLeads)}.${top ? ` Najbolji je ${top.company ? `iz firme ${top.company}, ` : ""}sa ocenom ${top.score}.` : ""}${f.scout.contactsFound ? ` Za ${lead(f.scout.contactsFound)} sam našao kontakte.` : ""}`
        : `Since yesterday we have ${lead(f.scout.newLeads)}.${top ? ` The best one ${top.company ? `is from ${top.company}, with` : "has"} a score of ${top.score}.` : ""}${f.scout.contactsFound ? ` I found contacts for ${lead(f.scout.contactsFound)}.` : ""}`
      : L
        ? "Od juče nema novih leadova. Izvori rade, proveriću ponovo tokom dana."
        : "No new leads since yesterday. Sources are running; I'll check again during the day.",
    needsYou: null,
    links: f.scout.top.slice(0, 3).map((t) => ({ label: `${t.score} · ${t.company ?? t.title}`.slice(0, 60), href: `#/?lead=${t.id}` })),
  });

  out.push({
    agentId: "qualifier",
    name: name("qualifier"),
    text:
      f.qualifier.strongWithoutContacts || f.qualifier.staleContacted
        ? L
          ? `${f.qualifier.strongWithoutContacts ? `${lead(f.qualifier.strongWithoutContacts)} sa ocenom 70+ još nema kontakt. ` : ""}${f.qualifier.staleContacted ? `${lead(f.qualifier.staleContacted)} čeka odgovor duže od nedelju dana.` : ""}`.trim()
          : `${f.qualifier.strongWithoutContacts ? `${lead(f.qualifier.strongWithoutContacts)} scoring 70+ still ${f.qualifier.strongWithoutContacts === 1 ? "has" : "have"} no contact. ` : ""}${f.qualifier.staleContacted ? `${lead(f.qualifier.staleContacted)} ${f.qualifier.staleContacted === 1 ? "has" : "have"} been waiting for a reply for over a week.` : ""}`.trim()
        : L
          ? "Sve jake leadove smo obradili, nema zaostalih."
          : "All strong leads are handled; nothing is left behind.",
    needsYou: f.qualifier.strongWithoutContacts ? (L ? "Da li da tražim kontakte za njih?" : "Shall I look up their contacts?") : null,
    links: [{ label: "Leads", href: "#/" }],
  });

  out.push({
    agentId: "writer",
    name: name("writer"),
    text: L
      ? `${f.writer.draftsWaiting ? `${n(f.writer.draftsWaiting, ["", ""], ["poruka čeka", "poruke čekaju", "poruka čeka"], "sr")} tvoje odobrenje.` : "Nijedna poruka ne čeka odobrenje."}${f.writer.strongWithoutEmail ? ` ${lead(f.writer.strongWithoutEmail)} sa kontaktom još nema poruku.` : ""}`
      : `${f.writer.draftsWaiting ? `${n(f.writer.draftsWaiting, ["message is", "messages are"], ["", "", ""], "en")} waiting for your approval.` : "No messages are waiting for approval."}${f.writer.strongWithoutEmail ? ` ${lead(f.writer.strongWithoutEmail)} with a contact ${f.writer.strongWithoutEmail === 1 ? "has" : "have"} no email yet.` : ""}`,
    needsYou: f.writer.draftsWaiting ? (L ? "Odobri ili izmeni poruke u Outreach-u." : "Approve or edit them in Outreach.") : f.writer.strongWithoutEmail ? (L ? "Da napišem nacrte?" : "Shall I write drafts?") : null,
    links: [{ label: "Outreach", href: "#/outreach" }],
  });

  const latest = f.inbox.latest;
  out.push({
    agentId: "inbox",
    name: name("inbox"),
    text: f.inbox.unhandled
      ? L
        ? `Imamo ${n(f.inbox.unhandled, ["", ""], ["neobrađen odgovor", "neobrađena odgovora", "neobrađenih odgovora"], "sr")}${f.inbox.interested ? `, od toga ${f.inbox.interested} zainteresovan${f.inbox.interested === 1 ? "" : "ih"}` : ""}.${latest ? " Pogledaj ga u transkriptu ili u odgovorima." : ""}`
        : `We have ${n(f.inbox.unhandled, ["unhandled reply", "unhandled replies"], ["", "", ""], "en")}${f.inbox.interested ? `, ${f.inbox.interested} of them interested` : ""}.${latest ? " You can read it in the transcript or under Replies." : ""}`
      : L
        ? "Nema novih odgovora."
        : "No new replies.",
    needsYou: f.inbox.interested ? (L ? "Zainteresovanima treba odgovor danas." : "The interested ones need an answer today.") : null,
    links: [{ label: "Replies", href: "#/outreach?tab=replies" }],
  });

  out.push({
    agentId: "meetings",
    name: name("meetings"),
    text: L
      ? `${f.meetings.lastWeek ? `Ove nedelje smo imali ${n(f.meetings.lastWeek, ["", ""], ["sastanak", "sastanka", "sastanaka"], "sr")}.` : "Ove nedelje nije bilo sastanaka."}${f.meetings.dueFollowUps ? ` Danas je na redu ${n(f.meetings.dueFollowUps, ["", ""], ["podsetnik", "podsetnika", "podsetnika"], "sr")}.` : ""}${f.meetings.overdueFollowUps ? ` ${n(f.meetings.overdueFollowUps, ["", ""], ["podsetnik kasni", "podsetnika kasne", "podsetnika kasni"], "sr")}.` : ""}`
      : `${f.meetings.lastWeek ? `We had ${n(f.meetings.lastWeek, ["meeting", "meetings"], ["", "", ""], "en")} this week.` : "No meetings this week."}${f.meetings.dueFollowUps ? ` ${n(f.meetings.dueFollowUps, ["follow-up is", "follow-ups are"], ["", "", ""], "en")} due today.` : ""}${f.meetings.overdueFollowUps ? ` ${n(f.meetings.overdueFollowUps, ["follow-up is", "follow-ups are"], ["", "", ""], "en")} overdue.` : ""}`,
    needsYou: f.meetings.overdueFollowUps ? (L ? "Pogledaj zakasnele podsetnike u Pipeline-u." : "Check the overdue follow-ups in Pipeline.") : null,
    links: [{ label: "Meetings", href: "#/meetings" }, { label: "Pipeline", href: "#/pipeline" }],
  });

  out.push({
    agentId: "pm",
    name: name("pm"),
    text: L
      ? `${f.pm.activeProjects ? `${srActive(f.pm.activeProjects)}.` : "Nema aktivnih projekata."}${f.pm.doneYesterday ? ` Juče je završeno ${n(f.pm.doneYesterday, ["", ""], ["task", "taska", "taskova"], "sr")}.` : ""}${f.pm.overdueTasks ? ` ${n(f.pm.overdueTasks, ["", ""], ["task kasni", "taska kasne", "taskova kasni"], "sr")} sa rokom.` : " Nijedan task ne kasni."}`
      : `${f.pm.activeProjects ? `${n(f.pm.activeProjects, ["project is", "projects are"], ["", "", ""], "en")} active.` : "No active projects."}${f.pm.doneYesterday ? ` ${n(f.pm.doneYesterday, ["task was", "tasks were"], ["", "", ""], "en")} finished yesterday.` : ""}${f.pm.overdueTasks ? ` ${n(f.pm.overdueTasks, ["task is", "tasks are"], ["", "", ""], "en")} past the due date.` : " Nothing is overdue."}`,
    needsYou: f.pm.overdueTasks ? (L ? "Zakasneli taskovi traže odluku: novi rok ili pomoć." : "Overdue tasks need a decision: a new date or help.") : null,
    links: [{ label: "Projects", href: "#/delivery" }],
  });

  return out.map((r) => ({ ...r, text: r.text.replace(/\s+/g, " ").trim() }));
}

// ── Sastanak uživo (Faza 20b) ────────────────────────────────────────────────

/**
 * Kako se agentu obraćamo po imenu. Imena su engleska (Scout, Writer…), a prepoznavanje govora na srpskom ih zapiše
 * po izgovoru („Skaute“, „Rajter“, „Kvalifajer“, „Inboks“, „Projekt lid“) — zato su tu i ti oblici, sa padežima.
 * Granice reči su po Unicode slovima (JavaScript-ov \b ne zna za č, ć, đ, š, ž).
 */
const named = (alts: string) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})(?![\\p{L}\\p{N}])`, "iu");
const MENTIONS: Record<AgentId, RegExp> = {
  scout: named("traga[čc]\\p{L}*|scout\\p{L}*|sk[ao]ut\\p{L}*|skaud\\p{L}*"),
  qualifier: named("proveriva[čc]\\p{L}*|qualifier\\p{L}*|kv[ao]lif[ai]j?er\\p{L}*|kvalifikator\\p{L}*"),
  writer: named("pisac|pisc[aeu]\\p{L}*|pi[sš][cč]e|writer\\p{L}*|v?rajter\\p{L}*"),
  inbox: named("prijemn\\p{L}*|inbox\\p{L}*|inboks\\p{L}*"),
  meetings: named("sastanc\\p{L}*|sastanak\\p{L}*|meetings?|miting\\p{L}*"),
  pm: named("vo[đd]j?[aeou]\\p{L}*|project\\s+lead\\p{L}*|pro(?:d?ž|j)ek\\p{L}*\\s+l[ie]a?d\\p{L}*|lid\\p{L}*\\s+projek\\p{L}*|pm"),
};
const TOPICS: Array<[AgentId, RegExp]> = [
  ["writer", /\b(napiši|napisi|poruk\w*|mejl\w*|mail\w*|email\w*|ponud\w*|nacrt\w*|draft\w*|write|proposal)\b/i],
  ["inbox", /\b(odgovor\w*|odgovoril\w*|repl(y|ies)|javil\w*|bounce)\b/i],
  ["pm", /\b(projek\w*|task\w*|rok\w*|kasn\w*|sprint\w*|deadline|overdue|project\w*)\b/i],
  ["qualifier", /\b(proveri\w*|ocen\w*|odbaci\w*|sakrij\w*|kvalitet\w*|score|qualif\w*|hide)\b/i],
  ["meetings", /\b(podsetni\w*|follow[- ]?up\w*|zaključ\w*|zakljuc\w*|transkript\w*)\b/i],
  ["scout", /\b(lead\w*|kontakt\w*|firm\w*|tender\w*|nađi|nadji|traži|trazi|find|contacts?|compan\w*)\b/i],
];

/** Kome je upućeno ono što je rečeno na sastanku: po imenu, pa po temi, inače onome ko je poslednji govorio. */
export function routeMeetingMessage(input: string, current: AgentId | null, enabled: readonly AgentId[] = TEAM_AGENT_IDS): AgentId {
  const text = cyrToLat(input); // prepoznavanje govora za srpski vraća ćirilicu
  const ok = (id: AgentId) => enabled.includes(id);
  // Po imenu: ako ih je više („Skaute, reci Rajteru…“), reč dobija onaj ko je prvi pomenut
  const mentioned = TEAM_AGENT_IDS.filter(ok)
    .map((id) => ({ id, at: MENTIONS[id].exec(text)?.index ?? -1 }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at)[0];
  if (mentioned) return mentioned.id;
  if (current && ok(current) && text.trim().split(/\s+/).length <= 6) return current; // kratak odgovor („da“, „može, uradi“) ide onome ko je pitao
  // Jasno tuđa tema (poruke, odgovori, projekti…) ide tom agentu. Opšta pitanja o leadovima ostaju kod onoga sa kim
  // pričaš ako on uopšte radi sa leadovima; inače (Project lead) idu Scout-u.
  const canSearch = !!current && !!TEAM_AGENTS.find((d) => d.id === current)?.tools.some((t) => t === "search_leads" || t === "get_lead");
  for (const [id, rx] of TOPICS) if ((id !== "scout" || !canSearch) && id !== current && ok(id) && rx.test(text)) return id;
  if (current && ok(current)) return current;
  for (const [id, rx] of TOPICS) if (ok(id) && rx.test(text)) return id;
  return enabled[0] ?? "scout";
}

/** Rečenica kojom agent predaje reč sledećem (da sastanak teče kao razgovor). */
export function handoffLine(next: StandupReport | undefined, lang: "en" | "sr"): string {
  if (!next) return lang === "sr" ? "To je sve od mene." : "That's all from me.";
  const sr: Record<AgentId, string> = { scout: "Scout, izvoli.", qualifier: "Qualifier, ti nastavljaš.", writer: "Writer, kako stojimo sa porukama?", inbox: "Inbox, ima li odgovora?", meetings: "Meetings, šta je sa podsetnicima?", pm: "Project lead, kako stoje projekti?" };
  const en: Record<AgentId, string> = { scout: "Scout, go ahead.", qualifier: "Qualifier, over to you.", writer: "Writer, how are the messages?", inbox: "Inbox, any replies?", meetings: "Meetings, what about follow-ups?", pm: "Project lead, how are the projects?" };
  return (lang === "sr" ? sr : en)[next.agentId];
}

/** Glas agenta za sintezu govora (Azure Speech): srpski latinica ima dva glasa, pa se razlikuju visinom i brzinom. */
export const AGENT_VOICES: Record<AgentId, { sr: [voice: string, pitch: string, rate: string]; en: [voice: string, pitch: string, rate: string] }> = {
  scout: { sr: ["sr-Latn-RS-NicholasNeural", "+0%", "+4%"], en: ["en-GB-RyanNeural", "+0%", "+2%"] },
  qualifier: { sr: ["sr-Latn-RS-SophieNeural", "+0%", "+2%"], en: ["en-GB-SoniaNeural", "+0%", "+2%"] },
  writer: { sr: ["sr-Latn-RS-NicholasNeural", "-8%", "+0%"], en: ["en-GB-ThomasNeural", "+0%", "+0%"] },
  inbox: { sr: ["sr-Latn-RS-SophieNeural", "+7%", "+5%"], en: ["en-GB-LibbyNeural", "+0%", "+3%"] },
  meetings: { sr: ["sr-Latn-RS-SophieNeural", "-7%", "+0%"], en: ["en-US-JennyNeural", "+0%", "+0%"] },
  pm: { sr: ["sr-Latn-RS-NicholasNeural", "+6%", "-2%"], en: ["en-US-GuyNeural", "+0%", "+0%"] },
};

const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** Engleske reči koje se u srpskoj rečenici izgovaraju „po naški“ (glas ih inače čita slovo po slovo ili pogrešno). */
const SR_SAY: Array<[RegExp, string]> = [
  // imena agenata: obraćanje („Qualifier, …“) pa običan oblik
  [/\bproject lead,/gi, "Vođo projekata,"], [/\bscout,/gi, "Tragaču,"], [/\bqualifier,/gi, "Proverivaču,"], [/\bwriter,/gi, "Pišče,"], [/\binbox,/gi, "Prijemni,"], [/\bmeetings,/gi, "Sastanci,"],
  [/\bproject lead\b/gi, "vođa projekata"], [/\bscout\b/gi, "tragač"], [/\bqualifier\b/gi, "proverivač"], [/\bwriter\b/gi, "pisac"], [/\binbox\b/gi, "prijemni"], [/\bmeetings\b/gi, "sastanci"],
  // delovi aplikacije i česti poslovni izrazi
  [/\boutreach(-u|-a)?\b/gi, "porukama"], [/\bpipeline(-u|-a)?\b/gi, "prodajnom toku"], [/\bfollow[- ]?ups?\b/gi, "podsetnik"], [/\bclaude code\b/gi, "klod kod"],
  [/\btaskova\b/gi, "zadataka"], [/\btaskovi\b/gi, "zadaci"], [/\btaska\b/gi, "zadatka"], [/\btask\b/gi, "zadatak"],
  [/\blead(a|u|ova|ove|ovi|ovima|om)?\b/gi, "lid$1"], [/\be-?mail(a|u|ova|ovi|om)?\b/gi, "imejl$1"], [/\bdeadline\b/gi, "rok"], [/\bmeeting\b/gi, "sastanak"], [/\bdraft\b/gi, "nacrt"],
  [/\bfeedback\b/gi, "povratna informacija"], [/\bupdate\b/gi, "novost"], [/\bscore\b/gi, "ocena"], [/\bbudget\b/gi, "budžet"], [/\bteam\b/gi, "tim"], [/\bcall\b/gi, "poziv"],
  [/\bsoftware\b/gi, "softver"], [/\bdeveloper(a|i|e)?\b/gi, "programer$1"], [/\bstartup\b/gi, "startap"], [/\bonline\b/gi, "onlajn"], [/\bremote\b/gi, "na daljinu"], [/\bweb\b/gi, "veb"],
  [/\bapp\b/gi, "aplikacija"], [/\bok\b/gi, "okej"], [/\bAI\b/g, "veštačka inteligencija"], [/\bIT\b/g, "aj ti"], [/\bAPI\b/g, "a pe i"], [/\bCRM\b/g, "ce er em"], [/\bB2B\b/g, "be tu be"],
  // tehnologije i poslovi (glas ih inače sriče ili čita po srpskom pravopisu)
  [/\bfull[- ]?stack\b/gi, "ful stek"], [/\bfront[- ]?end\b/gi, "frontend"], [/\bback[- ]?end\b/gi, "bekend"], [/\bsmart contracts?\b/gi, "pametni ugovori"], [/\bblockchain\b/gi, "blokčejn"], [/\bweb3\b/gi, "veb tri"],
  [/\bfreelance(r|ri|ra)?\b/gi, "frilens$1"], [/\bengineer\b/gi, "inženjer"], [/\bmanager\b/gi, "menadžer"], [/\bdesign\b/gi, "dizajn"], [/\bcloud\b/gi, "klaud"], [/\bmachine learning\b/gi, "mašinsko učenje"],
  [/\bReact Native\b/gi, "riekt nejtiv"], [/\bReact\b/gi, "riekt"], [/\bNode(\.js)?\b/gi, "noud"], [/\bNext(\.js)?\b/g, "nekst"], [/\bTypeScript\b/gi, "tajpskript"], [/\bJavaScript\b/gi, "džavaskript"], [/\bPython\b/gi, "pajton"], [/\bJava\b/g, "džava"],
  [/\.NET\b/g, "dot net"], [/\bDevOps\b/gi, "devops"], [/\bSolana\b/gi, "solana"], [/\bEthereum\b/gi, "iterijum"], [/\bDeFi\b/gi, "difaj"], [/\bOpenAI\b/gi, "open ej aj"], [/\bChatGPT\b/gi, "čet dži pi ti"],
  [/\bLLM\b/g, "el el em"], [/\bRAG\b/g, "rag"], [/\bSaaS\b/gi, "sas"], [/\bMVP\b/g, "em vi pi"], [/\bCV\b/g, "si vi"], [/\bCEO\b/g, "si i o"], [/\bCTO\b/g, "si ti o"], [/\bAWS\b/g, "a ve es"], [/\bUX\b/g, "ju iks"], [/\bUI\b/g, "ju aj"],
  [/\bSenior\b/gi, "senior"], [/\bJunior\b/gi, "džunior"], [/\bTalent(-u|-a)?\b/g, "ljudima"], [/\bCampaigns?\b/g, "kampanje"], [/\bSaved\b/g, "sačuvano"], [/\bToday\b/g, "danas"],
  [/(\d+)\s*\+/g, "$1 i više"], [/(\d+)\s*%/g, "$1 posto"], [/€\s?(\d[\d.,]*)\s?k\b/gi, "$1 hiljada evra"], [/€\s?(\d[\d.,]*)/g, "$1 evra"], [/[„“”"]/g, ""],
];

/** Tekst pripremljen za izgovor (titlovi i transkript ostaju originalni). */
export function speechText(text: string, lang: "en" | "sr"): string {
  let t = text.replace(/https?:\/\/\S+/g, "").replace(/[*_#`]/g, "").replace(/\(([^)]{0,80})\)/g, ", $1,").replace(/\s+/g, " ").trim();
  if (lang === "sr") for (const [rx, to] of SR_SAY) t = t.replace(rx, to);
  return t.slice(0, 1500);
}

/** SSML za jednog agenta. Tekst se čisti od oznaka i linkova koji se ne izgovaraju. */
export function agentSsml(agentId: AgentId, text: string, lang: "en" | "sr"): string {
  const [voice, pitch, rate] = AGENT_VOICES[agentId][lang];
  const locale = voice.split("-").slice(0, -1).join("-");
  const clean = speechText(text, lang);
  return `<speak version='1.0' xml:lang='${locale}'><voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}'>${xml(clean)}</prosody></voice></speak>`;
}

const CYR: Record<string, string> = {
  a: "а", b: "б", c: "ц", č: "ч", ć: "ћ", d: "д", đ: "ђ", e: "е", f: "ф", g: "г", h: "х", i: "и", j: "ј", k: "к", l: "л", m: "м", n: "н", o: "о", p: "п", r: "р", s: "с", š: "ш",
  t: "т", u: "у", v: "в", z: "з", ž: "ж", q: "к", w: "в", x: "кс", y: "и", ü: "и", ö: "е", ä: "е", ß: "с",
};
const DIGRAPH: Record<string, string> = { lj: "љ", nj: "њ", dž: "џ" };

/** Srpska latinica → ćirilica, za glasove koji čitaju samo ćirilicu (npr. Edge „Никола“ i „Софија“). Čuva velika slova. */
export function latToCyr(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    const di = DIGRAPH[two.toLowerCase()];
    if (di) {
      out += two[0] !== two[0]!.toLowerCase() ? di.toUpperCase() : di;
      i++;
      continue;
    }
    const ch = text[i]!;
    const low = ch.toLowerCase();
    const c = CYR[low];
    out += c === undefined ? ch : ch !== low ? c.charAt(0).toUpperCase() + c.slice(1) : c;
  }
  return out;
}

const LAT: Record<string, string> = { љ: "lj", њ: "nj", џ: "dž", ...Object.fromEntries(Object.entries(CYR).filter(([k]) => !"qwxyüöäß".includes(k)).map(([lat, cyr]) => [cyr, lat])) };

/** Srpska ćirilica → latinica (prepoznavanje govora u pregledaču vraća ćirilicu). Čuva velika slova. */
export function cyrToLat(text: string): string {
  let out = "";
  for (const ch of text) {
    const low = ch.toLowerCase();
    const l = LAT[low];
    out += l === undefined ? ch : ch !== low ? l.charAt(0).toUpperCase() + l.slice(1) : l;
  }
  return out;
}
