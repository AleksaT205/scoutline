/**
 * Vrsta angažmana (Faza 22): za koga je posao.
 * - team: klijent traži spoljni tim, agenciju ili izvođača — na tome rade radnici firme (i svaki tender)
 * - freelance: konkretan, ograničen posao za jednog čoveka
 * - employment: stalno zaposlenje — nije prilika, najviše slab signal da firma raste
 * - unknown: ne zna se (npr. vest o investiciji)
 *
 * Čista funkcija, bez AI-a: koristi je worker pri unosu, ocenjivanje (kad AI ne odgovori) i jednokratno popunjavanje.
 */
export const ENGAGEMENTS = ["team", "freelance", "employment", "unknown"] as const;
export type Engagement = (typeof ENGAGEMENTS)[number];
/** Šta se bira u filteru „Work for“: Company (team i nepoznato), Freelance, Job ads (employment). */
export const WORK_FOR = ["team", "freelance", "employment"] as const;
export type WorkFor = (typeof WORK_FOR)[number];
export const workForOf = (e: Engagement | null | undefined, leadType?: string | null): WorkFor =>
  e === "freelance" ? "freelance" : e === "employment" || (!e && leadType === "hiring_signal") ? "employment" : "team";

/** Izvori na kojima je svaki posao freelance. */
const FREELANCE_SOURCES = /^(freelancer|codeur|email-(upwork|pph|malt|freelancer|guru|contra))$/;
/** Oglasne table za zaposlenje: bez znakova ugovora, oglas je stalni posao. */
const JOB_BOARDS = /^(cryptojobslist|cryptocurrencyjobs|himalayas|arbeitnow(-ch)?|jobicy|remoteok|wwr|remotive|hn|workingnomads|helloworld|startit-jobs|email-linkedin)$/;

// Klijent jasno traži spoljni tim (ne „mi smo agencija i zapošljavamo“) — važi svuda
const TEAM_ASK = new RegExp(
  [
    String.raw`(looking for|seeking|need|hire|hiring|searching for|want)\s+(an?\s+)?(experienced\s+|reliable\s+|small\s+)?(software\s+|development\s+|dev\s+|web\s+|app\s+|digital\s+|it\s+)?(agency|agencies|vendor|studio|dev shop|dedicated (development )?team|development (team|partner|company|firm)|software (team|partner|company|firm|house)|outsourcing (partner|company|team))(?![-\s]*(player|member|mate|lead|oriented|spirit|culture))`,
    String.raw`agencies\s+(are\s+)?welcome|open to agencies|agencies (can|may) apply`,
    String.raw`\b(rfp|rfq|request for (proposal|quotation)|statement of work)\b`,
    String.raw`(agentur gesucht|externen? (dienstleister|partner|team) gesucht|dienstleister gesucht|wir suchen (eine agentur|einen (externen )?dienstleister)|recherche (une )?agence|cherch\w* (une )?(agence|prestataire)|tra[žz]imo agencij\w*|tra[žz]imo (spoljn\w* )?(tim|firm\w*) (za|koj))`,
  ].join("|"),
  "i",
);
// Reči koje to obično znače, osim kad ih firma koristi da opiše sebe u oglasu za posao (zato ne važe na oglasnim tablama)
const TEAM_HINT = /\b(outsourc\w*|staff augmentation|team augmentation|nearshor\w*|dedicated (development )?team|development partner|technology partner|white[- ]label|sub-?contract\w*|external (team|provider|supplier|vendor)|auftragnehmer|prestataire|sous-traitan\w*|spoljn\w* (tim|saradnik|firm)\w*|agencij\w*)\b/i;
// Ugovor / ograničen posao
const CONTRACT = new RegExp(
  [
    String.raw`freelanc\w*|freiberuf\w*|ind[ée]pendant|honorarn\w*|mission (freelance|courte)`,
    String.raw`independent contractor|\bcontractor\b|contract (role|position|basis|work|job|assignment|engagement)|contract[- ]to[- ]hire|\bc2c\b|corp[- ]to[- ]corp|\b1099\b|\b\d{1,2}[- ]?(month|week|mo)s?[- ]contract|on a contract`,
    String.raw`fixed[- ]price|per hour|hourly rate|\bgig\b|one[- ]off|short[- ]term project|project[- ]based|paid per project|(stunden|tages)satz|projektbasis|projektgesch[äa]ft|befristetes projekt`,
  ].join("|"),
  "i",
);
// Stalno zaposlenje
const EMPLOYMENT = new RegExp(
  [
    String.raw`full[- ]?time|permanent (role|position|contract|employment)|\bpermanent\b|festanstellung|feste? stelle|unbefristet|vollzeit|\bcdi\b|stalni radni odnos|stalno zaposlen\w*|ugovor na neodre[đd]eno`,
    String.raw`annual salary|salary range|base salary|per annum|\bp\.a\.|\bbenefits\b|401\(?k\)?|\bpto\b|paid time off|paid vacation|health insurance|dental|stock options|\bequity\b|bonus scheme|relocation (package|support|assistance)|visa sponsorship`,
    String.raw`join our team|we['’]re hiring|we are hiring|employee|our employees|career growth|career development`,
  ].join("|"),
  "i",
);

