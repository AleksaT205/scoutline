import { eq } from "drizzle-orm";
import { normalizeScoringRules, type ScoringRules } from "@radar/shared";
import { settings } from "./schema.js";
import type { Db } from "./index.js";

/** Pravila ocenjivanja firme (Faza 23) iz podešavanja; bez zapisa — podrazumevana. */
export async function loadScoringRules(db: Db): Promise<ScoringRules> {
  const [row] = await db.select().from(settings).where(eq(settings.key, "scoring_rules")).limit(1);
  return normalizeScoringRules(row?.value);
}
