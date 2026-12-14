import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, desc, eq, gte, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { campaigns, leads, outreachReplies, rawItems, sources, type Db } from "@radar/db";
import { campaignBrief, funnelRates, normalizeRules, outcomeInsights, type CampaignRules, type Funnel, type Segment } from "@radar/shared";

/**
 * Faza 21 — kampanje i učenje iz ishoda. Kampanja ne „drži“ leadove: pripadaju joj svi koji odgovaraju pravilima, pa se
 * levak (poklopljeni → javili se → odgovorili → sastanak → dobijeno) računa uživo. Uvidi porede segmente sa prosekom.
 */
type Actor = { id: string | null; name: string; role: string };
const actorOf = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esc = (k: string) => k.replace(/[%_\\]/g, (m) => `\\${m}`);

/** Uslovi koji lead svrstavaju u kampanju (koriste ih i alati agenata). */
export function campaignWhere(rules: CampaignRules): SQL[] {
  const w: SQL[] = [ne(leads.status, "hidden"), isNull(leads.duplicateOf), gte(leads.score, rules.minScore)];
  if (rules.countries.length) w.push(inArray(leads.country, rules.countries));
  if (rules.leadTypes.length) w.push(inArray(leads.leadType, rules.leadTypes as Array<"tender">));
  if (rules.categories.length) w.push(inArray(leads.category, rules.categories as Array<"mobile">));
  if (rules.keywords.length) w.push(or(...rules.keywords.flatMap((k) => [ilike(rawItems.title, `%${esc(k)}%`), ilike(rawItems.companyName, `%${esc(k)}%`), ilike(rawItems.body, `%${esc(k)}%`)]))!);
  return w;
}

const n = (cond: SQL) => sql<number>`count(*) filter (where ${cond})::int`;
const FUNNEL = {
  matched: sql<number>`count(*)::int`,
  fresh: n(sql`${leads.status} = 'new'`),
  contacted: n(sql`${leads.status} in ('contacted','replied','meeting','won','lost')`),
  replied: n(sql`${leads.status} in ('replied','meeting','won')`),
  meetings: n(sql`${leads.status} in ('meeting','won')`),
  won: n(sql`${leads.status} = 'won'`),
  lost: n(sql`${leads.status} = 'lost'`),
  positive: sql<number>`count(*) filter (where exists (select 1 from ${outreachReplies} r where r.lead_id = ${leads.id} and r.class = 'interested'))::int`,
};

async function funnel(db: Db, rules: CampaignRules): Promise<Funnel> {
  const [row] = await db.select(FUNNEL).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(and(...campaignWhere(rules)));
  return row ?? { matched: 0, fresh: 0, contacted: 0, replied: 0, positive: 0, meetings: 0, won: 0, lost: 0 };
}

/** Aktivne kampanje kao kratak opis za agente. */
export async function campaignBriefs(db: Db): Promise<string[]> {
  const rows = await db.select().from(campaigns).where(eq(campaigns.status, "active")).orderBy(desc(campaigns.updatedAt)).limit(8);
  return rows.map((c) => `${campaignBrief({ name: c.name, offer: c.offer, rules: normalizeRules(c.rules) })}${c.notes ? ` Rules: ${c.notes.replace(/\s+/g, " ").slice(0, 300)}` : ""}`);
}

/** Koji od datih leadova odgovaraju nekoj aktivnoj kampanji (za rangiranje „najbolje sada“). */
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

/** Pravila kampanje po imenu ili id-ju (za alat agenata). */
export async function campaignRulesFor(db: Db, nameOrId: string): Promise<CampaignRules | null> {
  const rows = await db.select().from(campaigns).limit(50);
  const q = nameOrId.trim().toLowerCase();
  const hit = rows.find((c) => c.id === q || c.name.toLowerCase() === q) ?? rows.find((c) => c.name.toLowerCase().includes(q));
  return hit ? normalizeRules(hit.rules) : null;
}

