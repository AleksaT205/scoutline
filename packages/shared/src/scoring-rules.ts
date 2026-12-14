import { SERVICE_CATEGORIES } from "./categories.js";
import { EMPLOYMENT_MAX_SCORE, workForOf, type Engagement, type WorkFor } from "./engagement.js";
import { learnedBoost, type OutcomeBoost } from "./outcome-boost.js";

/**
 * Pravila ocenjivanja firme (Faza 23): šta tim radi i šta ne. Primenjuju se posle osnovne ocene (AI ili pravila),
 * bez dodatnih AI poziva, i svaka promena ocene ima razlog koji se vidi u detalju leada.
 * Podrazumevana pravila ne menjaju nijednu ocenu.
 */
export interface ScoringRules {
  wanted: Record<WorkFor, boolean>; // šta tražimo: Company, Freelance, Job ads
  targetCountries: string[]; // ISO; bonus
  allowedCountries: string[]; // ISO; ako nije prazno, ostale države (osim ciljnih) padaju
  excludedCountries: string[]; // ISO; ocena 0
  minBudgetTeam: number; // EUR; ispod (kad je budžet naveden) −10
  minBudgetFreelance: number;
  techWeDo: string[]; // bonus kad se pominju
  techWeAvoid: string[]; // ocena pada
  categories: string[]; // vrste posla koje radimo; prazno = sve
  stopPhrases: string[]; // izraz u oglasu odmah obara lead
  languages: string[]; // jezici na kojima radimo (ISO 639-1); prazno = bez provere
  learning: boolean; // učenje iz ishoda (Faza 26): ±10 najviše, od 15 ishoda po segmentu
}

export const DEFAULT_SCORING_RULES: ScoringRules = {
  wanted: { team: true, freelance: true, employment: false },
  targetCountries: [],
  allowedCountries: [],
  excludedCountries: [],
  minBudgetTeam: 0,
  minBudgetFreelance: 0,
  techWeDo: [],
  techWeAvoid: [],
  categories: [],
  stopPhrases: [],
  languages: [],
  learning: true,
};

/** Jezici koje pravila prepoznaju u oglasu („fluent German“, „Deutsch verhandlungssicher“, „français courant“…). */
export const RULE_LANGUAGES: Record<string, { label: string; names: string }> = {
  en: { label: "English", names: "english|englisch|anglais|engleski" },
  de: { label: "German", names: "german|deutsch|allemand|nemački|nemacki" },
  fr: { label: "French", names: "french|französisch|francais|français|francuski" },
  nl: { label: "Dutch", names: "dutch|niederländisch|nederlands|néerlandais|holandski" },
  es: { label: "Spanish", names: "spanish|spanisch|español|espagnol|španski" },
  it: { label: "Italian", names: "italian|italienisch|italiano|italien|italijanski" },
  pt: { label: "Portuguese", names: "portuguese|portugiesisch|português|portugais|portugalski" },
  pl: { label: "Polish", names: "polish|polnisch|polski|polonais|poljski" },
  sv: { label: "Swedish", names: "swedish|schwedisch|svenska|suédois|švedski" },
  da: { label: "Danish", names: "danish|dänisch|dansk|danois|danski" },
  no: { label: "Norwegian", names: "norwegian|norwegisch|norsk|norvégien|norveški" },
  fi: { label: "Finnish", names: "finnish|finnisch|suomi|finnois|finski" },
  cs: { label: "Czech", names: "czech|tschechisch|čeština|tchèque|češki" },
  ja: { label: "Japanese", names: "japanese|japanisch|japonais|japanski" },
  sr: { label: "Serbian / Croatian / Bosnian", names: "serbian|croatian|bosnian|srpski|hrvatski|bosanski|serbo-croatian" },
};

const uniq = (v: unknown, max: number, fn: (s: string) => string = (s) => s) =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => fn(x.trim())).filter(Boolean))].slice(0, max) : [];
const iso = (v: unknown) => uniq(v, 80, (s) => s.toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s));
const eur = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(10_000_000, Math.round(Number(v))) : 0);

