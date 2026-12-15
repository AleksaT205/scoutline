import { randomUUID } from "node:crypto";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { contactMarks, contactSearches, leads, outreachMessages, outreachOptOuts, outreachReplies, rawItems, type Db } from "@radar/db";
import {
  DEFAULTS, REPLY_CLASSES, addOptOut, afterSent, applyReply, consentWarning, isOptedOut, loadAccount, optOutSet, readSettings, startOfDay, verifyAccount, writeSettings,
  type OutreachSettings, type ReplyClass,
} from "@radar/outreach";

/**
 * Faza 18 — javljanje leadovima uz odobrenje: nacrt → red za odobravanje → slanje (worker, u dozvoljenim terminima)
 * ili „poslato ručno“; odgovori, lista onih koji ne žele poruke i podešavanje sanduča. Ništa ne ide napolje bez
 * odobrenja člana tima; API nikad ne šalje poruku sam.
 */
type Actor = { id: string | null; name: string; role: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,24}$/;
const actorOf = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };
const LANGS = ["en", "de", "sr"];

export function outreachRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();

  const withLead = (db: Db) =>
    db
      .select({ m: outreachMessages, title: rawItems.title, company: rawItems.companyName, country: leads.country, leadStatus: leads.status })
      .from(outreachMessages)
      .innerJoin(leads, eq(outreachMessages.leadId, leads.id))
      .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id));
  const ui = (r: { m: typeof outreachMessages.$inferSelect; title: string; company: string | null; country: string | null; leadStatus: string }) => ({
    ...r.m, leadTitle: r.title, company: r.company, country: r.country, leadStatus: r.leadStatus, consentWarning: consentWarning(r.country),
  });

  // ── Podešavanje sanduča (vlasnik) ────────────────────────────────────────────
  app.get("/outreach/settings", a.require("member"), async (c) => {
    const db = getDb();
    const { settings, passwordHint } = await readSettings(db);
    const [today] = await db.select({ n: sql<number>`count(*)::int` }).from(outreachMessages).where(and(eq(outreachMessages.sentVia, "smtp"), gte(outreachMessages.sentAt, startOfDay(new Date()))));
    return c.json({ settings, passwordHint, autoSend: settings.autoSend === true && !!(await loadAccount(db)), configured: !!(await loadAccount(db)), sentToday: today?.n ?? 0, window: `${DEFAULTS.sendFromHour}:00–${DEFAULTS.sendToHour}:00 Mon–Fri (${DEFAULTS.timeZone})` });
  });

  const parseSettings = (b: Record<string, unknown>): Partial<OutreachSettings> => {
    const s: Partial<OutreachSettings> = {};
    const str = (k: keyof OutreachSettings, max = 200) => typeof b[k] === "string" && ((s[k] as unknown) = (b[k] as string).trim().slice(0, max));
    str("fromName"); str("fromEmail"); str("smtpHost"); str("imapHost"); str("user"); str("signature", 1000);
    if (b.smtpPort !== undefined) s.smtpPort = Math.min(65535, Math.max(1, Number(b.smtpPort) || 465));
    if (b.imapPort !== undefined) s.imapPort = Math.min(65535, Math.max(1, Number(b.imapPort) || 993));
    if (b.smtpSecure !== undefined) s.smtpSecure = Boolean(b.smtpSecure);
    if (b.dailyLimit !== undefined) s.dailyLimit = Math.min(100, Math.max(1, Math.round(Number(b.dailyLimit) || DEFAULTS.dailyLimit)));
    if (b.autoSend !== undefined) s.autoSend = b.autoSend === true;
    if (Array.isArray(b.followUpDays)) s.followUpDays = b.followUpDays.slice(0, 2).map((d) => Math.min(60, Math.max(1, Math.round(Number(d) || 4))));
    return s;
  };

  app.put("/outreach/settings", a.require("owner"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const s = parseSettings(b);
    if (s.fromEmail && !EMAIL.test(s.fromEmail.toLowerCase())) return c.json({ error: "Enter a valid sender address." }, 400);
    await writeSettings(getDb(), s, b.password === null ? null : typeof b.password === "string" && b.password ? b.password : undefined);
    return c.json({ ok: true });
  });

  // Provera prijave na SMTP i IMAP — ništa se ne šalje
  app.post("/outreach/settings/test", a.require("owner"), async (c) => {
    const account = await loadAccount(getDb());
    if (!account) return c.json({ error: "Fill in the sender address, SMTP host, user and password first." }, 400);
    const r = await verifyAccount(account);
    return c.json({ ok: !r.smtp && !r.imap, smtp: r.smtp, imap: r.imap });
  });

  // ── Red poruka ────────────────────────────────────────────────────────────────
  app.get("/outreach/queue", a.require("viewer"), async (c) => {
    const db = getDb();
    const status = c.req.query("status") ?? "draft";
    const list = status === "scheduled" ? ["approved"] : status === "sent" ? ["sent"] : status === "closed" ? ["failed", "rejected", "cancelled"] : ["draft"];
    const rows = await withLead(db).where(inArray(outreachMessages.status, list)).orderBy(desc(outreachMessages.updatedAt)).limit(200);
    const counts = await db.select({ status: outreachMessages.status, n: sql<number>`count(*)::int` }).from(outreachMessages).groupBy(outreachMessages.status);
    const [open] = await db.select({ n: sql<number>`count(*)::int` }).from(outreachReplies).where(eq(outreachReplies.handled, false));
    const n = (s: string[]) => counts.filter((x) => s.includes(x.status)).reduce((t, x) => t + x.n, 0);
    return c.json({ items: rows.map(ui), counts: { draft: n(["draft"]), scheduled: n(["approved"]), sent: n(["sent"]), closed: n(["failed", "rejected", "cancelled"]), replies: open?.n ?? 0 } });
  });

  // POST /outreach/messages { leadId, toEmail, toName?, lang?, subject?, body? } — nacrt; bez teksta uzima nacrt sa leada
  app.post("/outreach/messages", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { leadId?: string; toEmail?: string; toName?: string; lang?: string; subject?: string; body?: string };
    const to = String(b.toEmail ?? "").trim().toLowerCase();
    if (!b.leadId || !UUID.test(b.leadId)) return c.json({ error: "Lead not found." }, 404);
    if (!EMAIL.test(to)) return c.json({ error: "Enter a valid recipient address." }, 400);
    const db = getDb();
    const [lead] = await db.select({ id: leads.id, subject: leads.emailSubject, body: leads.emailBody, country: leads.country, title: rawItems.title }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, b.leadId)).limit(1);
    if (!lead) return c.json({ error: "Lead not found." }, 404);
    if (isOptedOut(to, await optOutSet(db))) return c.json({ error: "This address (or its company) asked not to be contacted." }, 409);
    const [bounced] = await db.select({ e: contactMarks.email }).from(contactMarks).where(and(eq(contactMarks.email, to), eq(contactMarks.mark, "bounced"))).limit(1);
    if (bounced) return c.json({ error: "Mail to this address bounced earlier. Pick another contact." }, 409);
    const [existing] = await db.select({ id: outreachMessages.id }).from(outreachMessages).where(and(eq(outreachMessages.leadId, lead.id), eq(outreachMessages.toEmail, to), inArray(outreachMessages.status, ["draft", "approved", "sent"]))).limit(1);
    if (existing) return c.json({ error: "There is already a message to this address for this lead." }, 409);
    const subject = (b.subject ?? lead.subject ?? "").trim().slice(0, 200);
    const body = (b.body ?? lead.body ?? "").trim().slice(0, 6000);
    if (!subject || !body) return c.json({ error: "Write the message first (use “Write with AI” on the lead, or type it)." }, 400);
    const lang = LANGS.includes(b.lang ?? "") ? b.lang! : "en";
    const [row] = await db.insert(outreachMessages).values({ threadId: randomUUID(), leadId: lead.id, toEmail: to, toName: b.toName?.trim().slice(0, 120) || null, lang, subject, body, createdBy: actorOf(c).name }).returning();
    return c.json({ message: row, consentWarning: consentWarning(lead.country) }, 201);
  });

  const draftOnly = async (db: Db, id: string) => {
    if (!UUID.test(id)) return null;
    const [m] = await db.select().from(outreachMessages).where(eq(outreachMessages.id, id)).limit(1);
    return m ?? null;
  };

  app.patch("/outreach/messages/:id", a.require("member"), async (c) => {
    const db = getDb();
    const m = await draftOnly(db, c.req.param("id")!);
    if (!m || m.status !== "draft") return c.json({ error: "Only drafts can be edited." }, 400);
    const b = (await c.req.json().catch(() => ({}))) as { subject?: string; body?: string; followUps?: boolean; lang?: string };
    const set: Partial<typeof outreachMessages.$inferInsert> = { updatedAt: new Date() };
    if (typeof b.subject === "string" && b.subject.trim()) set.subject = b.subject.trim().slice(0, 200);
    if (typeof b.body === "string" && b.body.trim()) set.body = b.body.trim().slice(0, 6000);
    if (typeof b.followUps === "boolean") set.followUps = b.followUps;
    if (b.lang && LANGS.includes(b.lang)) set.lang = b.lang;
    const [row] = await db.update(outreachMessages).set(set).where(eq(outreachMessages.id, m.id)).returning();
    return c.json({ message: row });
  });

  // Odobrenje: poruka ide u red za slanje (worker je šalje u prvom dozvoljenom terminu)
  app.post("/outreach/messages/:id/approve", a.require("member"), async (c) => {
    const db = getDb();
    const m = await draftOnly(db, c.req.param("id")!);
    if (!m || m.status !== "draft") return c.json({ error: "Only drafts can be approved." }, 400);
    const acct = await loadAccount(db);
    if (acct && !acct.autoSend) return c.json({ error: "Sending is manual: use “Open in mail”, then “Sent it myself”. Automatic sending can be turned on in Outreach → Settings." }, 400);
    if (!acct) return c.json({ error: "The sending mailbox is not set up. Set it up in Outreach → Settings, or use “Sent it myself”." }, 400);
    if (isOptedOut(m.toEmail, await optOutSet(db))) return c.json({ error: "This address asked not to be contacted." }, 409);
    const who = actorOf(c).name;
    await db.update(outreachMessages).set({ status: "approved", approvedBy: who, approvedAt: new Date(), error: null, updatedAt: new Date() }).where(and(eq(outreachMessages.id, m.id), eq(outreachMessages.status, "draft")));
    return c.json({ ok: true });
  });

  // Vraća odobrenu (još neposlatu) poruku u nacrte
  app.post("/outreach/messages/:id/unapprove", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Message not found." }, 404);
    const r = await getDb().update(outreachMessages).set({ status: "draft", approvedBy: null, approvedAt: null, updatedAt: new Date() }).where(and(eq(outreachMessages.id, id), eq(outreachMessages.status, "approved"))).returning({ id: outreachMessages.id });
    return r.length ? c.json({ ok: true }) : c.json({ error: "This message was already sent or is not scheduled." }, 400);
  });

  app.post("/outreach/messages/:id/reject", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Message not found." }, 404);
    await getDb().update(outreachMessages).set({ status: "rejected", updatedAt: new Date() }).where(and(eq(outreachMessages.id, id), inArray(outreachMessages.status, ["draft", "approved"])));
    return c.json({ ok: true });
  });

  // „Poslao sam je sam“ (iz svog mejla): beleži se kao poslata, bez slanja iz Scoutline-a
  app.post("/outreach/messages/:id/sent-manually", a.require("member"), async (c) => {
    const db = getDb();
    const m = await draftOnly(db, c.req.param("id")!);
    if (!m || (m.status !== "draft" && m.status !== "approved")) return c.json({ error: "This message was already handled." }, 400);
    const who = actorOf(c).name;
    await db.update(outreachMessages).set({ status: "sent", sentVia: "manual", sentAt: new Date(), approvedBy: who, approvedAt: new Date(), updatedAt: new Date() }).where(eq(outreachMessages.id, m.id));
    await afterSent(db, m, "manual", who);
    return c.json({ ok: true });
  });

  // ── Odgovori ──────────────────────────────────────────────────────────────────
  app.get("/outreach/replies", a.require("viewer"), async (c) => {
    const rows = await getDb()
      .select({ r: outreachReplies, title: rawItems.title, company: rawItems.companyName })
      .from(outreachReplies)
      .leftJoin(leads, eq(outreachReplies.leadId, leads.id))
      .leftJoin(rawItems, eq(leads.rawItemId, rawItems.id))
      .orderBy(asc(outreachReplies.handled), desc(outreachReplies.receivedAt))
      .limit(200);
    return c.json({ items: rows.map((x) => ({ ...x.r, leadTitle: x.title, company: x.company })) });
  });

  // Ručno unet odgovor (stigao na drugi mejl, telefon…) — iste posledice kao odgovor iz sanduča
  app.post("/outreach/messages/:id/reply", a.require("member"), async (c) => {
    const db = getDb();
    const m = await draftOnly(db, c.req.param("id")!);
    if (!m || m.status !== "sent") return c.json({ error: "Replies can be logged only for sent messages." }, 400);
    const b = (await c.req.json().catch(() => ({}))) as { class?: string; text?: string };
    if (!REPLY_CLASSES.includes(b.class as ReplyClass)) return c.json({ error: "Pick what kind of reply it was." }, 400);
    await applyReply(db, { threadId: m.threadId, leadId: m.leadId, fromEmail: m.toEmail, subject: `Re: ${m.subject}`, text: String(b.text ?? "").slice(0, 8000), cls: b.class as ReplyClass, classifiedBy: "manual", bouncedTo: m.toEmail }, actorOf(c).name);
    return c.json({ ok: true });
  });

  // Ispravka razvrstavanja / označavanje kao obrađeno
  app.patch("/outreach/replies/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Reply not found." }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { handled?: boolean; class?: string };
    const db = getDb();
    const set: Partial<typeof outreachReplies.$inferInsert> = {};
    if (typeof b.handled === "boolean") set.handled = b.handled;
    if (b.class && REPLY_CLASSES.includes(b.class as ReplyClass)) {
      set.class = b.class;
      set.classifiedBy = "manual";
      if (b.class === "unsubscribe") {
        const [r] = await db.select({ from: outreachReplies.fromEmail }).from(outreachReplies).where(eq(outreachReplies.id, id)).limit(1);
        if (r) await addOptOut(db, r.from, "manual", actorOf(c).name, "Marked as unsubscribe");
      }
    }
    if (Object.keys(set).length) await db.update(outreachReplies).set(set).where(eq(outreachReplies.id, id));
    return c.json({ ok: true });
  });

  // ── Lista onih koji ne žele poruke ───────────────────────────────────────────
  app.get("/outreach/opt-outs", a.require("viewer"), async (c) => c.json({ items: await getDb().select().from(outreachOptOuts).orderBy(desc(outreachOptOuts.createdAt)).limit(500) }));
  app.post("/outreach/opt-outs", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { value?: string; reason?: string };
    const v = String(b.value ?? "").trim().toLowerCase();
    if (!EMAIL.test(v) && !/^@(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(v)) return c.json({ error: "Enter an address (ana@company.com) or a whole domain (@company.com)." }, 400);
    await addOptOut(getDb(), v, "manual", actorOf(c).name, b.reason?.slice(0, 300));
    return c.json({ ok: true }, 201);
  });
  // Uklanjanje sa liste sme samo vlasnik (npr. greška u unosu)
  app.delete("/outreach/opt-outs", a.require("owner"), async (c) => {
    const v = (c.req.query("value") ?? "").toLowerCase();
    await getDb().delete(outreachOptOuts).where(eq(outreachOptOuts.value, v));
    return c.json({ ok: true });
  });

  // GET /leads/:id/outreach — poruke i odgovori za lead + predložen kontakt iz poslednje pretrage kontakata
  app.get("/leads/:id/outreach", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Lead not found." }, 404);
    const db = getDb();
    const messages = await db.select().from(outreachMessages).where(eq(outreachMessages.leadId, id)).orderBy(asc(outreachMessages.createdAt));
    const replies = await db.select().from(outreachReplies).where(eq(outreachReplies.leadId, id)).orderBy(asc(outreachReplies.receivedAt));
    const [search] = await db.select({ result: contactSearches.result }).from(contactSearches).where(and(eq(contactSearches.leadId, id), eq(contactSearches.status, "done"))).orderBy(desc(contactSearches.createdAt)).limit(1);
    const contacts = ((search?.result as { contacts?: Array<{ email: string; confidence: string }> } | null)?.contacts ?? []).slice(0, 4);
    const optOuts = await optOutSet(db);
    const [lead] = await db.select({ country: leads.country }).from(leads).where(eq(leads.id, id)).limit(1);
    return c.json({ messages, replies, contacts: contacts.filter((x) => !isOptedOut(x.email, optOuts)).map((x) => ({ email: x.email, confidence: x.confidence })), consentWarning: consentWarning(lead?.country) });
  });

  return app;
}
