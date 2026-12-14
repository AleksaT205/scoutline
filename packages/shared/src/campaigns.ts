/**
 * Faza 21 — kampanje i učenje iz ishoda (bez mreže i baze). Kampanja = niša sa ponudom i pravilima koji leadovi joj
 * pripadaju. Učenje: iz toga kome smo se javili i ko je odgovorio izvodi se šta radi, a šta ne — bez modela, iz brojeva.
 */
export interface CampaignRules {
  countries: string[]; // ISO alpha-2; prazno = sve
  leadTypes: string[]; // tender | project | intent | hiring_signal; prazno = svi
  categories: string[]; // usluge; prazno = sve
  keywords: string[]; // bar jedna reč u naslovu, firmi ili opisu; prazno = bez uslova
  minScore: number;
}
export const EMPTY_RULES: CampaignRules = { countries: [], leadTypes: [], categories: [], keywords: [], minScore: 60 };

const list = (v: unknown, max: number, rx: RegExp) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n]/) : [])
    .map((x) => String(x).trim())
    .filter((x) => rx.test(x))
    .slice(0, max);

/** Čišćenje pravila iz forme ili API-ja. */
export function normalizeRules(v: unknown): CampaignRules {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = Number(o.minScore);
  return {
    countries: [...new Set(list(o.countries, 40, /^[a-zA-Z]{2}$/).map((c) => c.toUpperCase()))],
    leadTypes: [...new Set(list(o.leadTypes, 4, /^(tender|project|intent|hiring_signal)$/))],
    categories: [...new Set(list(o.categories, 12, /^[a-z_]{3,30}$/))],
    keywords: [...new Set(list(o.keywords, 20, /^.{2,40}$/).map((k) => k.toLowerCase()))],
    minScore: Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 60,
  };
}

export interface Funnel {
  matched: number;
  fresh: number; // još „new“
  contacted: number; // javili smo se (bilo koji dalji status)
  replied: number;
  positive: number; // odgovor „interested“
  meetings: number;
  won: number;
  lost: number;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const funnelRates = (f: Funnel) => ({ reply: pct(f.replied, f.contacted), meeting: pct(f.meetings, f.contacted), win: pct(f.won, f.contacted) });

export interface Segment {
  dimension: "country" | "type" | "category" | "source" | "score";
  value: string;
  contacted: number;
  replied: number;
  meetings: number;
  won: number;
}
export interface Insight {
  kind: "works" | "weak" | "thin";
  dimension: Segment["dimension"];
  value: string;
  text: string;
  contacted: number;
  replied: number;
}

const DIM: Record<Segment["dimension"], string> = { country: "country", type: "lead type", category: "service", source: "source", score: "score band" };

/**
 * Šta radi, a šta ne: segment sa dovoljno javljanja se poredi sa prosekom. Mali uzorci se ne tumače
 * (ispod 5 javljanja nema zaključka; „ne radi“ tek od 8 javljanja bez ijednog odgovora).
 */
export function outcomeInsights(segments: Segment[]): { overall: { contacted: number; replied: number; rate: number }; insights: Insight[] } {
  const byCountry = segments.filter((s) => s.dimension === "country");
  const contacted = byCountry.reduce((t, s) => t + s.contacted, 0);
  const replied = byCountry.reduce((t, s) => t + s.replied, 0);
  const rate = pct(replied, contacted);
  const insights: Insight[] = [];
  if (contacted < 10) {
    insights.push({ kind: "thin", dimension: "country", value: "", contacted, replied, text: `Only ${contacted} leads have been contacted so far. Patterns become reliable after a few dozen — keep sending and logging replies.` });
    return { overall: { contacted, replied, rate }, insights };
  }
  for (const s of segments) {
    if (!s.value || s.contacted < 5) continue;
    const r = pct(s.replied, s.contacted);
    if (s.replied >= 2 && r >= Math.max(rate * 1.5, rate + 10))
      insights.push({ kind: "works", dimension: s.dimension, value: s.value, contacted: s.contacted, replied: s.replied, text: `${DIM[s.dimension]} ${s.value}: ${s.replied} of ${s.contacted} replied (${r}%, average ${rate}%)${s.won ? `, ${s.won} won` : ""}. Worth more attention.` });
    else if (s.contacted >= 8 && s.replied === 0)
      insights.push({ kind: "weak", dimension: s.dimension, value: s.value, contacted: s.contacted, replied: 0, text: `${DIM[s.dimension]} ${s.value}: ${s.contacted} contacted, no replies (average ${rate}%). Consider a different offer or dropping it.` });
  }
  insights.sort((a, b) => (a.kind === b.kind ? b.contacted - a.contacted : a.kind === "works" ? -1 : 1));
  return { overall: { contacted, replied, rate }, insights: insights.slice(0, 12) };
}

/** Jedna rečenica o kampanji za agente (ide u njihova pravila). */
export function campaignBrief(c: { name: string; offer: string | null; rules: CampaignRules }): string {
  const r = c.rules;
  const target = [r.countries.length ? `countries ${r.countries.join(", ")}` : "", r.leadTypes.length ? `types ${r.leadTypes.join(", ")}` : "", r.categories.length ? `services ${r.categories.join(", ")}` : "", r.keywords.length ? `keywords ${r.keywords.join(", ")}` : "", `score ${r.minScore}+`]
    .filter(Boolean)
    .join("; ");
  return `“${c.name}” — target: ${target}.${c.offer ? ` Offer: ${c.offer.replace(/\s+/g, " ").slice(0, 300)}` : ""}`;
}
