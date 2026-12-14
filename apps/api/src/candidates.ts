import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { contactSearches, leadCandidates, leadEvents, leads, rawItems, talentCvs, talentProfiles, type Db } from "@radar/db";
import { CANDIDATE_STATUSES, candidateRank, matchTalent, workForOf, type CandidateStatus, type Engagement } from "@radar/shared";
import { aiText } from "./ai-text.js";
import { leadForMatch, listTalent, tailorCv, toTalent } from "./talent.js";
import { loadOrganization } from "./workspace.js";

/**
 * Faza 25 — lead i čovek zajedno. „Who goes“ u detalju leada predlaže najboljeg slobodnog čoveka iz Talenta;
 * „Prepare application“ jednim klikom pravi njegov CV za taj posao i kratku propratnu poruku i beleži kandidata.
 * Freelance posao podrazumevano ide jednom čoveku, posao za firmu može više ljudi (tim).
 */
type Actor = { id: string | null; name: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Lang = "en" | "de" | "sr";

/** Upiši ili osveži kandidata; status ne ide unazad (npr. ponovno pravljenje CV-ja posle slanja). */
export async function upsertCandidate(db: Db, leadId: string, personId: string, patch: { status?: CandidateStatus; cvId?: string | null; message?: string | null; note?: string | null }, actor: string) {
  const [cur] = await db.select().from(leadCandidates).where(and(eq(leadCandidates.leadId, leadId), eq(leadCandidates.personId, personId))).limit(1);
  if (!cur) {
    const [row] = await db
      .insert(leadCandidates)
      .values({ leadId, personId, status: patch.status ?? "proposed", cvId: patch.cvId ?? null, message: patch.message ?? null, note: patch.note ?? null, createdBy: actor })
      .returning();
    await db.insert(leadEvents).values({ leadId, type: "candidate", data: { personId, status: row!.status }, actor });
    return row!;
  }
  const status = patch.status && candidateRank(patch.status) > candidateRank(cur.status) ? patch.status : cur.status;
  const [row] = await db
    .update(leadCandidates)
    .set({ status, ...(patch.cvId !== undefined ? { cvId: patch.cvId } : {}), ...(patch.message !== undefined ? { message: patch.message } : {}), ...(patch.note !== undefined ? { note: patch.note } : {}), updatedAt: new Date() })
    .where(eq(leadCandidates.id, cur.id))
    .returning();
  return row!;
}

/** Najbolji čovek za lead (slobodni prvi), ili null kad u Talentu nema nikoga ko odgovara. */
async function bestPerson(db: Db, leadId: string, skip: Set<string>) {
  const lead = await leadForMatch(db, leadId);
  if (!lead) return null;
  const ranked = (await listTalent(db, { activeOnly: true }))
    .map(toTalent)
    .filter((p) => !skip.has(p.id))
    .map((p) => ({ person: p, match: matchTalent(p, lead) }))
    .filter((x) => x.match.score >= 30)
    .sort((a, b) => b.match.score - a.match.score);
  return ranked[0] ?? null;
}

/** Kratka propratna poruka uz CV (ista pravila: bez izmišljanja). */
async function coverMessage(db: Db, actor: Actor, personId: string, leadId: string, cv: string, lang: Lang) {
  const lead = await leadForMatch(db, leadId);
  const [p] = await db.select({ name: talentProfiles.name, rate: talentProfiles.rateEur, hours: talentProfiles.hoursPerWeek, availability: talentProfiles.availability }).from(talentProfiles).where(eq(talentProfiles.id, personId)).limit(1);
  const org = await loadOrganization(db);
  const system = [
    `You write a short cover message from ${org.name || "a small software agency"} offering one of its people for a client's project.`,
    "3–5 sentences, plain text, no greeting line with placeholders, no signature. Say who the person is and their most relevant experience for THIS project (only facts from the CV), availability, and one simple next step (a short call). Never invent facts.",
    lang === "de" ? "Write in German." : lang === "sr" ? "Write in Serbian (Latin script)." : "Write in English.",
    "Output only the message.",
  ].join("\n");
  const prompt = [
    `Project: ${lead?.title ?? ""}`,
    lead?.company ? `Client: ${lead.company}` : "",
    `Description:\n${(lead?.body ?? "").slice(0, 2000)}`,
    "",
    `Person: ${p?.name ?? ""}${p?.availability ? ` (availability: ${p.availability}${p.hours ? `, ${p.hours} h/week` : ""})` : ""}`,
    `Tailored CV:\n${cv.slice(0, 6000)}`,
  ]
    .filter(Boolean)
    .join("\n");
  return (await aiText(db, actor.id, system, prompt, 500)).text.slice(0, 2000);
}

/** Prijava jednim klikom: CV za ovaj posao + propratna poruka, kandidat sa statusom „CV ready“. */
export async function prepareApplication(db: Db, actor: Actor, leadId: string, personId: string | null, lang: Lang) {
  let pid = personId;
  if (!pid) {
    const taken = new Set((await db.select({ id: leadCandidates.personId }).from(leadCandidates).where(eq(leadCandidates.leadId, leadId))).map((r) => r.id));
    pid = (await bestPerson(db, leadId, taken))?.person.id ?? null;
    if (!pid) return { error: "No one in Talent fits this lead yet. Add people (or their skills) in Talent." as const };
  }
  const t = await tailorCv(db, actor, pid, leadId, lang);
  if ("error" in t) return { error: t.error };
  const message = await coverMessage(db, actor, pid, leadId, t.cv.content, lang).catch(() => null);
  const candidate = await upsertCandidate(db, leadId, pid, { status: "cv_ready", cvId: t.cv.id, ...(message ? { message } : {}) }, actor.name);
  return { candidate, cv: t.cv };
}

/** Kandidati leada sa čovekom, CV-jem i poklapanjem. */
async function candidatesFor(db: Db, leadId: string) {
  const lead = await leadForMatch(db, leadId);
  const rows = await db
    .select({ c: leadCandidates, cv: { id: talentCvs.id, content: talentCvs.content, lang: talentCvs.lang, title: talentCvs.title, leadId: talentCvs.leadId, createdAt: talentCvs.createdAt } })
    .from(leadCandidates)
    .leftJoin(talentCvs, eq(leadCandidates.cvId, talentCvs.id))
    .where(eq(leadCandidates.leadId, leadId))
    .orderBy(leadCandidates.createdAt);
  const people = new Map((await listTalent(db)).map((p) => [p.id, toTalent(p)]));
  return rows
    .filter((r) => people.has(r.c.personId))
    .map((r) => {
      const person = people.get(r.c.personId)!;
      return { id: r.c.id, status: r.c.status, message: r.c.message, note: r.c.note, createdAt: r.c.createdAt, person, cv: r.cv?.id ? r.cv : null, match: lead ? matchTalent(person, lead) : null };
    });
}

/** Adrese za „Add to Outreach“: iz poslednje završene pretrage kontakata (lične pa opšte, na domenu firme). */
async function contactEmails(db: Db, leadId: string): Promise<string[]> {
  const [s] = await db.select({ result: contactSearches.result }).from(contactSearches).where(and(eq(contactSearches.leadId, leadId), eq(contactSearches.status, "done"))).orderBy(desc(contactSearches.createdAt)).limit(1);
  const emails = ((s?.result as { emails?: Array<{ email: string; type: string; onDomain: boolean }> } | null)?.emails ?? []).filter((e) => e.onDomain);
  return [...emails.filter((e) => e.type === "personal"), ...emails.filter((e) => e.type !== "personal")].map((e) => e.email).slice(0, 4);
}

export function candidateRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();
  const actor = (c: Context): Actor => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team" };
  const ok = (c: Context, k = "id") => UUID.test(c.req.param(k) ?? "");

  // GET /leads/:id/candidates — ko je predložen, ko bi još odgovarao, kontakti za slanje
  app.get("/leads/:id/candidates", a.require("viewer"), async (c) => {
    if (!ok(c)) return c.json({ error: "Lead not found." }, 404);
    const db = getDb();
    const id = c.req.param("id")!;
    const lead = await leadForMatch(db, id);
    if (!lead) return c.json({ error: "Lead not found." }, 404);
    const [l] = await db.select({ engagement: leads.engagement, leadType: leads.leadType }).from(leads).where(eq(leads.id, id)).limit(1);
    const candidates = await candidatesFor(db, id);
    const taken = new Set(candidates.map((x) => x.person.id));
    const people = (await listTalent(db, { activeOnly: true })).map(toTalent);
    const suggestions = people
      .filter((p) => !taken.has(p.id))
      .map((p) => ({ person: p, match: matchTalent(p, lead) }))
      .sort((x, y) => y.match.score - x.match.score);
    return c.json({ workFor: workForOf((l?.engagement ?? null) as Engagement | null, l?.leadType), candidates, suggestions, talentCount: people.length, contacts: await contactEmails(db, id) });
  });

  // POST /leads/:id/candidates { personId, note? } — predloži čoveka (bez AI-ja)
  app.post("/leads/:id/candidates", a.require("member"), async (c) => {
    if (!ok(c)) return c.json({ error: "Lead not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { personId?: string; note?: string };
    if (!UUID.test(b.personId ?? "")) return c.json({ error: "Pick a person." }, 400);
    const row = await upsertCandidate(getDb(), c.req.param("id")!, b.personId!, { note: b.note?.trim().slice(0, 500) || undefined }, actor(c).name);
    return c.json({ candidate: row }, 201);
  });

  // POST /leads/:id/apply { personId?, lang } — CV + poruka jednim klikom (bez personId bira najboljeg)
  app.post("/leads/:id/apply", a.require("member"), async (c) => {
    if (!ok(c)) return c.json({ error: "Lead not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { personId?: string; lang?: string };
    const lang: Lang = b.lang === "de" ? "de" : b.lang === "sr" ? "sr" : "en";
    try {
      const r = await prepareApplication(getDb(), actor(c), c.req.param("id")!, UUID.test(b.personId ?? "") ? b.personId! : null, lang);
      return "error" in r ? c.json({ error: r.error }, 400) : c.json(r);
    } catch (e) {
      return c.json({ error: `AI didn't answer right now — try again in a minute. (${(e as Error).message.slice(0, 120)})` }, 502);
    }
  });

  // PATCH /candidates/:id { status?, message?, note? } — „Won“ označava i lead kao dobijen
  app.patch("/candidates/:id", a.require("member"), async (c) => {
    if (!ok(c)) return c.json({ error: "Not found." }, 404);
    const db = getDb();
    const b = (await c.req.json().catch(() => ({}))) as { status?: string; message?: string; note?: string };
    const [cur] = await db.select().from(leadCandidates).where(eq(leadCandidates.id, c.req.param("id")!)).limit(1);
    if (!cur) return c.json({ error: "Not found." }, 404);
    const set: Partial<typeof leadCandidates.$inferInsert> = { updatedAt: new Date() };
    if (b.status && (CANDIDATE_STATUSES as readonly string[]).includes(b.status)) set.status = b.status;
    if (typeof b.message === "string") set.message = b.message.trim().slice(0, 4000) || null;
    if (typeof b.note === "string") set.note = b.note.trim().slice(0, 500) || null;
    const [row] = await db.update(leadCandidates).set(set).where(eq(leadCandidates.id, cur.id)).returning();
    if (set.status && set.status !== cur.status) await db.insert(leadEvents).values({ leadId: cur.leadId, type: "candidate", data: { personId: cur.personId, status: set.status }, actor: actor(c).name });
    let leadWon = false;
    if (set.status === "won") {
      const [l] = await db.select({ status: leads.status }).from(leads).where(eq(leads.id, cur.leadId)).limit(1);
      if (l && l.status !== "won") {
        await db.update(leads).set({ status: "won", updatedAt: new Date() }).where(eq(leads.id, cur.leadId));
        await db.insert(leadEvents).values({ leadId: cur.leadId, type: "status_changed", data: { from: l.status, to: "won" }, actor: actor(c).name });
        leadWon = true;
      }
    }
    return c.json({ candidate: row, leadWon });
  });

  app.delete("/candidates/:id", a.require("member"), async (c) => {
    if (!ok(c)) return c.json({ error: "Not found." }, 404);
    await getDb().delete(leadCandidates).where(eq(leadCandidates.id, c.req.param("id")!));
    return c.json({ ok: true });
  });

  // GET /talent/:id/applications — za šta je čovek ponuđen
  app.get("/talent/:id/applications", a.require("viewer"), async (c) => {
    if (!ok(c)) return c.json({ error: "Not found." }, 404);
    const rows = await getDb()
      .select({ c: leadCandidates, title: rawItems.title, company: rawItems.companyName, country: leads.country, leadType: leads.leadType, engagement: leads.engagement, cv: { id: talentCvs.id, content: talentCvs.content, lang: talentCvs.lang, title: talentCvs.title, leadId: talentCvs.leadId, createdAt: talentCvs.createdAt } })
      .from(leadCandidates)
      .innerJoin(leads, eq(leadCandidates.leadId, leads.id))
      .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .leftJoin(talentCvs, eq(leadCandidates.cvId, talentCvs.id))
      .where(eq(leadCandidates.personId, c.req.param("id")!))
      .orderBy(desc(leadCandidates.updatedAt));
    return c.json({
      applications: rows.map((r) => ({ id: r.c.id, leadId: r.c.leadId, status: r.c.status, message: r.c.message, updatedAt: r.c.updatedAt, title: r.title, company: r.company, country: r.country, leadType: r.leadType, engagement: r.engagement, cv: r.cv?.id ? r.cv : null })),
    });
  });

  return app;
}

/** Broj prijava po čoveku (kartice na stranici Talent). */
export async function applicationCounts(db: Db, ids: string[]) {
  if (!ids.length) return new Map<string, { total: number; interview: number; won: number }>();
  const rows = await db
    .select({ id: leadCandidates.personId, total: sql<number>`count(*)::int`, interview: sql<number>`count(*) filter (where ${leadCandidates.status} = 'interview')::int`, won: sql<number>`count(*) filter (where ${leadCandidates.status} = 'won')::int` })
    .from(leadCandidates)
    .where(inArray(leadCandidates.personId, ids))
    .groupBy(leadCandidates.personId);
  return new Map(rows.map((r) => [r.id, { total: r.total, interview: r.interview, won: r.won }]));
}
