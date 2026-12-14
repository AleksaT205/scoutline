import { rankLeadsNow, type RankInput, type RankResult } from "./lead-rank.js";

/**
 * Scout-ov dnevni izbor (Faza 24): 5 glavnih i do 15 dodatnih prilika, istim rangiranjem kao `best_leads`.
 * - samo posao za firmu (team) i freelance; stalni posao nikad
 * - bez leadova koji su bili u izboru poslednjih 7 dana i bez onih koje je tim odbacio
 * - bar jedan posao za firmu i bar jedan freelance, kad postoje
 * - jedna firma najviše jednom
 */
export const PICKS_PER_DAY = 20;
/** Prvih pet su glavni izbor; ostali su dodatni (vide se kad se lista pomeri). */
export const PICKS_MAIN = 5;
export const PICK_REPEAT_DAYS = 7;
export const DISMISS_REASONS = ["wrong_tech", "small_budget", "wrong_country", "not_for_us"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];
export const DISMISS_LABEL: Record<DismissReason, string> = { wrong_tech: "Wrong tech", small_budget: "Budget too small", wrong_country: "Wrong country", not_for_us: "Not for us" };

export type PickCandidate = RankInput & { id: string; company?: string | null; workFor: "team" | "freelance" | "employment" };

export function choosePicks<T extends PickCandidate>(candidates: T[], opts: { exclude?: Set<string>; now?: number; size?: number } = {}): Array<{ lead: T; rank: RankResult }> {
  const size = opts.size ?? PICKS_PER_DAY;
  const pool = candidates.filter((c) => c.workFor !== "employment" && !opts.exclude?.has(c.id));
  const ranked = rankLeadsNow(pool, { now: opts.now, limit: Math.max(size * 8, 40), perCompany: 1 });
  const picks = ranked.slice(0, size);
  // Raznovrsnost: ako u izabranima nema neke od dve vrste, najbolji takav zamenjuje poslednjeg od vrste kojih ima više
  for (const kind of ["freelance", "team"] as const) {
    if (picks.some((p) => p.lead.workFor === kind)) continue;
    const best = ranked.find((p) => p.lead.workFor === kind);
    if (!best) continue;
    const other = kind === "freelance" ? "team" : "freelance";
    const idx = picks.map((p) => p.lead.workFor).lastIndexOf(other);
    if (idx >= 0 && picks.filter((p) => p.lead.workFor === other).length > 1) picks[idx] = best;
    else if (picks.length < size) picks.push(best);
  }
  return picks.sort((a, b) => b.rank.points - a.rank.points);
}

/** Dan po Beogradu (YYYY-MM-DD) i sat — izbor se pravi u 07:00 po beogradskom vremenu. */
export function belgradeDay(at = new Date()): { day: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Belgrade", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(at).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
