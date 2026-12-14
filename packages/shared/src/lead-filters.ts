import { LEAD_TYPES, type LeadType } from "./categories.js";
import { WORK_FOR, type WorkFor } from "./engagement.js";

/**
 * Filteri leadova — isti opis za stranicu i server. Stranica šalje upit (GET /leads?…), server filtrira celu bazu
 * (ne samo učitanih 1000) i vraća brojeve po državi, izvoru, tipu… (GET /leads/facets?…).
 */
export const LEAD_SORTS = ["score", "posted", "budget", "deadline", "saved"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];
export const DEADLINE_FILTERS = ["open", "7d", "30d"] as const;
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number];
/** Tržište: tier države ili „UNKNOWN“ (država nije navedena). */
export type MarketKey = "T1" | "T2" | "T3" | "DOMESTIC" | "UNKNOWN";
/** Oznaka za leadove bez države u listi država. */
export const NO_COUNTRY = "NONE";

export interface LeadQuery {
  q?: string;
  types?: LeadType[];
  workFor?: WorkFor[]; // za koga je posao: team (firma), freelance, employment (stalni posao)
  countries?: string[]; // ISO alpha-2 velikim slovima; NO_COUNTRY = nije navedena
  markets?: MarketKey[];
  sources?: string[];
  categories?: string[];
  industries?: string[];
  minScore?: number;
  minBudget?: number; // samo leadovi koji navode budžet od bar toliko
  budgetKnown?: boolean;
  remote?: boolean;
  postedHours?: number;
  deadline?: DeadlineFilter;
  status?: string; // "open" | "all" | LeadStatus
  saved?: boolean; // samo sačuvani leadovi (stranica Saved)
  sort?: LeadSort;
  limit?: number;
}

const list = (v: string | undefined) => (v ? v.split(",").map((s) => s.trim()).filter(Boolean) : undefined);
const num = (v: string | undefined) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Upit → query string (stabilan redosled, da keš prepozna isti upit). */
export function leadQueryToSearch(q: LeadQuery): string {
  const p: Array<[string, string]> = [];
  const add = (k: string, v: string | number | boolean | undefined) => {
    if (v === undefined || v === "" || v === false) return;
    p.push([k, v === true ? "1" : String(v)]);
  };
  const addList = (k: string, v: string[] | undefined) => v?.length && add(k, [...v].sort().join(","));
  add("q", q.q?.trim());
  addList("types", q.types);
  addList("workFor", q.workFor);
  addList("countries", q.countries);
  addList("markets", q.markets);
  addList("sources", q.sources);
  addList("categories", q.categories);
  addList("industries", q.industries);
  add("minScore", q.minScore || undefined);
  add("minBudget", q.minBudget || undefined);
  add("budgetKnown", q.budgetKnown);
  add("remote", q.remote);
  add("postedHours", q.postedHours || undefined);
  add("deadline", q.deadline);
  add("status", q.status);
  add("saved", q.saved);
  add("sort", q.sort && q.sort !== "score" ? q.sort : undefined);
  add("limit", q.limit);
  return p.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

/** Query string (iz servera: c.req.query) → upit. Nepoznate vrednosti se odbacuju. */
export function parseLeadQuery(get: (key: string) => string | undefined): LeadQuery {
  const types = list(get("types"))?.filter((t): t is LeadType => (LEAD_TYPES as readonly string[]).includes(t));
  const workFor = list(get("workFor"))?.filter((w): w is WorkFor => (WORK_FOR as readonly string[]).includes(w));
  const markets = list(get("markets"))?.filter((m): m is MarketKey => ["T1", "T2", "T3", "DOMESTIC", "UNKNOWN"].includes(m));
  const deadline = get("deadline");
  const sort = get("sort");
  return {
    q: get("q")?.trim().slice(0, 120) || undefined,
    types: types?.length ? types : undefined,
    workFor: workFor?.length ? workFor : undefined,
    countries: list(get("countries"))?.map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c) || c === NO_COUNTRY),
    markets: markets?.length ? markets : undefined,
    sources: list(get("sources")),
    categories: list(get("categories")),
    industries: list(get("industries")),
    minScore: num(get("minScore")),
    minBudget: num(get("minBudget")),
    budgetKnown: get("budgetKnown") === "1" || undefined,
    remote: get("remote") === "1" || undefined,
    postedHours: num(get("postedHours")),
    deadline: (DEADLINE_FILTERS as readonly string[]).includes(deadline ?? "") ? (deadline as DeadlineFilter) : undefined,
    status: get("status") || undefined,
    saved: get("saved") === "1" || undefined,
    sort: (LEAD_SORTS as readonly string[]).includes(sort ?? "") ? (sort as LeadSort) : undefined,
    limit: num(get("limit")),
  };
}

/** Grupe država za brzi izbor (jedan klik bira sve države grupe). */
export const COUNTRY_GROUPS: ReadonlyArray<{ id: string; label: string; countries: readonly string[] }> = [
  { id: "eu", label: "EU", countries: ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] },
  { id: "dach", label: "DACH", countries: ["DE", "AT", "CH"] },
  { id: "uk", label: "UK & Ireland", countries: ["GB", "IE"] },
  { id: "nordics", label: "Nordics", countries: ["SE", "NO", "DK", "FI", "IS"] },
  { id: "benelux", label: "Benelux", countries: ["BE", "NL", "LU"] },
  { id: "na", label: "North America", countries: ["US", "CA"] },
  { id: "balkans", label: "Serbia & region", countries: ["RS", "BA", "HR", "ME", "MK", "SI", "AL", "XK"] },
  { id: "baltics", label: "Baltics", countries: ["EE", "LV", "LT"] },
  { id: "apac", label: "Asia-Pacific", countries: ["AU", "NZ", "SG", "JP", "KR", "HK", "IN"] },
  { id: "mena", label: "Middle East", countries: ["AE", "SA", "QA", "IL"] },
  { id: "latam", label: "Latin America", countries: ["BR", "MX", "AR", "CL", "CO", "PE", "UY"] },
];
