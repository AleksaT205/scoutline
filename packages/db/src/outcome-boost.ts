import { eq, inArray, sql } from "drizzle-orm";
import { buildOutcomeBoost, outcomeValue, type OutcomeBoost, type OutcomeSignal, type OutcomeRow } from "@radar/shared";
import { leadCandidates, leads, rawItems, scoutPicks, settings, sources } from "./schema.js";
import type { Db } from "./index.js";

/**
 * Učenje iz ishoda (Faza 26) nad bazom: signali po leadu (status leada, Scout-ov izbor, prijave ljudi), pa
 * `buildOutcomeBoost`. Rezultat se čuva u podešavanjima („outcome_boost“) i koristi pri ocenjivanju.
 */
const WORK_FOR = sql<"team" | "freelance" | "employment">`case when ${leads.engagement} = 'freelance' then 'freelance' when ${leads.engagement} = 'employment' or (${leads.engagement} is null and ${leads.leadType} = 'hiring_signal') then 'employment' else 'team' end`;

export async function computeOutcomeBoost(db: Db, now = new Date()): Promise<OutcomeBoost> {
  const signals = new Map<string, OutcomeSignal[]>();
  const add = (id: string, s: OutcomeSignal) => signals.set(id, [...(signals.get(id) ?? []), s]);
  const byStatus = await db.select({ id: leads.id, status: leads.status }).from(leads).where(inArray(leads.status, ["replied", "meeting", "won", "lost"]));
  for (const r of byStatus) add(r.id, r.status as OutcomeSignal);
  const picks = await db.select({ id: scoutPicks.leadId, status: scoutPicks.status }).from(scoutPicks).where(inArray(scoutPicks.status, ["dismissed", "saved", "applied"]));
  for (const p of picks) add(p.id, p.status === "dismissed" ? "dismissed" : "saved_pick");
  const cands = await db.select({ id: leadCandidates.leadId, status: leadCandidates.status }).from(leadCandidates).where(inArray(leadCandidates.status, ["interview", "won", "rejected"]));
  for (const c of cands) add(c.id, c.status as OutcomeSignal);

  const ids = [...signals.keys()];
  const rows: OutcomeRow[] = [];
  for (let k = 0; k < ids.length; k += 1000) {
    const part = await db
      .select({ id: leads.id, country: leads.country, category: leads.category, source: rawItems.sourceId, sourceName: sources.name, workFor: WORK_FOR, budgetEur: leads.budgetEur })
      .from(leads)
      .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .innerJoin(sources, eq(rawItems.sourceId, sources.id))
      .where(inArray(leads.id, ids.slice(k, k + 1000)));
    for (const r of part) {
      const value = outcomeValue(signals.get(r.id) ?? []);
      if (value !== null) rows.push({ country: r.country, category: r.category, source: r.source, sourceName: r.sourceName, workFor: r.workFor, budgetEur: r.budgetEur, value });
    }
  }
  const boost = buildOutcomeBoost(rows, now);
  await db.insert(settings).values({ key: "outcome_boost", value: boost }).onConflictDoUpdate({ target: settings.key, set: { value: boost, updatedAt: new Date() } });
  return boost;
}

/** Poslednje naučeno (ili null dok se prvi put ne izračuna). */
export async function loadOutcomeBoost(db: Db): Promise<OutcomeBoost | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "outcome_boost")).limit(1);
  const v = row?.value as OutcomeBoost | undefined;
  return v && Array.isArray(v.segments) ? v : null;
}
