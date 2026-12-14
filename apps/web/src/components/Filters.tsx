import { useEffect, useMemo, useRef, useState } from "react";
import { COUNTRY_GROUPS, INDUSTRIES, NO_COUNTRY, SERVICE_CATEGORIES, WORK_FOR, workForOf, type DeadlineFilter, type LeadQuery, type LeadSort, type LeadType, type MarketKey, type WorkFor } from "@radar/shared";
import { Check, ChevronDown, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import type { UiLead } from "../data/demo";
import { CATEGORY_LABEL, TYPE_META, WORK_FOR_META, flag } from "./ui";

/**
 * Filteri na stranici Leads. Server filtrira celu bazu (GET /leads, GET /leads/facets), a isti filteri se primenjuju
 * i na učitanu listu, da promena bude odmah vidljiva dok stiže odgovor.
 * Traka: pretraga, Country, Score, Posted, Budget i „All filters“ (sve ostalo, grupisano). Na telefonu: pretraga,
 * Country, Filters, Sort; panel je list odozdo.
 */
export type Market = MarketKey;
export type SortKey = "score" | "budget" | "posted" | "source" | "deadline";

export interface FilterState {
  types: Set<LeadType>;
  workFor: Set<WorkFor>; // za koga je posao: Company (team), Freelance, Job ads (employment)
  countries: Set<string>; // prazno = sve države; NO_COUNTRY = nije navedena
  markets: Set<Market>; // prazno = sva tržišta
  sources: Set<string>;
  categories: Set<string>;
  industries: Set<string>;
  minScore: number;
  minBudget: number; // 0 = bilo koji; inače samo leadovi koji navode bar toliko
  budgetKnownOnly: boolean;
  remoteOnly: boolean;
  query: string;
  maxAgeHours: number; // 0 = bilo kada
  deadline: "" | DeadlineFilter;
  status: string; // "open" | "all" | LeadStatus
  sortBy: SortKey;
  sortDir: "asc" | "desc";
}

export interface LeadFacets {
  total: number;
  country: Record<string, number>;
  source: Record<string, number>;
  type: Record<string, number>;
  market: Record<string, number>;
  category: Record<string, number>;
  industry: Record<string, number>;
  workFor: Record<string, number>;
}

/** Podrazumevano: projekti za firmu, bez oglasa za posao. */
export const DEFAULT_TYPES: LeadType[] = ["tender", "project", "intent", "hiring_signal"];
/** Tipovi u panelu; oglasi za posao se biraju kroz „Work for → Job ads“. */
const PANEL_TYPES: LeadType[] = ["tender", "project", "intent"];
/** Podrazumevano: prilike za firmu i freelance, bez oglasa za stalni posao (Roadmap 5, Faza 22). */
export const DEFAULT_WORK_FOR: WorkFor[] = ["team", "freelance"];
const workOf = (l: UiLead) => workForOf(l.engagement ?? null, l.leadType);
const DEFAULT_SCORE = 50;

export const freshFilters = (over: Partial<FilterState> = {}): FilterState => ({
  types: new Set(DEFAULT_TYPES),
  workFor: new Set(DEFAULT_WORK_FOR),
  countries: new Set(),
  markets: new Set(),
  sources: new Set(),
  categories: new Set(),
  industries: new Set(),
  minScore: DEFAULT_SCORE,
  minBudget: 0,
  budgetKnownOnly: false,
  remoteOnly: false,
  query: "",
  maxAgeHours: 0,
  deadline: "",
  status: "open",
  sortBy: "score",
  sortDir: "desc",
  ...over,
});

export const marketOf = (l: UiLead): Market => l.tier ?? "UNKNOWN";
export const typeOf = (l: UiLead): LeadType => l.leadType ?? "hiring_signal";
const countryOf = (l: UiLead) => l.country?.toUpperCase() ?? NO_COUNTRY;
const OPEN = ["new", "contacted", "replied", "meeting"];
const matchStatus = (s: string, f: string) => (f === "all" ? s !== "hidden" : f === "open" ? OPEN.includes(s) : s === f);

/** Filteri → upit za server (isti smisao kao applyFilters). */
export function toLeadQuery(f: FilterState): LeadQuery {
  return {
    q: f.query.trim() || undefined,
    types: [...f.types],
    workFor: [...f.workFor],
    countries: [...f.countries],
    markets: [...f.markets],
    sources: [...f.sources],
    categories: [...f.categories],
    industries: [...f.industries],
    minScore: f.minScore || undefined,
    minBudget: f.minBudget || undefined,
    budgetKnown: f.budgetKnownOnly || undefined,
    remote: f.remoteOnly || undefined,
    postedHours: f.maxAgeHours || undefined,
    deadline: f.deadline || undefined,
    status: f.status,
    sort: (f.sortBy === "source" ? "score" : f.sortBy) as LeadSort,
  };
}

/** Sortiranje: bez vrednosti (npr. budžet nije naveden) uvek ide na kraj. */
export function sortLeads(list: UiLead[], by: SortKey, dir: "asc" | "desc"): UiLead[] {
  const val = (l: UiLead): number | string | null =>
    by === "score" ? l.score : by === "budget" ? (l.budgetEur || null) : by === "posted" ? (l.postedMinutesAgo === null ? null : -l.postedMinutesAgo) : by === "deadline" ? (l.deadline ? -Date.parse(l.deadline) : null) : l.source.toLowerCase();
  const m = dir === "desc" ? -1 : 1;
  return [...list].sort((a, b) => {
    const x = val(a);
    const y = val(b);
    if (x === null && y === null) return b.score - a.score;
    if (x === null) return 1;
    if (y === null) return -1;
    if (x === y) return b.score - a.score;
    return (x < y ? -1 : 1) * m;
  });
}

export function applyFilters(leads: UiLead[], f: FilterState): UiLead[] {
  const q = f.query.trim().toLowerCase();
  const now = Date.now();
  const until = f.deadline === "7d" ? now + 7 * 86_400_000 : f.deadline === "30d" ? now + 30 * 86_400_000 : Infinity;
  const list = leads.filter((l) => {
    const dl = l.deadline ? Date.parse(l.deadline) : null;
    return (
      f.types.has(typeOf(l)) &&
      f.workFor.has(workOf(l)) &&
      (!f.countries.size || f.countries.has(countryOf(l))) &&
      (!f.markets.size || f.markets.has(marketOf(l))) &&
      (!f.sources.size || f.sources.has(l.source)) &&
      (!f.categories.size || f.categories.has(l.category)) &&
      (!f.industries.size || f.industries.has(l.industry)) &&
      l.score >= f.minScore &&
      (!f.budgetKnownOnly || l.budgetEur > 0) &&
      (!f.minBudget || l.budgetEur >= f.minBudget) &&
      (!f.remoteOnly || l.remoteOk === true) &&
      (!q || `${l.title} ${l.company} ${l.city}`.toLowerCase().includes(q)) &&
      (!f.maxAgeHours || (l.postedMinutesAgo !== null && l.postedMinutesAgo <= f.maxAgeHours * 60)) &&
      (!f.deadline || (dl !== null && dl >= now && dl <= until)) &&
      matchStatus(l.status ?? "new", f.status)
    );
  });
  return sortLeads(list, f.sortBy, f.sortDir);
}

/* ---------- Pamćenje filtera (preživi osvežavanje stranice) ---------- */
const STORE = "leadFilters.v3"; // v3: „Work for“ (Faza 22) — stari sačuvani filteri se ne prenose
const SETS = ["types", "workFor", "countries", "markets", "sources", "categories", "industries"] as const;
export function loadFilters(): FilterState | null {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const o = JSON.parse(raw) as Record<string, unknown>;
    const f = freshFilters();
    for (const k of Object.keys(f) as Array<keyof FilterState>) {
      if (!(k in o)) continue;
      if ((SETS as readonly string[]).includes(k)) (f as unknown as Record<string, unknown>)[k] = new Set(o[k] as string[]);
      else if (typeof o[k] === typeof f[k]) (f as unknown as Record<string, unknown>)[k] = o[k];
    }
    return f;
  } catch {
    return null;
  }
}
export function saveFilters(f: FilterState) {
  try {
    localStorage.setItem(STORE, JSON.stringify(f, (_k, v: unknown) => (v instanceof Set ? [...v] : v)));
  } catch {
    /* privatni režim — samo ne pamtimo */
  }
}

