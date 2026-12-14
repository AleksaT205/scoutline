/**
 * Učenje iz ishoda (Faza 26): šta tim dobije ili odbaci menja ocene sličnih leadova — malo, postepeno i sa razlogom.
 *
 * Ishod jednog leada je jedan broj (najjači signal koji ima):
 *   won +1 · sastanak / intervju +0.75 · odgovor +0.5 · sačuvan iz Scout-ovog izbora +0.25
 *   izgubljen −0.5 · odbijen kandidat −0.5 · „Not for us“ −1
 * Segment (država, vrsta posla, izvor, za koga je posao, raspon budžeta) se poredi sa prosekom svih ishoda.
 * Segment utiče tek kad ima bar 15 ishoda, najviše ±6, a ukupno na jedan lead najviše ±10.
 * Postojeći „What works“ (campaigns.ts) gleda samo stopu odgovora na poslate poruke; ovo gleda sve signale.
 */
export const LEARN_MIN_OUTCOMES = 15;
export const LEARN_MAX_TOTAL = 10;
const LEARN_MAX_SEGMENT = 6;

export type OutcomeSignal = "won" | "meeting" | "interview" | "replied" | "saved_pick" | "lost" | "rejected" | "dismissed";
const VALUE: Record<OutcomeSignal, number> = { won: 1, meeting: 0.75, interview: 0.75, replied: 0.5, saved_pick: 0.25, lost: -0.5, rejected: -0.5, dismissed: -1 };

/** Najjači signal leada (izričito „Not for us“ pobeđuje sve ostalo osim dobijenog posla). */
export function outcomeValue(signals: OutcomeSignal[]): number | null {
  if (!signals.length) return null;
  if (signals.includes("won")) return VALUE.won;
  if (signals.includes("dismissed")) return VALUE.dismissed;
  return signals.map((s) => VALUE[s]).sort((a, b) => Math.abs(b) - Math.abs(a))[0]!;
}

export const LEARN_DIMENSIONS = ["country", "category", "source", "workFor", "budget"] as const;
export type LearnDimension = (typeof LEARN_DIMENSIONS)[number];

export interface OutcomeRow {
  country: string | null;
  category: string | null;
  source: string | null; // id izvora
  sourceName?: string | null;
  workFor: "team" | "freelance" | "employment";
  budgetEur: number | null;
  value: number; // outcomeValue
}
export interface LearnedSegment {
  dimension: LearnDimension;
  value: string;
  label: string;
  n: number;
  mean: number;
  boost: number; // poeni za lead iz ovog segmenta
}
export interface OutcomeBoost {
  computedAt: string;
  outcomes: number;
  mean: number;
  segments: LearnedSegment[]; // samo oni sa boost ≠ 0
  largest: number; // najveći segment (za poruku „još nema dovoljno“)
}

export const budgetBand = (eur: number | null | undefined) => (!eur ? "none" : eur < 1000 ? "<1k" : eur < 5000 ? "1-5k" : eur < 20000 ? "5-20k" : "20k+");
const BUDGET_LABEL: Record<string, string> = { none: "no stated budget", "<1k": "budget under €1k", "1-5k": "budget €1–5k", "5-20k": "budget €5–20k", "20k+": "budget €20k+" };
const valueOf = (r: Pick<OutcomeRow, "country" | "category" | "source" | "workFor" | "budgetEur">, d: LearnDimension): string | null =>
  d === "country" ? r.country : d === "category" ? r.category : d === "source" ? r.source : d === "workFor" ? r.workFor : budgetBand(r.budgetEur);

export function buildOutcomeBoost(rows: OutcomeRow[], now = new Date()): OutcomeBoost {
  const n = rows.length;
  const mean = n ? rows.reduce((t, r) => t + r.value, 0) / n : 0;
  const segments: LearnedSegment[] = [];
  let largest = 0;
  for (const d of LEARN_DIMENSIONS) {
    const groups = new Map<string, OutcomeRow[]>();
    for (const r of rows) {
      const v = valueOf(r, d);
      if (!v) continue;
      groups.set(v, [...(groups.get(v) ?? []), r]);
    }
    for (const [v, list] of groups) {
      largest = Math.max(largest, list.length);
      if (list.length < LEARN_MIN_OUTCOMES) continue;
      const m = list.reduce((t, r) => t + r.value, 0) / list.length;
      // Razlika od proseka, ublažena kad je segment mali (15 ishoda daje polovinu, 45 tri četvrtine)
      const raw = (m - mean) * 12 * (list.length / (list.length + LEARN_MIN_OUTCOMES));
      const boost = Math.max(-LEARN_MAX_SEGMENT, Math.min(LEARN_MAX_SEGMENT, Math.round(raw)));
      if (!boost) continue;
      const label = d === "country" ? v : d === "category" ? v.replace(/_/g, " ") : d === "source" ? (list[0]!.sourceName ?? v) : d === "workFor" ? (v === "team" ? "company work" : v) : BUDGET_LABEL[v] ?? v;
      segments.push({ dimension: d, value: v, label, n: list.length, mean: Math.round(m * 100) / 100, boost });
    }
  }
  segments.sort((a, b) => Math.abs(b.boost) - Math.abs(a.boost) || b.n - a.n);
  return { computedAt: now.toISOString(), outcomes: n, mean: Math.round(mean * 100) / 100, segments, largest };
}

/** Koliko naučeno pomera ocenu jednog leada (najviše ±10) i zašto. */
export function learnedBoost(boost: OutcomeBoost | null | undefined, lead: Pick<OutcomeRow, "country" | "category" | "source" | "workFor" | "budgetEur">): { points: number; reasons: string[] } {
  if (!boost?.segments.length) return { points: 0, reasons: [] };
  const hits = boost.segments.filter((s) => valueOf(lead, s.dimension) === s.value);
  if (!hits.length) return { points: 0, reasons: [] };
  const sum = hits.reduce((t, s) => t + s.boost, 0);
  const points = Math.max(-LEARN_MAX_TOTAL, Math.min(LEARN_MAX_TOTAL, sum));
  if (!points) return { points: 0, reasons: [] };
  const top = [...hits].sort((a, b) => Math.abs(b.boost) - Math.abs(a.boost))[0]!;
  const what = hits.length === 1 ? `${top.label} ${top.boost > 0 ? "does better" : "does worse"} than average (${top.n} outcomes)` : `${hits.map((h) => h.label).slice(0, 3).join(", ")} vs. average`;
  return { points, reasons: [`${points > 0 ? "+" : "−"}${Math.abs(points)} learned: ${what}`] };
}
