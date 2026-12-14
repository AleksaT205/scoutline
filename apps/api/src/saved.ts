import { eq } from "drizzle-orm";
import { leadEvents, leads, type Db } from "@radar/db";

/**
 * „Saved“: lead sačuvan za kasnije. Čuva ga osoba (dugme Save) ili agent (npr. posle jutarnjeg sastanka, alat save_lead).
 * Pamti se ko i zašto; u istoriji leada ostaje zapis.
 */
export async function setLeadSaved(db: Db, leadId: string, saved: boolean, actor: string, note?: string | null): Promise<"ok" | "not_found"> {
  const [l] = await db.select({ savedAt: leads.savedAt }).from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!l) return "not_found";
  const text = note?.trim().slice(0, 500) || null;
  if (saved) {
    await db.update(leads).set({ savedAt: l.savedAt ?? new Date(), savedBy: actor.slice(0, 120), savedNote: text, updatedAt: new Date() }).where(eq(leads.id, leadId));
    await db.insert(leadEvents).values({ leadId, type: "saved", data: text ? { note: text } : null, actor });
  } else if (l.savedAt) {
    await db.update(leads).set({ savedAt: null, savedBy: null, savedNote: null, updatedAt: new Date() }).where(eq(leads.id, leadId));
    await db.insert(leadEvents).values({ leadId, type: "unsaved", data: null, actor });
  }
  return "ok";
}