/* ---------- Opcije ---------- */
const MARKETS: Array<{ key: Market; label: string; hint: string }> = [
  { key: "T1", label: "Tier 1", hint: "US, Canada, UK, Ireland, DACH, Benelux, Nordics, Australia, NZ, Singapore, UAE" },
  { key: "T2", label: "Tier 2", hint: "France, Italy, Spain, Portugal, Japan, Korea, Estonia, Czechia, Slovenia…" },
  { key: "T3", label: "Other countries", hint: "All other countries" },
  { key: "DOMESTIC", label: "Serbia & region", hint: "Serbia, Bosnia, Croatia, Montenegro, North Macedonia" },
  { key: "UNKNOWN", label: "Not stated", hint: "The lead does not name a country" },
];
const SCORES = [
  [0, "Any"],
  [50, "50+"],
  [70, "70+"],
  [85, "85+"],
] as const;
const POSTED = [
  [0, "Any time"],
  [24, "24 hours"],
  [72, "3 days"],
  [168, "7 days"],
  [720, "30 days"],
] as const;
const BUDGETS = [
  [0, "Any"],
  [1000, "€1k+"],
  [5000, "€5k+"],
  [20000, "€20k+"],
  [100000, "€100k+"],
] as const;
const DEADLINES = [
  ["", "Any"],
  ["open", "Still open"],
  ["7d", "Next 7 days"],
  ["30d", "Next 30 days"],
] as const;
const SORTS: Array<[SortKey, string, "asc" | "desc"]> = [
  ["score", "Score", "desc"],
  ["posted", "Newest", "desc"],
  ["budget", "Budget", "desc"],
  ["deadline", "Deadline", "desc"],
  ["source", "Source", "asc"],
];
const STATUSES = [
  ["open", "Open"],
  ["new", "New"],
  ["contacted", "Contacted"],
  ["replied", "Replied"],
  ["meeting", "Meeting"],
  ["won", "Won"],
  ["lost", "Lost"],
  ["hidden", "Hidden"],
  ["all", "All"],
] as const;

