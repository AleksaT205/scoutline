import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, desc, eq, getTableColumns, gte, inArray, isNull, sql } from "drizzle-orm";
import { leads, rawItems, talentCvs, talentProfiles, type Db } from "@radar/db";
import { SENIORITIES, SERVICE_CATEGORIES, TALENT_AVAILABILITY, matchTalent, parseSkills, rankTalent, type TalentAvailability, type TalentProfile } from "@radar/shared";
import { aiText } from "./ai-text.js";
import { cvText } from "./cv-text.js";
import { loadOrganization } from "./workspace.js";
import { applicationCounts, upsertCandidate } from "./candidates.js";

/**
 * Talent: ljudi za koje tražimo posao — profil, dostupnost, CV (fajl + tekst), CV prilagođen leadu (AI),
 * preporuke ljudi za lead i leadova za čoveka. Agenti koriste iste funkcije (team-agents.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CV = 5 * 1024 * 1024;
type Actor = { id: string | null; name: string };
type Row = typeof talentProfiles.$inferSelect;

export const toTalent = (r: Omit<Row, "cvData">): TalentProfile => ({
  id: r.id,
  name: r.name,
  headline: r.headline,
  seniority: r.seniority,
  skills: r.skills ?? [],
  categories: r.categories ?? [],
  languages: r.languages ?? [],
  location: r.location,
  rateEur: r.rateEur,
  hoursPerWeek: r.hoursPerWeek,
  availability: r.availability,
  availableFrom: r.availableFrom?.toISOString() ?? null,
  email: r.email,
  notes: r.notes,
  hasCv: !!(r.cvText || r.cvName),
  cvName: r.cvName,
  cvUpdatedAt: r.cvUpdatedAt?.toISOString() ?? null,
  active: r.active,
  createdAt: r.createdAt.toISOString(),
});

/** Sve kolone osim samog fajla (bytea ne vučemo za liste). */
const { cvData: _file, ...PROFILE_COLS } = getTableColumns(talentProfiles);
type ProfileRow = Omit<Row, "cvData">;
export async function listTalent(db: Db, opts: { activeOnly?: boolean } = {}): Promise<ProfileRow[]> {
  return db
    .select(PROFILE_COLS)
    .from(talentProfiles)
    .where(opts.activeOnly ? eq(talentProfiles.active, true) : undefined)
    .orderBy(desc(talentProfiles.active), talentProfiles.name);
}
export async function getTalent(db: Db, id: string): Promise<ProfileRow | null> {
  const [r] = await db.select(PROFILE_COLS).from(talentProfiles).where(eq(talentProfiles.id, id)).limit(1);
  return r ?? null;
}

/** Lead (naslov, opis, kategorija) za poklapanje. */
export async function leadForMatch(db: Db, leadId: string) {
  const [r] = await db
    .select({ id: leads.id, title: rawItems.title, body: rawItems.body, category: leads.category, company: rawItems.companyName, country: leads.country, budgetEur: leads.budgetEur, url: rawItems.url, deadline: rawItems.deadline, painPoint: leads.painPoint })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(eq(leads.id, leadId))
    .limit(1);
  return r ?? null;
}

/** Najbolji ljudi za lead. */
export async function talentForLead(db: Db, leadId: string, limit = 5) {
  const lead = await leadForMatch(db, leadId);
  if (!lead) return null;
  const people = (await listTalent(db, { activeOnly: true })).map(toTalent);
  return rankTalent(people, lead).slice(0, limit);
}

/** Otvoreni leadovi koji odgovaraju čoveku (poslednjih 45 dana, ocena 40+). */
export async function leadsForTalent(db: Db, person: TalentProfile, limit = 20) {
  if (!person.skills.length && !person.categories.length) return [];
  const rows = await db
    .select({ id: leads.id, title: rawItems.title, body: sql<string>`left(${rawItems.body}, 2500)`, category: leads.category, score: leads.score, company: rawItems.companyName, country: leads.country, budgetEur: leads.budgetEur, leadType: leads.leadType, createdAt: leads.createdAt })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(and(inArray(leads.status, ["new", "contacted", "replied", "meeting"]), gte(leads.score, 40), isNull(leads.duplicateOf), gte(leads.createdAt, new Date(Date.now() - 45 * 86_400_000))))
    .orderBy(desc(leads.score))
    .limit(3000);
  return rows
    .map((l) => ({ lead: l, match: matchTalent(person, l) }))
    .filter((x) => x.match.score >= 35)
    .sort((a, b) => b.match.score + (b.lead.score ?? 0) / 4 - (a.match.score + (a.lead.score ?? 0) / 4))
    .slice(0, limit)
    .map(({ lead, match }) => ({ id: lead.id, title: lead.title, company: lead.company, country: lead.country, score: lead.score ?? 0, budgetEur: lead.budgetEur, leadType: lead.leadType, match }));
}