export function normalizeScoringRules(input: unknown): ScoringRules {
  const v = (input ?? {}) as Partial<ScoringRules>;
  const w = (v.wanted ?? {}) as Partial<Record<WorkFor, unknown>>;
  return {
    wanted: {
      team: typeof w.team === "boolean" ? w.team : true,
      freelance: typeof w.freelance === "boolean" ? w.freelance : true,
      employment: typeof w.employment === "boolean" ? w.employment : false,
    },
    targetCountries: iso(v.targetCountries),
    allowedCountries: iso(v.allowedCountries),
    excludedCountries: iso(v.excludedCountries),
    minBudgetTeam: eur(v.minBudgetTeam),
    minBudgetFreelance: eur(v.minBudgetFreelance),
    techWeDo: uniq(v.techWeDo, 40, (s) => s.slice(0, 40)),
    techWeAvoid: uniq(v.techWeAvoid, 40, (s) => s.slice(0, 40)),
    categories: uniq(v.categories, 20).filter((c) => (SERVICE_CATEGORIES as readonly string[]).includes(c) && c !== "not_relevant"),
    stopPhrases: uniq(v.stopPhrases, 40, (s) => s.slice(0, 80)),
    languages: uniq(v.languages, 15, (s) => s.toLowerCase()).filter((l) => l in RULE_LANGUAGES),
    learning: typeof v.learning === "boolean" ? v.learning : true,
  };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Reč ili izraz kao cela reč („React“ ne hvata „Reactive“, „.NET“ i „C#“ rade). */
const word = (s: string) => new RegExp(`(^|[^\\p{L}\\p{N}+#.])${esc(s.toLowerCase())}(?=$|[^\\p{L}\\p{N}+#])`, "iu");
const LEVEL = "native|mother tongue|fluent|fluency|business[- ]level|proficient|c1|c2|muttersprach\\w*|fließend|fliessend|verhandlungssicher|courant|bilingue|langue maternelle|maternji|tečno";

export interface RuleLead {
  title: string;
  body?: string | null;
  country: string | null;
  category: string | null;
  engagement: Engagement | null;
  leadType?: string | null;
  budgetEur: number | null;
  source?: string | null; // id izvora (za učenje iz ishoda)
}
export interface RuleResult {
  score: number;
  reasons: string[]; // „+8 target country (DE)“, „−15 tech we avoid: SAP“
}

/** Izrazi se prave jednom po skupu pravila (pregled i ponovno ocenjivanje idu kroz desetine hiljada leadova). */
type Compiled = { stop: Array<[string, RegExp]>; avoid: Array<[string, RegExp]>; doTech: Array<[string, RegExp]>; foreign: Array<[string, RegExp]> };
const compiled = new WeakMap<ScoringRules, Compiled>();
function compile(rules: ScoringRules): Compiled {
  const hit = compiled.get(rules);
  if (hit) return hit;
  const c: Compiled = {
    stop: rules.stopPhrases.map((p) => [p, word(p)]),
    avoid: rules.techWeAvoid.map((t) => [t, word(t)]),
    doTech: rules.techWeDo.map((t) => [t, word(t)]),
    foreign: rules.languages.length
      ? Object.entries(RULE_LANGUAGES)
          .filter(([code]) => !rules.languages.includes(code))
          .map(([, l]) => [l.label, new RegExp(`(${LEVEL})[^.\\n]{0,40}\\b(${l.names})\\b|\\b(${l.names})\\b[^.\\n]{0,30}(${LEVEL})`, "iu")])
      : [],
  };
  compiled.set(rules, c);
  return c;
}

/** Primeni pravila na osnovnu ocenu. Redosled: obaranje (stop, isključena država, ne tražimo) pa plusevi i minusi. */
export function applyScoringRules(base: number, lead: RuleLead, rules: ScoringRules, learned?: OutcomeBoost | null): RuleResult {
  const reasons: string[] = [];
  const text = `${lead.title}\n${(lead.body ?? "").slice(0, 4000)}`;
  const country = lead.country?.toUpperCase() ?? null;
  const kind = workForOf(lead.engagement, lead.leadType);

  const cr = compile(rules);
  const stop = cr.stop.find(([, rx]) => rx.test(text))?.[0];
  if (stop) return { score: Math.min(base, 10), reasons: [`Stop phrase: “${stop}”`] };
  if (country && rules.excludedCountries.includes(country)) return { score: 0, reasons: [`Excluded country (${country})`] };

  let s = base;
  const cap = rules.wanted[kind] ? 100 : EMPLOYMENT_MAX_SCORE; // ono što ne tražimo ima najviše 30
  if (country && rules.targetCountries.includes(country)) {
    s += 8;
    reasons.push(`+8 target country (${country})`);
  } else if (country && rules.allowedCountries.length && !rules.allowedCountries.includes(country)) {
    s -= 15;
    reasons.push(`−15 country outside our list (${country})`);
  }
  const min = kind === "freelance" ? rules.minBudgetFreelance : rules.minBudgetTeam;
  if (min > 0 && lead.budgetEur && lead.budgetEur < min) {
    s -= 10;
    reasons.push(`−10 budget under €${min.toLocaleString("en")}`);
  }
  const avoidHits = cr.avoid.filter(([, rx]) => rx.test(text));
  const avoid = avoidHits.map(([t]) => t);
  if (avoid.length) {
    const inTitle = avoidHits.some(([, rx]) => rx.test(lead.title));
    const minus = Math.min(20, inTitle ? 15 + (avoid.length - 1) * 5 : 8 * avoid.length);
    s -= minus;
    reasons.push(`−${minus} tech we don't do: ${avoid.slice(0, 3).join(", ")}`);
  }
  const doTech = cr.doTech.filter(([, rx]) => rx.test(text)).map(([t]) => t);
  if (doTech.length) {
    const plus = Math.min(10, doTech.length * 3);
    s += plus;
    reasons.push(`+${plus} our stack: ${doTech.slice(0, 4).join(", ")}`);
  }
  if (rules.categories.length && lead.category && lead.category !== "not_relevant" && !rules.categories.includes(lead.category)) {
    s -= 10;
    reasons.push("−10 kind of work we don't do");
  }
  const needs = cr.foreign.find(([, rx]) => rx.test(text));
  if (needs) {
    s -= 15;
    reasons.push(`−15 asks for fluent ${needs[0]}`);
  }
  // Učenje iz ishoda (Faza 26): slični leadovi koje dobijamo ili odbacujemo
  if (rules.learning && learned) {
    const lb = learnedBoost(learned, { country, category: lead.category, source: lead.source ?? null, workFor: kind, budgetEur: lead.budgetEur });
    if (lb.points) {
      s += lb.points;
      reasons.push(...lb.reasons);
    }
  }
  const score = Math.max(0, Math.round(s));
  if (score <= cap) return { score, reasons: score === base ? [] : reasons };
  // Ograničenje: ako je ocena svejedno ostala ista, razlozi bi samo zbunjivali
  if (cap >= base) return { score: cap, reasons: cap === base ? [] : reasons };
  return { score: cap, reasons: [`Not what we look for (${kind === "team" ? "company work" : kind === "freelance" ? "freelance" : "job ad"})`] };
}

/** Razlozi koje su dodala pravila (prepoznaju se da bi se pri ponovnom ocenjivanju zamenili, a ne nagomilali). */
export const isRuleReason = (r: string) => /^([+−-]\d+ |Stop phrase:|Excluded country|Not what we look for)/.test(r);
/** Novi razlozi pravila ispred ostalih (AI / osnovnih), bez starih razloga pravila. */
export const mergeReasons = (ruleReasons: string[], why: string[] | null | undefined) => [...ruleReasons, ...(why ?? []).filter((r) => !isRuleReason(r))].slice(0, 6);

/** Kratak opis pravila za AI uputstvo (da i procena bude u istom duhu). */
export function rulesSummary(r: ScoringRules): string {
  const lines = [
    r.techWeDo.length ? `Technologies we work with: ${r.techWeDo.join(", ")}.` : "",
    r.techWeAvoid.length ? `Technologies we do NOT do (score these low): ${r.techWeAvoid.join(", ")}.` : "",
    r.targetCountries.length ? `Preferred client countries: ${r.targetCountries.join(", ")}.` : "",
    r.excludedCountries.length ? `We never work for clients in: ${r.excludedCountries.join(", ")}.` : "",
    r.languages.length ? `Working languages: ${r.languages.map((l) => RULE_LANGUAGES[l]?.label ?? l).join(", ")}.` : "",
  ].filter(Boolean);
  return lines.length ? `Team rules:\n- ${lines.join("\n- ")}` : "";
}