export function campaignRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();

  app.get("/campaigns", a.require("viewer"), async (c) => {
    const db = getDb();
    const rows = await db.select().from(campaigns).orderBy(desc(campaigns.updatedAt));
    const items = await Promise.all(
      rows.map(async (r) => {
        const rules = normalizeRules(r.rules);
        const f = await funnel(db, rules);
        return { ...r, rules, funnel: f, rates: funnelRates(f) };
      }),
    );
    // Tri broja za sve: pozitivni odgovori, sastanci, dobijeni poslovi
    const [all] = await db.select(FUNNEL).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(and(ne(leads.status, "hidden"), isNull(leads.duplicateOf)));
    return c.json({ campaigns: items, totals: all });
  });

  // Pregled pravila pre čuvanja: koliko leadova bi kampanja obuhvatila
  app.post("/campaigns/preview", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { rules?: unknown };
    const rules = normalizeRules(b.rules);
    return c.json({ rules, funnel: await funnel(getDb(), rules) });
  });

  const parse = (b: Record<string, unknown>) => ({
    name: typeof b.name === "string" ? b.name.trim().slice(0, 120) : "",
    offer: typeof b.offer === "string" ? b.offer.trim().slice(0, 2000) || null : null,
    notes: typeof b.notes === "string" ? b.notes.trim().slice(0, 2000) || null : null,
    status: b.status === "paused" ? "paused" : "active",
    rules: normalizeRules(b.rules) as unknown as Record<string, unknown>,
  });

  app.post("/campaigns", a.require("member"), async (c) => {
    const v = parse((await c.req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!v.name) return c.json({ error: "Give the campaign a name." }, 400);
    const [row] = await getDb().insert(campaigns).values({ ...v, createdBy: actorOf(c).name }).returning();
    return c.json({ campaign: row }, 201);
  });

  app.put("/campaigns/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Campaign not found." }, 404);
    const v = parse((await c.req.json().catch(() => ({}))) as Record<string, unknown>);
    if (!v.name) return c.json({ error: "Give the campaign a name." }, 400);
    const [row] = await getDb().update(campaigns).set({ ...v, updatedAt: new Date() }).where(eq(campaigns.id, id)).returning();
    return row ? c.json({ campaign: row }) : c.json({ error: "Campaign not found." }, 404);
  });

  app.delete("/campaigns/:id", a.require("owner"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Campaign not found." }, 404);
    await getDb().delete(campaigns).where(eq(campaigns.id, id));
    return c.json({ ok: true });
  });

  // Detalj: levak + najbolji sledeći leadovi (novi, najbolja ocena) + oni koji čekaju odgovor
  app.get("/campaigns/:id", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Campaign not found." }, 404);
    const db = getDb();
    const [row] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!row) return c.json({ error: "Campaign not found." }, 404);
    const rules = normalizeRules(row.rules);
    const where = campaignWhere(rules);
    const pick = (extra: SQL, order: SQL) =>
      db
        .select({ id: leads.id, title: rawItems.title, company: rawItems.companyName, country: leads.country, score: leads.score, status: leads.status, type: leads.leadType, budgetEur: leads.budgetEur, source: sources.name })
        .from(leads)
        .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
        .innerJoin(sources, eq(rawItems.sourceId, sources.id))
        .where(and(...where, extra))
        .orderBy(order)
        .limit(15);
    const f = await funnel(db, rules);
    return c.json({
      campaign: { ...row, rules, funnel: f, rates: funnelRates(f) },
      next: await pick(sql`${leads.status} = 'new'`, sql`${leads.score} desc nulls last, ${rawItems.postedAt} desc nulls last`),
      active: await pick(sql`${leads.status} in ('contacted','replied','meeting')`, sql`${leads.updatedAt} desc`),
    });
  });

  // Učenje iz ishoda: segmenti (zemlja, tip, usluga, izvor, ocena) → šta radi, šta ne
  app.get("/insights/outcomes", a.require("viewer"), async (c) => {
    const db = getDb();
    const touched = sql`${leads.status} in ('contacted','replied','meeting','won','lost')`;
    const cols = {
      contacted: sql<number>`count(*)::int`,
      replied: n(sql`${leads.status} in ('replied','meeting','won')`),
      meetings: n(sql`${leads.status} in ('meeting','won')`),
      won: n(sql`${leads.status} = 'won'`),
    };
    const group = async (dimension: Segment["dimension"], expr: SQL): Promise<Segment[]> => {
      const rows = await db
        .select({ value: sql<string>`coalesce(${expr}::text, '')`, ...cols })
        .from(leads)
        .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
        .innerJoin(sources, eq(rawItems.sourceId, sources.id))
        .where(touched)
        .groupBy(expr)
        .orderBy(sql`count(*) desc`)
        .limit(25);
      return rows.map((r) => ({ dimension, ...r }));
    };
    const segments = [
      ...(await group("country", sql`${leads.country}`)),
      ...(await group("type", sql`${leads.leadType}`)),
      ...(await group("category", sql`${leads.category}`)),
      ...(await group("source", sql`${sources.name}`)),
      ...(await group("score", sql`case when ${leads.score} >= 85 then '85+' when ${leads.score} >= 70 then '70-84' when ${leads.score} >= 55 then '55-69' else 'under 55' end`)),
    ];
    return c.json({ ...outcomeInsights(segments), segments });
  });

  return app;
}