/** CV prilagođen leadu (AI): isti čovek, iste činjenice — samo naglašeno ono što taj posao traži. */
export async function tailorCv(db: Db, actor: Actor, personId: string, leadId: string, lang: "en" | "de" | "sr") {
  const person = await getTalent(db, personId);
  const lead = await leadForMatch(db, leadId);
  if (!person || !lead) return { error: "Person or lead not found." as const };
  const p = toTalent(person);
  const org = await loadOrganization(db);
  const match = matchTalent(p, lead);
  const system = [
    `You tailor CVs for ${org.name || "a small software agency"} that offers its people for client projects.`,
    "Rewrite the person's CV for ONE specific opportunity. Keep every fact true: never invent employers, dates, degrees, certificates, numbers or skills the CV does not contain. You may reorder, shorten, rephrase and emphasise.",
    "Structure (plain text with simple markdown headings): # Name — role for this project; a 3–4 sentence Summary aimed at this client's need; ## Key skills for this project (only skills from the CV, most relevant first); ## Relevant experience (most relevant roles/projects first, 2–4 bullets each, results where the CV states them); ## Other experience (one line each); ## Education & languages.",
    "No photo, no date of birth, no private address, no salary. One page if possible (350–600 words).",
    lang === "de" ? "Write in German." : lang === "sr" ? "Write in Serbian (Latin script)." : "Write in English.",
    "Output only the CV.",
  ].join("\n");
  const prompt = [
    "OPPORTUNITY",
    `Title: ${lead.title}`,
    lead.company ? `Client: ${lead.company}` : "",
    lead.country ? `Country: ${lead.country}` : "",
    lead.painPoint ? `Their need: ${lead.painPoint}` : "",
    `Description:\n${(lead.body ?? "").slice(0, 3500)}`,
    "",
    "PERSON",
    `Name: ${p.name}`,
    p.headline ? `Headline: ${p.headline}` : "",
    p.seniority ? `Seniority: ${p.seniority}` : "",
    p.skills.length ? `Skills: ${p.skills.join(", ")}` : "",
    p.languages.length ? `Languages: ${p.languages.join(", ")}` : "",
    p.location ? `Location: ${p.location}` : "",
    match.skills.length ? `Skills this opportunity asks for: ${match.skills.join(", ")}` : "",
    `CV:\n${(person.cvText ?? "(no CV text — use only the profile above)").slice(0, 12_000)}`,
  ]
    .filter((l) => l !== "")
    .join("\n");
  const out = await aiText(db, actor.id, system, prompt);
  const [saved] = await db
    .insert(talentCvs)
    .values({ profileId: personId, leadId, title: `${p.name} — ${lead.title}`.slice(0, 200), content: out.text.slice(0, 20_000), lang, model: out.model, createdBy: actor.name })
    .returning();
  return { cv: saved! };
}

const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) || null : null);
const int = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.round(v)) : v === null ? null : undefined);
/** Polja profila iz zahteva (samo ona koja su poslata). */
function profileInput(b: Record<string, unknown>) {
  const out: Partial<typeof talentProfiles.$inferInsert> = {};
  if ("name" in b) out.name = clean(b.name, 120) ?? undefined;
  if ("headline" in b) out.headline = clean(b.headline, 160);
  if ("seniority" in b) out.seniority = (SENIORITIES as readonly string[]).includes(String(b.seniority)) ? String(b.seniority) : null;
  if ("skills" in b) out.skills = parseSkills(Array.isArray(b.skills) ? (b.skills as string[]) : String(b.skills ?? ""));
  if ("categories" in b) out.categories = (Array.isArray(b.categories) ? (b.categories as string[]) : []).filter((x) => (SERVICE_CATEGORIES as readonly string[]).includes(x));
  if ("languages" in b) out.languages = parseSkills(Array.isArray(b.languages) ? (b.languages as string[]) : String(b.languages ?? "")).slice(0, 10);
  if ("location" in b) out.location = clean(b.location, 120);
  if ("rateEur" in b) out.rateEur = int(b.rateEur, 1000);
  if ("hoursPerWeek" in b) out.hoursPerWeek = int(b.hoursPerWeek, 80);
  if ("availability" in b && (TALENT_AVAILABILITY as readonly string[]).includes(String(b.availability))) out.availability = b.availability as TalentAvailability;
  if ("availableFrom" in b) out.availableFrom = typeof b.availableFrom === "string" && !Number.isNaN(Date.parse(b.availableFrom)) ? new Date(b.availableFrom) : null;
  if ("email" in b) out.email = clean(b.email, 160);
  if ("notes" in b) out.notes = clean(b.notes, 2000);
  if ("active" in b) out.active = b.active !== false;
  if ("cvText" in b) {
    out.cvText = clean(b.cvText, 40_000);
    out.cvUpdatedAt = new Date();
  }
  return out;
}

