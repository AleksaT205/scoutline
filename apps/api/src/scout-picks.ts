import { Hono, type Context, type MiddlewareHandler } from "hono";
import { desc, eq, gte } from "drizzle-orm";
import { pickToday, picksForDay, scoutPicks, type Db } from "@radar/db";
import { DISMISS_REASONS, belgradeDay } from "@radar/shared";
import { setLeadSaved } from "./saved.js";

/**
 * Faza 24 — Scout-ov dnevni izbor: 10 najboljih prilika svakog jutra (worker u 07:00 po Beogradu).
 * Stranica Today ih prikazuje sa radnjama Open, Save i Not for us; istorija je na stranici Saved.
 * Izbor se ne upisuje u Saved — tamo ide samo kad neko klikne Save.
 */
type Actor = { id: string | null; name: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function scoutPickRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();
  const actor = (c: Context) => (c.get("actor" as never) as Actor | undefined)?.name ?? "team";

  // GET /scout/picks — današnji izbor; ?day=YYYY-MM-DD za jedan dan; ?days=14 za istoriju (po danima, najnoviji prvi)
  app.get("/scout/picks", a.require("viewer"), async (c) => {
    const db = getDb();
    const days = Math.min(60, Number(c.req.query("days") ?? 0) || 0);
    if (days) {
      const since = belgradeDay(new Date(Date.now() - days * 86_400_000)).day;
      const list = await db.selectDistinct({ day: scoutPicks.day }).from(scoutPicks).where(gte(scoutPicks.day, since)).orderBy(desc(scoutPicks.day));
      return c.json({ days: await Promise.all(list.map(async ({ day }) => ({ day, picks: await picksForDay(db, day) }))) });
    }
    const day = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query("day") ?? "") ? c.req.query("day")! : belgradeDay().day;
    return c.json({ day, today: day === belgradeDay().day, picks: await picksForDay(db, day) });
  });

  // POST /scout/picks/run — „Pick now“: napravi današnji izbor ako ga još nema
  app.post("/scout/picks/run", a.require("member"), async (c) => {
    const r = await pickToday(getDb(), { actor: `Scout (agent) for ${actor(c)}` });
    return c.json({ day: r.day, created: r.created, picks: r.picks });
  });

  // PATCH /scout/picks/:id { status: saved | dismissed | applied | new, reason? }
  app.patch("/scout/picks/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Pick not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { status?: string; reason?: string };
    const status = b.status ?? "";
    if (!["saved", "dismissed", "applied", "new"].includes(status)) return c.json({ error: "Unknown status." }, 400);
    const reason = status === "dismissed" ? ((DISMISS_REASONS as readonly string[]).includes(b.reason ?? "") ? b.reason! : "not_for_us") : null;
    const db = getDb();
    const [pick] = await db
      .update(scoutPicks)
      .set({ status, dismissReason: reason, updatedBy: actor(c), updatedAt: new Date() })
      .where(eq(scoutPicks.id, id))
      .returning();
    if (!pick) return c.json({ error: "Pick not found." }, 404);
    if (status === "saved") await setLeadSaved(db, pick.leadId, true, actor(c), "From Scout's picks");
    const [row] = (await picksForDay(db, pick.day)).filter((p) => p.id === pick.id);
    return c.json({ pick: row });
  });

  return app;
}

/** Današnji izbor za agente i jutarnji sastanak (pravi ga ako ga još nema). */
export async function todaysPicks(db: Db) {
  const r = await pickToday(db, { actor: "Scout (agent)" });
  return r.picks;
}