let regionNames: Intl.DisplayNames | null = null;
export function countryName(code: string) {
  if (code === NO_COUNTRY) return "Not stated";
  try {
    regionNames ??= new Intl.DisplayNames(["en"], { type: "region" });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}
const cap = (s: string) => (s === "saas" ? "SaaS" : s).replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const labelOf = <T extends readonly (readonly [number | string, string])[]>(list: T, v: number | string) => list.find(([k]) => k === v)?.[1] ?? String(v);
const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  if (n.has(v)) n.delete(v);
  else n.add(v);
  return n;
};
const fmt = (n: number) => n.toLocaleString("en");

/* ---------- Delovi ---------- */
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", off);
      window.removeEventListener("keydown", esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
}

const toolBtn = (active: boolean) =>
  `inline-flex h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[15px] transition-colors ${active ? "border-accent/50 bg-accent-soft text-fg" : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg"}`;

/** Padajući filter u traci: naziv + trenutna vrednost, × poništava. */
function FilterMenu({ label, value, active, children, onClear, align = "left", block, width = "w-60" }: { label: string; value: string; active: boolean; children: (close: () => void) => React.ReactNode; onClear?: () => void; align?: "left" | "right"; block?: boolean; width?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(open, ref, () => setOpen(false));
  return (
    <div ref={ref} className={`relative ${block ? "min-w-0 flex-1" : ""}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open} className={`${toolBtn(active)} ${block ? "w-full justify-between" : ""}`}>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className={`${active ? "text-muted" : "text-faint"} ${block && active ? "hidden md:inline" : ""}`}>{label}</span>
          <span className={`max-w-[160px] truncate text-fg ${active ? "font-medium" : ""}`}>{value}</span>
        </span>
        {active && onClear ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={`Clear ${label} filter`}
            onClick={(e) => {
              e.stopPropagation();
              onClear();
              setOpen(false);
            }}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), e.stopPropagation(), onClear())}
            className="-mr-1 grid size-[20px] place-items-center rounded-full text-muted hover:bg-accent/20 hover:text-fg"
          >
            <X size={12} strokeWidth={2.5} />
          </span>
        ) : (
          <ChevronDown size={14} className={`shrink-0 text-faint transition-transform ${open ? "rotate-180" : ""}`} />
        )}
      </button>
      {open && (
        <div className={`absolute z-40 mt-1.5 max-w-[calc(100vw-32px)] rounded-xl border border-line bg-surface p-1 shadow-float ${align === "right" ? "right-0" : "left-0"} ${width}`} role="listbox">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function Option({ selected, onClick, children, count, icon }: { selected: boolean; onClick: () => void; children: React.ReactNode; count?: number; icon?: React.ReactNode }) {
  return (
    <button type="button" role="option" aria-selected={selected} onClick={onClick} className="flex min-h-[38px] w-full items-center gap-2.5 rounded-md px-2 text-left text-[15px] text-muted hover:bg-surface-2 hover:text-fg">
      <span className={`grid size-[18px] shrink-0 place-items-center rounded ${selected ? "bg-accent text-white" : "border border-line-2"}`}>{selected && <Check size={12} strokeWidth={3} />}</span>
      {icon}
      <span className={`min-w-0 flex-1 truncate ${selected ? "text-fg" : ""}`}>{children}</span>
      {count !== undefined && <span className="num text-[13px] text-faint">{fmt(count)}</span>}
    </button>
  );
}

/** Čip-prekidač — isti na Leads i Pipeline. */
export function FilterChip({ on, onClick, title, children, count }: { on: boolean; onClick: () => void; title?: string; children: React.ReactNode; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`inline-flex h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[13px] transition-colors ${on ? "border-accent/55 bg-accent-soft font-medium text-fg" : "border-line bg-surface text-muted hover:bg-surface-2 hover:text-fg"}`}
    >
      {children}
      {count !== undefined && <span className="num text-[12px] font-normal text-faint">{fmt(count)}</span>}
    </button>
  );
}

function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-3 py-1 text-left text-[15px]">
      <span className={on ? "text-fg" : "text-muted"}>{children}</span>
      <span className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${on ? "bg-accent" : "bg-line-2"}`}>
        <span className={`absolute top-[3px] size-4 rounded-full bg-white shadow transition-all ${on ? "left-[19px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-4 last:border-b-0">
      <div className="mb-2.5 flex items-center gap-2">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** Lista sa pretragom i štikliranjem (države, izvori). */
function Picker({ options, selected, onToggle, placeholder, maxH = "max-h-[264px]" }: { options: Array<{ key: string; label: string; count?: number; icon?: React.ReactNode }>; selected: Set<string>; onToggle: (k: string) => void; placeholder: string; maxH?: string }) {
  const [q, setQ] = useState("");
  const shown = options.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase()) || o.key.toLowerCase() === q.toLowerCase());
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-bg">
      <label className="flex h-[40px] items-center gap-2 border-b border-line px-3 text-faint">
        <Search size={14} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="w-full bg-transparent text-[15px] text-fg outline-none placeholder:text-faint" aria-label={placeholder} />
        {q && (
          <button type="button" onClick={() => setQ("")} aria-label="Clear" className="text-faint hover:text-fg">
            <X size={13} />
          </button>
        )}
      </label>
      <div className={`${maxH} overflow-y-auto p-1`}>
        {shown.map((o) => (
          <Option key={o.key} selected={selected.has(o.key)} onClick={() => onToggle(o.key)} count={o.count} icon={o.icon}>
            {o.label}
          </Option>
        ))}
        {!shown.length && <div className="px-2 py-3 text-[15px] text-faint">No match</div>}
      </div>
    </div>
  );
}

/** Izbor država: grupe (EU, DACH…) jednim klikom + lista sa zastavama i brojem leadova. */
function CountryPicker({ value, onChange, counts }: { value: Set<string>; onChange: (v: Set<string>) => void; counts: Record<string, number> }) {
  const options = useMemo(() => {
    const keys = new Set([...Object.keys(counts), ...value]);
    return [...keys]
      .map((k) => ({ key: k, label: countryName(k), count: counts[k] ?? 0, icon: <span className="w-5 shrink-0 text-center text-[16px] leading-none">{k === NO_COUNTRY ? "🌍" : flag(k)}</span> }))
      .sort((a, b) => (a.key === NO_COUNTRY ? 1 : b.key === NO_COUNTRY ? -1 : b.count - a.count || a.label.localeCompare(b.label)));
  }, [counts, value]);
  const groupOn = (g: (typeof COUNTRY_GROUPS)[number]) => g.countries.every((c) => value.has(c));
  const toggleGroup = (g: (typeof COUNTRY_GROUPS)[number]) => {
    const n = new Set(value);
    if (groupOn(g)) g.countries.forEach((c) => n.delete(c));
    else g.countries.forEach((c) => n.add(c));
    onChange(n);
  };
  const groupCount = (g: (typeof COUNTRY_GROUPS)[number]) => g.countries.reduce((s, c) => s + (counts[c] ?? 0), 0);
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {COUNTRY_GROUPS.filter((g) => groupCount(g) > 0 || groupOn(g)).map((g) => (
          <FilterChip key={g.id} on={groupOn(g)} onClick={() => toggleGroup(g)} count={groupCount(g)}>
            {g.label}
          </FilterChip>
        ))}
      </div>
      <Picker options={options} selected={value} onToggle={(k) => onChange(toggle(value, k))} placeholder="Find a country…" />
    </div>
  );
}

const countriesLabel = (s: Set<string>) => (!s.size ? "All" : s.size <= 2 ? [...s].map((c) => (c === NO_COUNTRY ? "Not stated" : countryName(c))).join(", ") : `${s.size} countries`);

/* ---------- Glavna traka ---------- */
export function Filters({ value, onChange, all, shown, facets }: { value: FilterState; onChange: (f: FilterState) => void; all: UiLead[]; shown: number; facets?: LeadFacets | null }) {
  const [panel, setPanel] = useState(false);
  const set = (p: Partial<FilterState>) => onChange({ ...value, ...p });

  // Brojevi: sa servera (cela baza); dok ne stignu, iz učitane liste
  const local = useMemo(() => {
    const visible = all.filter((l) => (l.status ?? "new") !== "hidden");
    const by = (key: (l: UiLead) => string) => {
      const m: Record<string, number> = {};
      for (const l of visible) m[key(l)] = (m[key(l)] ?? 0) + 1;
      return m;
    };
    return { total: shown, country: by(countryOf), source: by((l) => l.source), type: by(typeOf), market: by(marketOf), category: by((l) => l.category), industry: by((l) => l.industry), workFor: by(workOf) };
  }, [all, shown]);
  const f = facets ?? local;
  const total = facets ? facets.total : shown;

  useEffect(() => {
    if (!panel) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPanel(false);
    window.addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", esc);
      document.body.style.overflow = "";
    };
  }, [panel]);

  // Uključeni filteri kao oznake (× poništava jedan). Tip se vidi na čipovima.
  const pills: Array<{ key: string; label: string; clear: () => void }> = [
    ...(value.query ? [{ key: "q", label: `“${value.query}”`, clear: () => set({ query: "" }) }] : []),
    ...(value.countries.size ? [{ key: "country", label: countriesLabel(value.countries), clear: () => set({ countries: new Set() }) }] : []),
    ...(value.markets.size ? [{ key: "market", label: MARKETS.filter((m) => value.markets.has(m.key)).map((m) => m.label).join(", "), clear: () => set({ markets: new Set() }) }] : []),
    ...(value.minScore !== DEFAULT_SCORE ? [{ key: "score", label: `Score ${value.minScore ? `${value.minScore}+` : "any"}`, clear: () => set({ minScore: DEFAULT_SCORE }) }] : []),
    ...(value.maxAgeHours ? [{ key: "posted", label: `Posted · ${labelOf(POSTED, value.maxAgeHours)}`, clear: () => set({ maxAgeHours: 0 }) }] : []),
    ...(value.deadline ? [{ key: "deadline", label: `Deadline · ${labelOf(DEADLINES, value.deadline)}`, clear: () => set({ deadline: "" }) }] : []),
    ...(value.minBudget ? [{ key: "budget", label: `Budget ${labelOf(BUDGETS, value.minBudget)}`, clear: () => set({ minBudget: 0 }) }] : []),
    ...(value.budgetKnownOnly && !value.minBudget ? [{ key: "known", label: "Budget stated", clear: () => set({ budgetKnownOnly: false }) }] : []),
    ...(value.remoteOnly ? [{ key: "remote", label: "Remote-friendly", clear: () => set({ remoteOnly: false }) }] : []),
    ...[...value.categories].map((c) => ({ key: `cat:${c}`, label: CATEGORY_LABEL[c as keyof typeof CATEGORY_LABEL] ?? c, clear: () => set({ categories: toggle(value.categories, c) }) })),
    ...[...value.industries].map((i) => ({ key: `ind:${i}`, label: cap(i), clear: () => set({ industries: toggle(value.industries, i) }) })),
    ...[...value.sources].map((s) => ({ key: `src:${s}`, label: s, clear: () => set({ sources: toggle(value.sources, s) }) })),
    ...(value.status !== "open" ? [{ key: "status", label: `Status: ${labelOf(STATUSES, value.status)}`, clear: () => set({ status: "open" }) }] : []),
  ];
  const sameTypes =
    value.types.size === DEFAULT_TYPES.length && DEFAULT_TYPES.every((t) => value.types.has(t)) && value.workFor.size === DEFAULT_WORK_FOR.length && DEFAULT_WORK_FOR.every((w) => value.workFor.has(w));
  const reset = () => onChange(freshFilters({ sortBy: value.sortBy, sortDir: value.sortDir }));
  const quickKeys = new Set(["q", "country", "score", "posted", "budget"]);
  const panelCount = pills.filter((p) => !quickKeys.has(p.key)).length;
  const mobileCount = pills.filter((p) => p.key !== "q" && p.key !== "country").length;
  const sortLabel = `${SORTS.find(([k]) => k === value.sortBy)?.[1] ?? "Score"} ${value.sortDir === "desc" ? "↓" : "↑"}`;

  return (
    <div className="mb-3 rounded-xl border border-line bg-surface">
      {/* Red 1: pretraga i najčešći filteri */}
      <div className="flex flex-wrap items-center gap-2 p-2.5">
        <label className="flex h-[40px] min-w-0 flex-1 basis-full items-center gap-2 rounded-lg border border-line bg-bg px-3 text-faint focus-within:border-accent/55 md:basis-60">
          <Search size={16} className="shrink-0" />
          <input value={value.query} onChange={(e) => set({ query: e.target.value })} placeholder="Search title, company, city…" className="w-full min-w-0 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint" aria-label="Search leads" />
          {value.query && (
            <button onClick={() => set({ query: "" })} className="grid size-[24px] shrink-0 place-items-center rounded text-faint hover:text-fg" aria-label="Clear search">
              <X size={14} />
            </button>
          )}
        </label>
        <div className="flex min-w-0 flex-1 gap-2 md:flex-none md:flex-wrap">
          <FilterMenu block label="Country" value={countriesLabel(value.countries)} active={value.countries.size > 0} onClear={() => set({ countries: new Set() })} width="w-[340px]">
            {() => (
              <div className="p-1.5">
                <CountryPicker value={value.countries} onChange={(countries) => set({ countries })} counts={f.country} />
              </div>
            )}
          </FilterMenu>
          <div className="hidden gap-2 md:flex">
            <FilterMenu label="Score" value={labelOf(SCORES, value.minScore)} active={value.minScore !== DEFAULT_SCORE} onClear={() => set({ minScore: DEFAULT_SCORE })} width="w-44">
              {(close) =>
                SCORES.map(([k, l]) => (
                  <Option key={k} selected={value.minScore === k} onClick={() => (set({ minScore: k }), close())}>
                    {k === 70 ? "70+ · good" : k === 85 ? "85+ · best" : k ? l : "Any score"}
                  </Option>
                ))
              }
            </FilterMenu>
            <FilterMenu label="Posted" value={labelOf(POSTED, value.maxAgeHours)} active={!!value.maxAgeHours} onClear={() => set({ maxAgeHours: 0 })} width="w-44">
              {(close) =>
                POSTED.map(([k, l]) => (
                  <Option key={k} selected={value.maxAgeHours === k} onClick={() => (set({ maxAgeHours: k }), close())}>
                    {k ? `Last ${l}` : l}
                  </Option>
                ))
              }
            </FilterMenu>
            <FilterMenu label="Budget" value={labelOf(BUDGETS, value.minBudget)} active={!!value.minBudget} onClear={() => set({ minBudget: 0 })} width="w-44" align="right">
              {(close) =>
                BUDGETS.map(([k, l]) => (
                  <Option key={k} selected={value.minBudget === k} onClick={() => (set({ minBudget: k }), close())}>
                    {k ? l : "Any budget"}
                  </Option>
                ))
              }
            </FilterMenu>
          </div>
          <button type="button" onClick={() => setPanel(true)} aria-haspopup="dialog" className={`${toolBtn(panelCount > 0)} shrink-0`}>
            <SlidersHorizontal size={15} />
            <span className="md:hidden">Filters</span>
            <span className="hidden md:inline">All filters</span>
            {(panelCount > 0 || mobileCount > 0) && (
              <>
                <span className="num grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[12px] font-semibold text-white md:hidden">{mobileCount}</span>
                {panelCount > 0 && <span className="num hidden h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[12px] font-semibold text-white md:grid">{panelCount}</span>}
              </>
            )}
          </button>
          <div className="md:hidden">
            <FilterMenu label="Sort" value={sortLabel} active={value.sortBy !== "score" || value.sortDir !== "desc"} align="right" width="w-52">
              {(close) =>
                SORTS.map(([k, l, dir]) => (
                  <Option key={k} selected={value.sortBy === k} onClick={() => (set({ sortBy: k, sortDir: value.sortBy === k ? (value.sortDir === "desc" ? "asc" : "desc") : dir }), close())}>
                    {l}
                    {value.sortBy === k ? (value.sortDir === "desc" ? " ↓" : " ↑") : ""}
                  </Option>
                ))
              }
            </FilterMenu>
          </div>
        </div>
      </div>

      {/* Red 2: za koga je posao (firma, freelance, oglasi za posao) i broj rezultata */}
      <div className="flex items-center gap-1.5 border-t border-line px-2.5 py-2">
        <div className="-my-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto py-1 [scrollbar-width:none]" role="group" aria-label="Work for">
          {WORK_FOR.map((w) => (
            <FilterChip key={w} on={value.workFor.has(w)} onClick={() => set({ workFor: toggle(value.workFor, w) })} title={WORK_FOR_META[w].hint} count={f.workFor[w] ?? 0}>
              {WORK_FOR_META[w].label}
            </FilterChip>
          ))}
        </div>
        <span className="shrink-0 whitespace-nowrap pl-2 text-[15px] text-muted" aria-live="polite">
          <span className="num font-semibold text-fg">{fmt(total)}</span> {total === 1 ? "lead" : "leads"}
        </span>
      </div>

      {/* Red 3: šta je uključeno */}
      {(pills.length > 0 || !sameTypes) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-2.5 py-2">
          {pills.map((p) => (
            <button key={p.key} onClick={p.clear} className="inline-flex h-[30px] max-w-full items-center gap-1.5 rounded-full bg-accent-soft pl-3 pr-2 text-[13px] text-fg hover:bg-danger/10" title="Remove this filter">
              <span className="max-w-[220px] truncate">{p.label}</span> <X size={12} className="shrink-0 text-muted" />
            </button>
          ))}
          <button onClick={reset} className="ml-auto inline-flex h-[30px] items-center gap-1.5 rounded-md px-2 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
            <RotateCcw size={12} /> Reset filters
          </button>
        </div>
      )}

      {/* Panel „All filters“: računar — fioka sa desne strane; telefon — list odozdo */}
      {panel && (
        <>
          <div className="fixed inset-0 z-50 bg-black/40" onClick={() => setPanel(false)} aria-hidden />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filters"
            className="fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t border-line bg-surface shadow-float sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:border-l sm:border-t-0"
          >
            <div className="flex items-center gap-2 border-b border-line px-5 py-3">
              <span className="text-[18px] font-semibold">Filters</span>
              <button onClick={() => setPanel(false)} className="-mr-2 ml-auto grid size-[40px] place-items-center rounded-lg text-muted hover:bg-surface-2" aria-label="Close filters">
                <X size={18} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <Section title="Work for">
                <div className="flex flex-wrap gap-1.5">
                  {WORK_FOR.map((w) => (
            <FilterChip key={w} on={value.workFor.has(w)} onClick={() => set({ workFor: toggle(value.workFor, w) })} title={WORK_FOR_META[w].hint} count={f.workFor[w] ?? 0}>
              {WORK_FOR_META[w].label}
            </FilterChip>
          ))}
                </div>
              </Section>
              <Section title="Type">
                <div className="flex flex-wrap gap-1.5">
                  {PANEL_TYPES.map((t) => (
                    <FilterChip key={t} on={value.types.has(t)} onClick={() => set({ types: toggle(value.types, t) })} title={TYPE_META[t].hint} count={f.type[t] ?? 0}>
                      {TYPE_META[t].label}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Status">
                <div className="flex flex-wrap gap-1.5">
                  {STATUSES.map(([k, l]) => (
                    <FilterChip key={k} on={value.status === k} onClick={() => set({ status: k })}>
                      {l}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Country" aside={value.countries.size ? <button className="text-[13px] text-accent" onClick={() => set({ countries: new Set() })}>Clear</button> : null}>
                <CountryPicker value={value.countries} onChange={(countries) => set({ countries })} counts={f.country} />
              </Section>
              <Section title="Market" aside={value.markets.size ? <button className="text-[13px] text-accent" onClick={() => set({ markets: new Set() })}>Clear</button> : null}>
                <div className="flex flex-wrap gap-1.5">
                  {MARKETS.map((m) => (
                    <FilterChip key={m.key} on={value.markets.has(m.key)} onClick={() => set({ markets: toggle(value.markets, m.key) })} title={m.hint} count={f.market[m.key] ?? 0}>
                      {m.label}
                    </FilterChip>
                  ))}
                </div>
                <div className="mt-3">
                  <Toggle on={value.remoteOnly} onChange={(remoteOnly) => set({ remoteOnly })}>
                    Remote-friendly only
                  </Toggle>
                </div>
              </Section>
              <Section title="Score">
                <div className="flex flex-wrap gap-1.5">
                  {SCORES.map(([k, l]) => (
                    <FilterChip key={k} on={value.minScore === k} onClick={() => set({ minScore: k })}>
                      {l}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Budget">
                <div className="flex flex-wrap gap-1.5">
                  {BUDGETS.map(([k, l]) => (
                    <FilterChip key={k} on={value.minBudget === k} onClick={() => set({ minBudget: k })}>
                      {l}
                    </FilterChip>
                  ))}
                </div>
                <div className="mt-3">
                  <Toggle on={value.budgetKnownOnly || !!value.minBudget} onChange={(budgetKnownOnly) => set({ budgetKnownOnly, minBudget: budgetKnownOnly ? value.minBudget : 0 })}>
                    Only leads with a stated budget
                  </Toggle>
                </div>
              </Section>
              <Section title="Posted">
                <div className="flex flex-wrap gap-1.5">
                  {POSTED.map(([k, l]) => (
                    <FilterChip key={k} on={value.maxAgeHours === k} onClick={() => set({ maxAgeHours: k })}>
                      {l}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Deadline">
                <div className="flex flex-wrap gap-1.5">
                  {DEADLINES.map(([k, l]) => (
                    <FilterChip key={k} on={value.deadline === k} onClick={() => set({ deadline: k })}>
                      {l}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Service">
                <div className="flex flex-wrap gap-1.5">
                  {SERVICE_CATEGORIES.filter((c) => c !== "not_relevant" && ((f.category[c] ?? 0) > 0 || value.categories.has(c))).map((c) => (
                    <FilterChip key={c} on={value.categories.has(c)} onClick={() => set({ categories: toggle(value.categories, c) })} count={f.category[c] ?? 0}>
                      {CATEGORY_LABEL[c]}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Industry">
                <div className="flex flex-wrap gap-1.5">
                  {INDUSTRIES.filter((i) => (f.industry[i] ?? 0) > 0 || value.industries.has(i)).map((i) => (
                    <FilterChip key={i} on={value.industries.has(i)} onClick={() => set({ industries: toggle(value.industries, i) })} count={f.industry[i] ?? 0}>
                      {cap(i)}
                    </FilterChip>
                  ))}
                </div>
              </Section>
              <Section title="Source" aside={value.sources.size ? <button className="text-[13px] text-accent" onClick={() => set({ sources: new Set() })}>Clear</button> : null}>
                <Picker
                  options={Object.entries(f.source)
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, n]) => ({ key: k, label: k, count: n }))}
                  selected={value.sources}
                  onToggle={(k) => set({ sources: toggle(value.sources, k) })}
                  placeholder="Find a source…"
                  maxH="max-h-[220px]"
                />
              </Section>
            </div>
            <div className="flex items-center gap-2 border-t border-line px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
              <button type="button" onClick={reset} className="inline-flex h-[40px] items-center gap-1.5 rounded-lg px-3 text-[15px] text-muted hover:bg-surface-2 hover:text-fg">
                <RotateCcw size={14} /> Reset
              </button>
              <button type="button" onClick={() => setPanel(false)} className="ml-auto inline-flex h-[44px] items-center rounded-lg bg-fg px-5 text-[15px] font-medium text-bg hover:opacity-90">
                Show <span className="num mx-1.5">{fmt(total)}</span> {total === 1 ? "lead" : "leads"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