export function talentRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();
  const actor = (c: Context): Actor => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team" };
  const idOk = (c: Context, k = "id") => UUID.test(c.req.param(k) ?? "");

  app.get("/talent", a.require("viewer"), async (c) => {
    const people = (await listTalent(getDb())).map(toTalent);
    const counts = await applicationCounts(getDb(), people.map((p) => p.id));
    return c.json({ people: people.map((p) => ({ ...p, applications: counts.get(p.id) ?? { total: 0, interview: 0, won: 0 } })) });
  });

  app.post("/talent", a.require("member"), async (c) => {
    const input = profileInput(await c.req.json().catch(() => ({})));
    if (!input.name) return c.json({ error: "Name is required." }, 400);
    const [r] = await getDb()
      .insert(talentProfiles)
      .values({ ...input, name: input.name, createdBy: actor(c).name })
      .returning();
    return c.json({ person: toTalent(r!) }, 201);
  });

  app.get("/talent/:id", a.require("viewer"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const r = await getTalent(getDb(), c.req.param("id")!);
    return r ? c.json({ person: toTalent(r), cvText: r.cvText ?? "" }) : c.json({ error: "Not found." }, 404);
  });

  app.patch("/talent/:id", a.require("member"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const input = profileInput(await c.req.json().catch(() => ({})));
    if ("name" in input && !input.name) return c.json({ error: "Name is required." }, 400);
    const [r] = await getDb()
      .update(talentProfiles)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(talentProfiles.id, c.req.param("id")!))
      .returning();
    return r ? c.json({ person: toTalent(r) }) : c.json({ error: "Not found." }, 404);
  });

  app.delete("/talent/:id", a.require("member"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    await getDb().delete(talentProfiles).where(eq(talentProfiles.id, c.req.param("id")!));
    return c.json({ ok: true });
  });

  // CV: { name, mime, data (base64) } — fajl se čuva, tekst se izvlači za AI i agente
  app.put("/talent/:id/cv", a.require("member"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { name?: string; mime?: string; data?: string };
    const name = (b.name ?? "cv").slice(0, 160);
    const mime = (b.mime ?? "").slice(0, 120);
    const ext = name.toLowerCase().split(".").pop() ?? "";
    if (!["pdf", "docx", "txt", "md"].includes(ext)) return c.json({ error: "Upload a PDF, DOCX or TXT file." }, 400);
    const data = Buffer.from((b.data ?? "").replace(/^data:[^,]*,/, ""), "base64");
    if (!data.length) return c.json({ error: "The file is empty." }, 400);
    if (data.length > MAX_CV) return c.json({ error: "The CV is larger than 5 MB." }, 400);
    let text = "";
    try {
      text = await cvText(data, mime, name);
    } catch {
      /* fajl se čuva i kad tekst ne može da se pročita */
    }
    const [r] = await getDb()
      .update(talentProfiles)
      .set({ cvName: name, cvMime: mime || "application/octet-stream", cvSize: data.length, cvData: data, cvText: text || null, cvUpdatedAt: new Date(), updatedAt: new Date() })
      .where(eq(talentProfiles.id, c.req.param("id")!))
      .returning({ id: talentProfiles.id });
    if (!r) return c.json({ error: "Not found." }, 404);
    const p = await getTalent(getDb(), r.id);
    return c.json({ person: toTalent(p!), cvText: text, readable: !!text });
  });

  app.get("/talent/:id/cv", a.require("viewer"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const [r] = await getDb().select({ data: talentProfiles.cvData, name: talentProfiles.cvName, mime: talentProfiles.cvMime }).from(talentProfiles).where(eq(talentProfiles.id, c.req.param("id")!)).limit(1);
    if (!r?.data) return c.json({ error: "No CV file." }, 404);
    return c.body(new Uint8Array(r.data), 200, { "Content-Type": r.mime ?? "application/octet-stream", "Content-Disposition": `attachment; filename="${(r.name ?? "cv").replace(/[^\w.\- ]/g, "_")}"`, "Cache-Control": "private, no-store" });
  });

  // Popuni profil iz CV-ja (AI): naslov, nivo, veštine, jezici, vrsta posla — samo prazna polja
  app.post("/talent/:id/autofill", a.require("member"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const db = getDb();
    const p = await getTalent(db, c.req.param("id")!);
    if (!p?.cvText) return c.json({ error: "Add the CV first." }, 400);
    const system = `Read a CV and return ONLY JSON: {"headline": short role title, "seniority": one of ${SENIORITIES.join("|")}, "skills": up to 15 concrete technical skills from the CV, "languages": spoken languages, "categories": subset of [${SERVICE_CATEGORIES.filter((x) => x !== "not_relevant").join(", ")}] that fit the person's work, "location": city/country or null}. Use only what the CV states.`;
    try {
      const out = await aiText(db, actor(c).id, system, p.cvText.slice(0, 12_000), 700);
      const json = JSON.parse(out.text.slice(out.text.indexOf("{"), out.text.lastIndexOf("}") + 1)) as Record<string, unknown>;
      const fill = profileInput(json);
      const keep: Partial<typeof talentProfiles.$inferInsert> = {};
      if (!p.headline && fill.headline) keep.headline = fill.headline;
      if (!p.seniority && fill.seniority) keep.seniority = fill.seniority;
      if (!p.skills.length && fill.skills?.length) keep.skills = fill.skills;
      if (!p.languages.length && fill.languages?.length) keep.languages = fill.languages;
      if (!p.categories.length && fill.categories?.length) keep.categories = fill.categories;
      if (!p.location && fill.location) keep.location = fill.location;
      const [r] = await db.update(talentProfiles).set({ ...keep, updatedAt: new Date() }).where(eq(talentProfiles.id, p.id)).returning();
      return c.json({ person: toTalent(r!), filled: Object.keys(keep) });
    } catch (e) {
      return c.json({ error: `Couldn't read the CV with AI right now — fill the fields by hand. (${(e as Error).message.slice(0, 100)})` }, 502);
    }
  });

  app.get("/talent/:id/leads", a.require("viewer"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const p = await getTalent(getDb(), c.req.param("id")!);
    if (!p) return c.json({ error: "Not found." }, 404);
    return c.json({ leads: await leadsForTalent(getDb(), toTalent(p)) });
  });

  app.get("/leads/:id/talent", a.require("viewer"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Lead not found." }, 404);
    const ranked = await talentForLead(getDb(), c.req.param("id")!);
    if (!ranked) return c.json({ error: "Lead not found." }, 404);
    return c.json({ matches: ranked.map(({ person, match }) => ({ person, match })) });
  });

  // CV prilagođen leadu
  app.post("/talent/:id/tailor", a.require("member"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { leadId?: string; lang?: string };
    if (!UUID.test(b.leadId ?? "")) return c.json({ error: "Pick a lead." }, 400);
    try {
      const r = await tailorCv(getDb(), actor(c), c.req.param("id")!, b.leadId!, b.lang === "de" ? "de" : b.lang === "sr" ? "sr" : "en");
      if ("error" in r) return c.json({ error: r.error }, 404);
      // CV za lead znači prijavu: kandidat sa statusom „CV ready“ (Faza 25)
      const candidate = await upsertCandidate(getDb(), b.leadId!, c.req.param("id")!, { status: "cv_ready", cvId: r.cv.id }, actor(c).name);
      return c.json({ ...r, candidate });
    } catch (e) {
      return c.json({ error: `AI didn't answer right now — try again in a minute. (${(e as Error).message.slice(0, 120)})` }, 502);
    }
  });

  app.get("/talent/:id/cvs", a.require("viewer"), async (c) => {
    if (!idOk(c)) return c.json({ error: "Not found." }, 404);
    const rows = await getDb()
      .select({ id: talentCvs.id, leadId: talentCvs.leadId, title: talentCvs.title, content: talentCvs.content, lang: talentCvs.lang, createdBy: talentCvs.createdBy, createdAt: talentCvs.createdAt })
      .from(talentCvs)
      .where(eq(talentCvs.profileId, c.req.param("id")!))
      .orderBy(desc(talentCvs.createdAt))
      .limit(50);
    return c.json({ cvs: rows });
  });

  app.patch("/talent/cvs/:cvId", a.require("member"), async (c) => {
    if (!idOk(c, "cvId")) return c.json({ error: "Not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { content?: string };
    const content = (b.content ?? "").trim();
    if (!content) return c.json({ error: "The CV can't be empty." }, 400);
    const [r] = await getDb().update(talentCvs).set({ content: content.slice(0, 20_000) }).where(eq(talentCvs.id, c.req.param("cvId")!)).returning();
    return r ? c.json({ cv: r }) : c.json({ error: "Not found." }, 404);
  });

  app.delete("/talent/cvs/:cvId", a.require("member"), async (c) => {
    if (!idOk(c, "cvId")) return c.json({ error: "Not found." }, 404);
    await getDb().delete(talentCvs).where(eq(talentCvs.id, c.req.param("cvId")!));
    return c.json({ ok: true });
  });

  return app;
}

