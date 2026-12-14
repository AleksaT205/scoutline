import { and, eq, gte, ilike, inArray, isNull, ne, or, type SQL } from "drizzle-orm";
import { normalizeRules, type CampaignRules } from "@radar/shared";
import { campaigns, leads, rawItems } from "./schema.js";
import type { Db } from "./index.js";

const esc = (k: string) => k.replace(/[%_\\]/g, (m) => `\\${m}`);

/** Uslovi koji lead svrstavaju u kampanju (Faza 21; koriste ih API, agenti i Scout-ov dnevni izbor). */
export function campaignWhere(rules: CampaignRules): SQL[] {
  const w: SQL[] = [ne(leads.status, "hidden"), isNull(leads.duplicateOf), gte(leads.score, rules.minScore)];
  if (rules.countries.length) w.push(inArray(leads.country, rules.countries));
  if (rules.leadTypes.length) w.push(inArray(leads.leadType, rules.leadTypes as Array<"tender">));
  if (rules.categories.length) w.push(inArray(leads.category, rules.categories as Array<"mobile">));
  if (rules.keywords.length) w.push(or(...rules.keywords.flatMap((k) => [ilike(rawItems.title, `%${esc(k)}%`), ilike(rawItems.companyName, `%${esc(k)}%`), ilike(rawItems.body, `%${esc(k)}%`)]))!);
  return w;
}

/** Koji od datih leadova odgovaraju nekoj aktivnoj kampanji. */
export async function leadsInActiveCampaigns(db: Db, ids: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ids.length) return out;
  const rows = await db.select().from(campaigns).where(eq(campaigns.status, "active")).limit(8);
  for (const c of rows) {
    const hit = await db
      .select({ id: leads.id })
      .from(leads)
      .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .where(and(inArray(leads.id, ids), ...campaignWhere(normalizeRules(c.rules))));
    hit.forEach((h) => out.add(h.id));
  }
  return out;
}
