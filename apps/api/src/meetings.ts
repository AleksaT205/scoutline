import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { leadEvents, leads, meetings, rawItems, type Db } from "@radar/db";
import { chunkTranscript, cleanTranscript, meetingSystemPrompt, mergeResults, parseModelJson, rulesExtract, validateResult, type MeetingResult } from "@radar/shared";
import { callFree } from "./assistant.js";
import { loadOrganization } from "./workspace.js";

/**
 * Faza 19 — sastanci: transkript → zaključci (sažetak, odluke, zahtevi, primedbe, rizici, sledeći koraci, budžet, rok)
 * sa citatima iz transkripta; primena na lead (status „meeting“, podsetnik), nacrt ponude. Obrada ide u pozadini u
 * API procesu (besplatni modeli preko LiteLLM-a); bez AI-a radi rezerva pravilima.
 */
type Actor = { id: string | null; name: string; role: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorOf = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };
const MAX_TRANSCRIPT = 200_000;

async function leadContext(db: Db, leadId: string | null): Promise<string> {
  if (!leadId) return "";
  const [r] = await db.select({ title: rawItems.title, company: rawItems.companyName, need: leads.painPoint, country: leads.country }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, leadId)).limit(1);
  return r ? [`Lead: ${r.title}`, r.company ? `Company: ${r.company}` : "", r.country ? `Country: ${r.country}` : "", r.need ? `Their need: ${r.need}` : ""].filter(Boolean).join("\n") : "";
}

/** Obrada jednog sastanka: delovi → AI (ili pravila) → provera citata → spajanje. */
async function processMeeting(db: Db, id: string) {
  const [m] = await db.select().from(meetings).where(eq(meetings.id, id)).limit(1);
  if (!m) return;
  let result: MeetingResult;
  let note: string | null = null;
  try {
    const system = meetingSystemPrompt(await leadContext(db, m.leadId));
    const parts: MeetingResult[] = [];
    for (const chunk of chunkTranscript(m.transcript).slice(0, 8)) {
      const out = await callFree("smart", system, [{ role: "user", content: `Transcript:\n${chunk}` }], 1800);
      const raw = parseModelJson(out.text);
      if (!raw) throw new Error("The model did not return valid JSON.");
      parts.push(validateResult(m.transcript, raw, `ai:${out.model}`));
    }
    result = mergeResults(parts);
  } catch (e) {
    // Bez AI-a: samo rečenice sa jasnim signalima (sledeći korak, iznos, rok), sve kao citat.
    result = rulesExtract(m.transcript);
    note = `AI was not available (${(e as Error).message.slice(0, 120)}) — only rule-based extraction. Try “Process again” later.`;
  }
  await db.update(meetings).set({ status: "done", result: result as unknown as Record<string, unknown>, error: note, updatedAt: new Date() }).where(eq(meetings.id, id));
}

