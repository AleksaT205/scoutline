import { randomUUID } from "node:crypto";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { and, asc, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { contactMarks, contactSearches, leads, rawItems, type Db } from "@radar/db";
import {
  BATCH_LIMIT, BATCH_MAX_PAGES, DEPTHS, MAX_ACTIVE_PER_USER, NO_WEBSITE, cleanDomain, cleanEmail, isTerminal, leadDomain, looksLikeDomain,
  pick, registerLinks, statusLabel, statusMessage, type Candidate, type ContactResult, type EmailItem,
} from "@radar/contacts";

/**
 * Faza 17 — pretraga kontakata firme: prijem pretraga (jedna ili više firmi), status uživo, izbor sajta, oznake
 * Replied / Bounced za ceo tim, GDPR brisanje adrese i CSV. Pretraga se nikad ne izvršava u web zahtevu — radi je worker.
 */
type Actor = { id: string | null; name: string; role: string };
type Row = typeof contactSearches.$inferSelect;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const actorOf = (c: Context) => (c.get("actor" as never) as Actor | undefined) ?? { id: null, name: "team", role: "viewer" };

/** Oznake tima se primenjuju pri svakom čitanju, pa važe i za pretrage napravljene pre oznake. */
async function applyMarks(db: Db, result: ContactResult | null): Promise<ContactResult | null> {
  if (!result?.emails) return result;
  const emails = result.emails.map((e) => e.email);
  const marks = emails.length ? await db.select().from(contactMarks).where(inArray(contactMarks.email, emails)) : [];
  const byEmail = new Map(marks.map((m) => [m.email, m]));
  const out: EmailItem[] = result.emails.map((e) => {
    const m = byEmail.get(e.email);
    if (!m) return { ...e, mark: null };
    const mark = m.mark as "replied" | "bounced";
    return {
      ...e, mark, markBy: m.actor, markAt: m.updatedAt.toISOString(),
      ...(mark === "replied" ? { confidence: "high" as const, confidenceNote: "Replied to us" } : { confidenceNote: "Bounced — not offered again" }),
    };
  });
  return { ...result, emails: out, contacts: pick(out, result.domain ?? "") };
}

const summary = (r: Row) => ({
  id: r.id, leadId: r.leadId, batchId: r.batchId, query: r.query, domain: r.domain, status: r.status, diagnostic: r.diagnostic,
  label: statusLabel(r), message: statusMessage(r), terminal: isTerminal(r), total: r.total, requestedBy: r.requestedBy,
  createdAt: r.createdAt, finishedAt: r.finishedAt,
});

/** Napredak dok pretraga radi. */
function progress(r: Row): string {
  if (r.status !== "running") return statusMessage(r);
  const last = r.log.at(-1) ?? "";
  if (/Wayback|archive/i.test(last)) return "Checking archived copies of the site (Wayback Machine)…";
  if (!r.domain) return "Looking for the company’s website…";
  const res = r.result as unknown as ContactResult | null;
  return res ? `Searching ${r.domain} — ${res.pagesCrawled} pages, ${res.stats.total} addresses so far…` : `Searching ${r.domain}…`;
}

const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  // Ćelija koja počinje sa =, +, -, @ bi se u Excel-u izvršila kao formula.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: unknown[][]) => `﻿${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`;
const CONF = { high: "Confirmed", medium: "Likely", low: "Uncertain" } as const;

export function contactRoutes(getDb: () => Db, a: { require: (r: "owner" | "member" | "viewer") => MiddlewareHandler }) {
  const app = new Hono();

  async function activeCount(db: Db, who: string) {
    const rows = await db
      .select({ id: contactSearches.id, batchId: contactSearches.batchId })
      .from(contactSearches)
      .where(
        and(
          eq(contactSearches.requestedBy, who),
          or(eq(contactSearches.status, "running"), and(eq(contactSearches.status, "pending"), or(isNull(contactSearches.diagnostic), ne(contactSearches.diagnostic, "needs_choice")))),
        ),
      );
    return new Set(rows.map((r) => r.batchId ?? r.id)).size;
  }

  // POST /contacts/searches { query, leadId?, domain?, depth? } — jedna firma po redu; više redova = više firmi
  app.post("/contacts/searches", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { query?: string; leadId?: string; domain?: string; depth?: string };
    const lines = [...new Set(String(b.query ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean))];
    if (!lines.length) return c.json({ error: "Enter a company name or website." }, 400);
    if (lines.length > BATCH_LIMIT) return c.json({ error: `Enter at most ${BATCH_LIMIT} companies at a time.` }, 400);
    const db = getDb();
    const who = actorOf(c).name;
    if ((await activeCount(db, who)) >= MAX_ACTIVE_PER_USER) return c.json({ error: "Too many searches are in progress — wait for one to finish." }, 429);
    const maxPages = DEPTHS[(b.depth as keyof typeof DEPTHS) ?? "normal"] ?? DEPTHS.normal;
    const leadId = b.leadId && UUID.test(b.leadId) ? b.leadId : null;
    if (leadId) {
      const [exists] = await db.select({ id: leads.id }).from(leads).where(eq(leads.id, leadId)).limit(1);
      if (!exists) return c.json({ error: "Lead not found." }, 404);
    }

    if (lines.length > 1) {
      const batchId = randomUUID();
      await db.insert(contactSearches).values(
        lines.map((line, position) => ({
          batchId, position, query: line.slice(0, 300), domain: looksLikeDomain(line) ? cleanDomain(line) : null, maxPages: Math.min(maxPages, BATCH_MAX_PAGES), requestedBy: who,
        })),
      );
      return c.json({ batchId }, 201);
    }

    const line = lines[0]!;
    let domain = b.domain ? cleanDomain(b.domain) : null;
    if (b.domain && !domain) return c.json({ error: "Enter a valid public domain, for example company.com." }, 400);
    if (!domain && looksLikeDomain(line)) {
      domain = cleanDomain(line);
      if (!domain) return c.json({ error: "Enter a valid public domain, for example company.com." }, 400);
    }
    const [row] = await db.insert(contactSearches).values({ leadId, query: line.slice(0, 300), domain, maxPages, requestedBy: who }).returning();
    return c.json({ id: row!.id }, 201);
  });

  // GET /contacts/searches?leadId= — poslednje pretrage (za lead ili sve)
  app.get("/contacts/searches", a.require("viewer"), async (c) => {
    const leadId = c.req.query("leadId");
    const where = leadId && UUID.test(leadId) ? eq(contactSearches.leadId, leadId) : isNull(contactSearches.batchId);
    const rows = await getDb().select().from(contactSearches).where(where).orderBy(desc(contactSearches.createdAt)).limit(50);
    const batches = leadId
      ? []
      : await getDb()
          .select({
            batchId: contactSearches.batchId, count: sql<number>`count(*)::int`, done: sql<number>`count(*) filter (where status in ('done','blocked','failed'))::int`,
            found: sql<number>`count(*) filter (where total > 0)::int`, createdAt: sql<string>`min(${contactSearches.createdAt})`, requestedBy: sql<string>`min(${contactSearches.requestedBy})`,
          })
          .from(contactSearches)
          .where(sql`${contactSearches.batchId} is not null`)
          .groupBy(contactSearches.batchId)
          .orderBy(sql`min(${contactSearches.createdAt}) desc`)
          .limit(20);
    return c.json({ searches: rows.map(summary), batches });
  });

  // GET /contacts/searches/:id — rezultat sa oznakama tima, log i napredak
  app.get("/contacts/searches/:id", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Search not found." }, 404);
    const db = getDb();
    const [row] = await db.select().from(contactSearches).where(eq(contactSearches.id, id)).limit(1);
    if (!row) return c.json({ error: "Search not found." }, 404);
    return c.json({
      search: {
        ...summary(row), message: progress(row), error: row.error, candidates: row.candidates ?? [], log: row.log.slice(-60),
        result: await applyMarks(db, row.result as unknown as ContactResult | null), registers: registerLinks(row.query), version: `${row.status}.${row.updatedAt.getTime()}`,
      },
    });
  });

  // DELETE /contacts/searches/:id — briše pretragu (ne i oznake tima)
  app.delete("/contacts/searches/:id", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Search not found." }, 404);
    await getDb().delete(contactSearches).where(and(eq(contactSearches.id, id), ne(contactSearches.status, "running")));
    return c.json({ ok: true });
  });

  // POST /contacts/searches/:id/choose { domain } — izbor sajta kad imenu odgovara više njih
  app.post("/contacts/searches/:id/choose", a.require("member"), async (c) => {
    const id = c.req.param("id")!;
    const b = (await c.req.json().catch(() => ({}))) as { domain?: string };
    const db = getDb();
    const [row] = await db.select().from(contactSearches).where(eq(contactSearches.id, id)).limit(1);
    if (!row || row.status !== "pending" || row.diagnostic !== "needs_choice") return c.json({ error: "This search is not waiting for a choice." }, 400);
    const candidates = (row.candidates ?? []) as unknown as Candidate[];
    if (b.domain === NO_WEBSITE) {
      const open = candidates.find((x) => x.openData);
      if (!open) return c.json({ error: "Choose one of the websites listed for this search." }, 400);
      await db.update(contactSearches).set({ candidates: [{ ...open, chosen: true }] as unknown as Array<Record<string, unknown>>, diagnostic: null, updatedAt: new Date() }).where(eq(contactSearches.id, id));
      return c.json({ ok: true });
    }
    const domain = b.domain ? cleanDomain(b.domain) : null;
    if (!domain || !candidates.some((x) => x.domain === domain)) return c.json({ error: "Choose one of the websites listed for this search." }, 400);
    await db.update(contactSearches).set({ domain, diagnostic: null, updatedAt: new Date() }).where(eq(contactSearches.id, id));
    return c.json({ ok: true });
  });

  // GET /contacts/batches/:id — više firmi: glavni kontakt po firmi
  app.get("/contacts/batches/:id", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Search not found." }, 404);
    const db = getDb();
    const rows = await db.select().from(contactSearches).where(eq(contactSearches.batchId, id)).orderBy(asc(contactSearches.position));
    if (!rows.length) return c.json({ error: "Search not found." }, 404);
    const items = await Promise.all(
      rows.map(async (r) => {
        const res = await applyMarks(db, r.result as unknown as ContactResult | null);
        const main = res?.contacts?.[0] ?? null;
        const others = (res?.emails ?? []).filter((e) => e.onDomain && e.email !== main?.email).map((e) => e.email).slice(0, 6);
        return { ...summary(r), main: main && { email: main.email, confidence: main.confidence }, others, contactPage: res?.contactPage ?? null };
      }),
    );
    const done = items.filter((i) => i.terminal).length;
    const found = items.filter((i) => i.main).length;
    const finished = done === items.length;
    return c.json({ batch: { id, terminal: finished, message: finished ? `Done: a contact was found for ${found} of ${items.length} companies.` : `Finished ${done} of ${items.length} companies…`, items } });
  });

  // CSV: jedna pretraga ili više firmi
  app.get("/contacts/searches/:id/export", a.require("viewer"), async (c) => {
    const db = getDb();
    const [row] = await db.select().from(contactSearches).where(eq(contactSearches.id, c.req.param("id")!)).limit(1);
    const res = await applyMarks(db, (row?.result as unknown as ContactResult | null) ?? null);
    if (!row || !res) return c.json({ error: "Nothing to export yet." }, 404);
    const body = csv([
      ["email", "type", "name", "confidence", "note", "on_company_domain", "mark", "sources"],
      ...res.emails.map((e) => [e.email, e.type, e.name, CONF[e.confidence], e.confidenceNote, e.onDomain ? "yes" : "no", e.mark ?? "", e.sources.join(" ")]),
    ]);
    return c.body(body, 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="contacts-${(row.domain ?? "search").replace(/[^a-z0-9.-]/gi, "")}.csv"` });
  });
  app.get("/contacts/batches/:id/export", a.require("viewer"), async (c) => {
    const db = getDb();
    const rows = await db.select().from(contactSearches).where(eq(contactSearches.batchId, c.req.param("id")!)).orderBy(asc(contactSearches.position));
    if (!rows.length) return c.json({ error: "Nothing to export yet." }, 404);
    const lines: unknown[][] = [["company", "domain", "status", "main_contact", "confidence", "other_addresses", "contact_page"]];
    for (const r of rows) {
      const res = await applyMarks(db, r.result as unknown as ContactResult | null);
      const main = res?.contacts?.[0];
      lines.push([r.query, r.domain ?? "", statusLabel(r), main?.email ?? "", main ? CONF[main.confidence] : "", (res?.emails ?? []).filter((e) => e.onDomain && e.email !== main?.email).map((e) => e.email).join(" "), res?.contactPage ?? ""]);
    }
    return c.body(csv(lines), 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="contacts-companies.csv"' });
  });

  // POST /contacts/marks { email, mark: "replied" | "bounced" | null } — ishod javljanja, za ceo tim
  app.post("/contacts/marks", a.require("member"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { email?: string; mark?: string | null };
    const email = cleanEmail(String(b.email ?? ""));
    if (!email) return c.json({ error: "Enter a valid address." }, 400);
    const db = getDb();
    if (b.mark === null || b.mark === undefined || b.mark === "") {
      await db.delete(contactMarks).where(eq(contactMarks.email, email));
      return c.json({ ok: true, mark: null });
    }
    if (b.mark !== "replied" && b.mark !== "bounced") return c.json({ error: "Mark must be replied or bounced." }, 400);
    const values = { email, domain: email.split("@")[1]!, mark: b.mark, actor: actorOf(c).name, updatedAt: new Date() };
    await db.insert(contactMarks).values(values).onConflictDoUpdate({ target: contactMarks.email, set: values });
    return c.json({ ok: true, mark: b.mark });
  });

  // POST /contacts/erase { email } — GDPR: adresa se briše iz svih pretraga, logova i oznaka (samo vlasnik)
  app.post("/contacts/erase", a.require("owner"), async (c) => {
    const b = (await c.req.json().catch(() => ({}))) as { email?: string };
    const email = cleanEmail(String(b.email ?? ""));
    if (!email) return c.json({ error: "Enter a valid address." }, 400);
    const db = getDb();
    let changed = 0;
    await db.transaction(async (tx) => {
      await tx.delete(contactMarks).where(eq(contactMarks.email, email));
      // LIKE samo sužava izbor; tačno poređenje je ispod.
      const rows = await tx.select().from(contactSearches).where(sql`(${contactSearches.result}::text ilike ${`%${email}%`} or ${contactSearches.log}::text ilike ${`%${email}%`})`);
      for (const r of rows) {
        const res = r.result as unknown as ContactResult | null;
        let next: ContactResult | null = res;
        if (res?.emails) {
          const emails = res.emails.filter((e) => e.email !== email);
          const on = emails.filter((e) => e.onDomain);
          next = {
            ...res, emails, contacts: (res.contacts ?? []).filter((e) => e.email !== email),
            stats: { total: on.length, personal: on.filter((e) => e.type === "personal").length, role: on.filter((e) => e.type === "role").length, other: on.filter((e) => e.type === "other").length, offDomain: emails.length - on.length },
          };
        }
        const log = r.log.map((l) => l.split(email).join("[removed address]"));
        await tx.update(contactSearches).set({ result: next as unknown as Record<string, unknown>, log, total: next?.stats.total ?? r.total, updatedAt: new Date() }).where(eq(contactSearches.id, r.id));
        changed++;
      }
    });
    return c.json({ ok: true, searches: changed });
  });

  // GET /leads/:id/contact-hint — ime firme i domen iz adrese u oglasu (kad liči na ime firme), poslednja pretraga
  app.get("/leads/:id/contact-hint", a.require("viewer"), async (c) => {
    const id = c.req.param("id")!;
    if (!UUID.test(id)) return c.json({ error: "Lead not found." }, 404);
    const db = getDb();
    const [row] = await db.select({ company: rawItems.companyName, body: rawItems.body }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, id)).limit(1);
    if (!row) return c.json({ error: "Lead not found." }, 404);
    const company = row.company?.trim() ?? "";
    let domain: string | null = null;
    for (const m of (row.body ?? "").matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi)) if ((domain = leadDomain(company, m[0]))) break;
    const [latest] = await db.select().from(contactSearches).where(eq(contactSearches.leadId, id)).orderBy(desc(contactSearches.createdAt)).limit(1);
    return c.json({ company, domain, latest: latest ? summary(latest) : null });
  });

  return app;
}
