import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { computeOutcomeBoost, leads, loadOutcomeBoost, loadScoringRules, rawItems, settings, type Db } from "@radar/db";
import { DEFAULT_SCORING_RULES, applyScoringRules, mergeReasons, normalizeScoringRules, type Engagement, type OutcomeBoost, type ScoringRules } from "@radar/shared";

/**
 * Faza 23 — pravila ocenjivanja koja tim sam podešava (Settings → Scoring).
 * Ocena = osnovna ocena (AI ili pravila, čuva se u base_score) + pravila tima. Zato pregled i ponovno ocenjivanje
 * rade odmah, nad bazom, bez AI poziva: pregled ništa ne menja, a ponovno ocenjivanje može da se prekine i ponovi.
 */
type Actor = { id: string | null; name: string; role: string };
const OPEN = ["new", "contacted", "replied", "meeting"] as const;
const DAY = 86_400_000;

/** Otvoreni leadovi iz poslednjih 60 dana, sa onim što pravila gledaju. */
async function openLeads(db: Db) {
  return db
    .select({
      id: leads.id,
      title: rawItems.title,
      company: rawItems.companyName,
      body: sql<string>`left(${rawItems.body}, 4000)`,
      country: leads.country,
      category: leads.category,
      engagement: leads.engagement,
      leadType: leads.leadType,
      budgetEur: leads.budgetEur,
      source: rawItems.sourceId,
      score: leads.score,
      baseScore: leads.baseScore,
      why: leads.why,
    })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(and(inArray(leads.status, [...OPEN]), isNull(leads.duplicateOf), gte(leads.createdAt, new Date(Date.now() - 60 * DAY))))
    .orderBy(desc(leads.createdAt));
}
type Row = Awaited<ReturnType<typeof openLeads>>[number];

const evaluate = (r: Row, rules: ScoringRules, learned: OutcomeBoost | null) =>
  applyScoringRules(r.baseScore ?? r.score ?? 0, { title: r.title, body: r.body, country: r.country, category: r.category, engagement: r.engagement as Engagement | null, leadType: r.leadType, budgetEur: r.budgetEur, source: r.source }, rules, learned);

/** Primeni sačuvana pravila (i naučeno) na otvorene leadove iz poslednjih 60 dana — ocena i razlozi. */
export async function rescoreOpenLeads(db: Db): Promise<{ considered: number; changed: number }> {
  const rules = await loadScoringRules(db);
  const rows = await openLeads(db);
  const learned = await loadOutcomeBoost(db);
  const changed: Array<{ id: string; score: number; why: string[] }> = [];
  for (const r of rows) {
    const next = evaluate(r, rules, learned);
    const why = mergeReasons(next.reasons, r.why);
    if (next.score !== r.score || JSON.stringify(why) !== JSON.stringify(r.why ?? [])) changed.push({ id: r.id, score: next.score, why });
  }
  // Po 500 jednim upitom; svaki deo je zaseban, pa prekid ostavlja bazu ispravnom
  for (let k = 0; k < changed.length; k += 500) {
    const part = changed.slice(k, k + 500);
    const values = sql.join(
      part.map((x) => sql`(${x.id}::uuid, ${x.score}::int, ${JSON.stringify(x.why)}::jsonb)`),
      sql`, `,
    );
    await db.execute(sql`update ${leads} as l set score = v.score, why = v.why, updated_at = now() from (values ${values}) as v(id, score, why) where l.id = v.id`);
  }
  return { considered: rows.length, changed: changed.length };
}

export function scoringRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();
  const actor = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };

  app.get("/settings/scoring", a.require("member"), async (c) => c.json({ rules: await loadScoringRules(getDb()), defaults: DEFAULT_SCORING_RULES, learned: await loadOutcomeBoost(getDb()) }));

  // Učenje iz ishoda (Faza 26): izračunaj odmah (inače worker jednom dnevno)
  app.post("/settings/scoring/learn", a.require("member"), async (c) => c.json({ learned: await computeOutcomeBoost(getDb()) }));

  app.put("/settings/scoring", a.require("owner"), async (c) => {
    const rules = normalizeScoringRules(await c.req.json().catch(() => ({})));
    await getDb()
      .insert(settings)
      .values({ key: "scoring_rules", value: rules })
      .onConflictDoUpdate({ target: settings.key, set: { value: rules, updatedAt: new Date() } });
    return c.json({ rules, by: actor(c).name });
  });

  // Pregled: šta bi pravila uradila (ništa se ne menja). Telo: pravila koja se isprobavaju.
  app.post("/settings/scoring/preview", a.require("member"), async (c) => {
    const rules = normalizeScoringRules(await c.req.json().catch(() => ({})));
    const rows = await openLeads(getDb());
    const learned = await loadOutcomeBoost(getDb());
    let before70 = 0;
    let after70 = 0;
    const moves: Array<{ id: string; title: string; company: string | null; from: number; to: number; reasons: string[] }> = [];
    for (const r of rows) {
      const now = r.score ?? 0;
      const next = evaluate(r, rules, learned);
      if (now >= 70) before70++;
      if (next.score >= 70) after70++;
      if (next.score !== now) moves.push({ id: r.id, title: r.title, company: r.company, from: now, to: next.score, reasons: next.reasons });
    }
    moves.sort((x, y) => y.to - y.from - (x.to - x.from));
    return c.json({
      considered: rows.length,
      changed: moves.length,
      above70: { before: before70, after: after70 },
      up: moves.filter((m) => m.to > m.from).slice(0, 5),
      down: moves.filter((m) => m.to < m.from).reverse().slice(0, 5),
    });
  });

  // Primeni sačuvana pravila na otvorene leadove iz poslednjih 60 dana (ocena i razlozi)
  app.post("/settings/scoring/rescore", a.require("owner"), async (c) => c.json(await rescoreOpenLeads(getDb())));

  return app;
}