export function meetingRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();

  // Obrada prekinuta restartom servera → failed (može ponovo)
  const reconcile = (db: Db) =>
    db.update(meetings).set({ status: "failed", error: "Processing was interrupted. Use “Process again”.", updatedAt: new Date() }).where(and(eq(meetings.status, "processing"), lt(meetings.updatedAt, new Date(Date.now() - 10 * 60_000))));

  const start = (db: Db, id: string) => void processMeeting(db, id).catch(async (e) => {
    console.error("[meetings]", e);
    await db.update(meetings).set({ status: "failed", error: "Processing failed.", updatedAt: new Date() }).where(eq(meetings.id, id));
  });

  app.post("/meetings", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { title?: string; leadId?: string; heldAt?: string; participants?: string; source?: string; transcript?: string };
    const transcript = cleanTranscript(String(b.transcript ?? "")).slice(0, MAX_TRANSCRIPT);
    if (transcript.length < 40) return c.json({ error: "Paste the transcript or notes of the meeting (at least a few sentences)." }, 400);
    const db = getDb();
    const leadId = b.leadId && UUID.test(b.leadId) ? b.leadId : null;
    if (leadId) {
      const [l] = await db.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).limit(1);
      if (!l) return c.json({ error: "Lead not found." }, 404);
    }
    const heldAt = b.heldAt && !Number.isNaN(Date.parse(b.heldAt)) ? new Date(b.heldAt) : new Date();
    const [row] = await db
      .insert(meetings)
      .values({
        leadId, transcript, heldAt, title: (b.title?.trim() || `Meeting ${heldAt.toISOString().slice(0, 10)}`).slice(0, 200), participants: b.participants?.trim().slice(0, 500) || null,
        source: ["paste", "file", "voice"].includes(b.source ?? "") ? b.source! : "paste", createdBy: actorOf(c).name,
      })
      .returning({ id: meetings.id });
    start(db, row!.id);
    return c.json({ id: row!.id }, 201);
  });

  app.get("/meetings", a.require("viewer"), async (c) => {
    const db = getDb();
    await reconcile(db);
    const leadId = c.req.query("leadId");
    const rows = await db
      .select({
        id: meetings.id, leadId: meetings.leadId, title: meetings.title, heldAt: meetings.heldAt, status: meetings.status, appliedAt: meetings.appliedAt, createdBy: meetings.createdBy,
        steps: sql<number>`coalesce(jsonb_array_length(${meetings.result}->'nextSteps'), 0)::int`, leadTitle: rawItems.title, company: rawItems.companyName,
      })
      .from(meetings)
      .leftJoin(leads, eq(meetings.leadId, leads.id))
      .leftJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .where(leadId && UUID.test(leadId) ? eq(meetings.leadId, leadId) : undefined)
      .orderBy(desc(meetings.heldAt))
      .limit(100);
    return c.json({ items: rows });
  });

  const one = async (db: Db, id: string) => {
    if (!UUID.test(id)) return null;
    const [m] = await db
      .select({ m: meetings, leadTitle: rawItems.title, company: rawItems.companyName, leadStatus: leads.status })
      .from(meetings)
      .leftJoin(leads, eq(meetings.leadId, leads.id))
      .leftJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .where(eq(meetings.id, id))
      .limit(1);
    return m ? { ...m.m, leadTitle: m.leadTitle, company: m.company, leadStatus: m.leadStatus } : null;
  };

  app.get("/meetings/:id", a.require("viewer"), async (c) => {
    const db = getDb();
    await reconcile(db);
    const m = await one(db, c.req.param("id")!);
    return m ? c.json({ meeting: m }) : c.json({ error: "Meeting not found." }, 404);
  });

  app.patch("/meetings/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Meeting not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { title?: string; leadId?: string | null; participants?: string };
    const set: Partial<typeof meetings.$inferInsert> = { updatedAt: new Date() };
    if (b.title?.trim()) set.title = b.title.trim().slice(0, 200);
    if (b.participants !== undefined) set.participants = b.participants.trim().slice(0, 500) || null;
    if (b.leadId === null) set.leadId = null;
    else if (b.leadId && UUID.test(b.leadId)) set.leadId = b.leadId;
    await getDb().update(meetings).set(set).where(eq(meetings.id, id));
    return c.json({ ok: true });
  });

  app.post("/meetings/:id/process", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Meeting not found." }, 404);
    const db = getDb();
    const r = await db.update(meetings).set({ status: "processing", error: null, updatedAt: new Date() }).where(and(eq(meetings.id, id), sql`${meetings.status} <> 'processing'`)).returning({ id: meetings.id });
    if (!r.length) return c.json({ error: "It is already being processed." }, 409);
    start(db, id);
    return c.json({ ok: true });
  });

  app.delete("/meetings/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Meeting not found." }, 404);
    await getDb().delete(meetings).where(eq(meetings.id, id));
    return c.json({ ok: true });
  });

  // Primena na lead: status „meeting“, sažetak u istoriju, podsetnik za naš prvi sledeći korak
  app.post("/meetings/:id/apply", a.require("member"), async (c) => {
    const db = getDb();
    const m = await one(db, c.req.param("id")!);
    if (!m) return c.json({ error: "Meeting not found." }, 404);
    if (!m.leadId) return c.json({ error: "Link the meeting to a lead first." }, 400);
    if (m.status !== "done" || !m.result) return c.json({ error: "Wait until the meeting is processed." }, 400);
    const r = m.result as unknown as MeetingResult;
    const who = actorOf(c).name;
    const [lead] = await db.select({ status: leads.status }).from(leads).where(eq(leads.id, m.leadId)).limit(1);
    if (!lead) return c.json({ error: "Lead not found." }, 404);
    if (["new", "contacted", "replied"].includes(lead.status)) {
      await db.update(leads).set({ status: "meeting", updatedAt: new Date() }).where(eq(leads.id, m.leadId));
      await db.insert(leadEvents).values({ leadId: m.leadId, type: "status_changed", data: { from: lead.status, to: "meeting" }, actor: who });
    }
    const ours = r.nextSteps.filter((s) => s.owner === "us");
    const due = ours.map((s) => s.due).filter((d): d is string => !!d).sort()[0];
    const followUpAt = due ? new Date(`${due}T09:00:00`) : ours.length ? new Date(Date.now() + 2 * 86_400_000) : null;
    if (followUpAt) await db.update(leads).set({ followUpAt, followUpNotifiedAt: null, updatedAt: new Date() }).where(eq(leads.id, m.leadId));
    const text = [`Meeting: ${m.title}`, r.summary, ours.length ? `Our next steps:\n${ours.map((s) => `- ${s.text}${s.due ? ` (${s.due})` : ""}`).join("\n")}` : ""].filter(Boolean).join("\n\n");
    await db.insert(leadEvents).values({ leadId: m.leadId, type: "note", data: { text: text.slice(0, 4000), meetingId: m.id }, actor: who });
    await db.update(meetings).set({ appliedAt: new Date(), updatedAt: new Date() }).where(eq(meetings.id, m.id));
    return c.json({ ok: true, followUpAt: followUpAt?.toISOString() ?? null });
  });

  // Nacrt ponude iz sastanka (+ po želji kao predlog mejla na leadu, za Outreach)
  app.post("/meetings/:id/proposal", a.require("member"), async (c) => {
    const db = getDb();
    const m = await one(db, c.req.param("id")!);
    if (!m || m.status !== "done" || !m.result) return c.json({ error: "Wait until the meeting is processed." }, 400);
    const b = (await c.req.json().catch(() => ({}))) as { lang?: string; useAsEmail?: boolean };
    const lang = b.lang === "sr" ? "Serbian (Latin script)" : b.lang === "de" ? "German" : "English";
    const r = m.result as unknown as MeetingResult;
    const org = await loadOrganization(db);
    const facts = [
      m.company ? `Client: ${m.company}` : "",
      r.summary ? `Summary: ${r.summary}` : "",
      r.requirements.length ? `Requirements:\n${r.requirements.map((x) => `- ${x.text}`).join("\n")}` : "",
      r.objections.length ? `Their concerns:\n${r.objections.map((x) => `- ${x.text}`).join("\n")}` : "",
      r.budget ? `Budget mentioned: ${r.budget.text}` : "",
      r.timeline ? `Timeline mentioned: ${r.timeline.text}` : "",
      r.decisions.length ? `Agreed:\n${r.decisions.map((x) => `- ${x.text}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const system = [
      `You write a short project proposal for ${org.name || "our software agency"}${org.website ? ` (${org.website})` : ""}, a small software agency, after a meeting with a client.`,
      `Write in ${lang}. Headings: Understanding, Proposed approach (3–6 steps), Timeline, Team and way of working, Investment, Next step.`,
      "Use only what the client said. Address each concern briefly. Never invent prices: under Investment, use the mentioned budget or write that the estimate follows after scoping.",
      "Output exactly:\nSubject: <subject line>\n\n<proposal>",
    ].join("\n");
    try {
      const out = await callFree("smart", system, [{ role: "user", content: facts || m.transcript.slice(0, 8000) }], 1400);
      const match = /^\s*(?:Subject|Naslov|Betreff)\s*:\s*(.+)\n+([\s\S]+)$/i.exec(out.text.trim());
      const subject = (match?.[1] ?? `Proposal: ${m.title}`).replace(/\*+/g, "").trim().slice(0, 200);
      const body = (match?.[2] ?? out.text).trim().slice(0, 8000);
      await db.update(meetings).set({ proposal: `Subject: ${subject}\n\n${body}`, updatedAt: new Date() }).where(eq(meetings.id, m.id));
      if (b.useAsEmail && m.leadId) {
        await db.update(leads).set({ emailSubject: subject, emailBody: body, updatedAt: new Date() }).where(eq(leads.id, m.leadId));
        await db.insert(leadEvents).values({ leadId: m.leadId, type: "email_drafted", data: { kind: "proposal", from: "meeting", meetingId: m.id, model: out.model }, actor: actorOf(c).name });
      }
      return c.json({ subject, body, model: out.model });
    } catch (e) {
      return c.json({ error: `The free AI models didn't answer right now — try again in a minute. (${(e as Error).message.slice(0, 120)})` }, 502);
    }
  });

  return app;
}