/** „Job type: Full Time“ / „Job type: Contractor“ / „Job type: Experienced, freelance“ (oglasne table to navode same). */
function jobType(body: string): WorkFor | null {
  const m = /job\s*type:\s*([^\n]{1,80})/i.exec(body.slice(0, 600));
  if (!m) return null;
  const t = m[1]!.toLowerCase();
  if (/indefinite|unbefristet|permanent|festanstellung/.test(t)) return "employment"; // „Indefinite contract“ je stalni posao
  if (/freelanc|contractor|contract\b|temporary|temp\b|interim|project/.test(t)) return "freelance";
  if (/full[- ]?time|fulltime|part[- ]?time|intern|apprentice|werkstudent|fixed term|befristet/.test(t)) return "employment";
  return null;
}

/** Plata (godišnja, mesečna) ili satnica nisu budžet projekta. */
export const SALARY_PERIOD = /(\/|\bper\b|\ba\b)\s*(hour|hr|h|day|week|month|mo|year|yr|annum|annual)\b|\b(hourly|daily|weekly|monthly|yearly|annual|annually|salary|gehalt|p\.a\.|per annum|brutto|stundensatz|tagessatz|tjm)\b/i;
export const isHourly = (salary: string | null | undefined) => !!salary && /(\/|\bper\b)\s*(hour|hr|h)\b|\bhourly\b|stundensatz/i.test(salary);
export const isPeriodicPay = (salary: string | null | undefined) => !!salary && SALARY_PERIOD.test(salary);

export interface EngagementInput {
  title: string;
  body: string;
  salaryText?: string | null;
  source?: string | null;
  leadType?: string | null;
}

/**
 * Ono što se zna sigurno, bez procene: tender, freelance platforma, vest o investiciji, naslov („Freelance“, „Contract“)
 * i vrsta posla koju oglasna tabla sama navodi („Job type: Full Time“). AI ovo ne menja.
 */
export function certainEngagement(i: EngagementInput): Engagement | null {
  if (i.leadType === "tender") return "team"; // naručilac uvek traži spoljnog dobavljača
  if (i.source && FREELANCE_SOURCES.test(i.source)) return "freelance";
  if (i.leadType === "intent") return "unknown";
  const body = i.body.slice(0, 5000);
  const team = TEAM_ASK.test(`${i.title}\n${body}`);
  if (/\b(freelanc\w*|contract(or)?|c2c|1099)\b/i.test(i.title)) return team ? "team" : "freelance";
  const jt = jobType(body);
  if (jt === "employment") return "employment"; // tabla kaže „Full Time“: „RFP“ ili „partner“ u tekstu opisuju firmu, ne traže agenciju
  if (jt === "freelance") return team ? "team" : "freelance";
  return null;
}

export function detectEngagement(i: EngagementInput): Engagement {
  const sure = certainEngagement(i);
  if (sure) return sure;
  const body = i.body.slice(0, 5000);
  const text = `${i.title}\n${body}`;
  const salary = i.salaryText ?? "";
  const board = !!i.source && JOB_BOARDS.test(i.source);
  const team = TEAM_ASK.test(text) || (!board && TEAM_HINT.test(text));
  if (team) return "team";
  const contract = CONTRACT.test(text) || isHourly(salary);
  if (contract) return "freelance";
  const yearly = /(\/|\bper\b)\s*(year|yr|annum|annual)\b|\b(annual|yearly|per annum|p\.a\.)\b/i.test(salary);
  if (yearly || EMPLOYMENT.test(text)) return "employment";
  if (board) return "employment"; // oglas za posao bez ijednog znaka ugovora
  if (i.leadType === "hiring_signal") return "employment";
  if (i.leadType === "project") return "freelance";
  return "unknown";
}

/** Tip leada usklađen sa vrstom angažmana: stalni posao je uvek „hiring_signal“, ugovor sa oglasne table je „project“. */
export function leadTypeFor(e: Engagement, current: string): string {
  if (current === "tender" || current === "intent") return current;
  if (e === "employment") return "hiring_signal";
  if (e === "team" || e === "freelance") return "project";
  return current;
}

/** Najviša ocena za stalni posao (Roadmap 5, Faza 22). */
export const EMPLOYMENT_MAX_SCORE = 30;
