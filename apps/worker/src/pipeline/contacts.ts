import { and, eq, ilike, lt, or, sql } from "drizzle-orm";
import { contactSearches, rawItems, type Db } from "@radar/db";
import {
  ContactPipeline, Deadline, DEADLINE_SECONDS, DomainResolver, FINALIZE_SECONDS, MESSAGES, NodeHttp, cleanDomain, nodeDns,
  type Candidate, type ContactResult, type LeadMentions, type OpenRecord,
} from "@radar/contacts";

/**
 * Faza 17 — pokretanje pretraga kontakata (preneto iz outsourcing-leads, ContactFinderCoordinator.php). Najviše tri
 * pretrage istovremeno, jedna po domenu; svaka ima rok od 240 s (prikupljanje staje ~25 s ranije). Log i međurezultati
 * se upisuju dok traje, a pretraga čiji je rok prošao (worker prekinut) postaje „interrupted“. Ne radi u web zahtevu.
 */
const CONCURRENCY = 3;
const TICK_MS = 3000;
const LOG_LINES = 400;
const running = new Set<string>();
const busyDomains = new Set<string>();

type Row = typeof contactSearches.$inferSelect;

/** Adrese iz oglasa koji su već u Scoutline-u i pominju domen firme. */
const leadMentions =
  (db: Db): LeadMentions =>
  async (domains) => {
    const rows = await db
      .select({ url: rawItems.url, body: rawItems.body })
      .from(rawItems)
      .where(or(...domains.map((d) => ilike(rawItems.body, `%@${d}%`))))
      .orderBy(sql`${rawItems.createdAt} desc`)
      .limit(50);
    return rows.map((r) => ({ url: r.url, text: r.body ?? "" }));
  };

async function finish(db: Db, id: string, status: "done" | "blocked" | "failed", diagnostic: string | null) {
  await db
    .update(contactSearches)
    .set({ status, diagnostic, finishedAt: new Date(), updatedAt: new Date(), error: status === "done" ? null : (MESSAGES[diagnostic ?? "error"] ?? MESSAGES.error!) })
    .where(and(eq(contactSearches.id, id), eq(contactSearches.status, "running")));
}

/** Pretraga čiji je rok prošao a još je „running“ (worker je prekinut) → failed / interrupted. */
export async function reconcileContactSearches(db: Db) {
  await db
    .update(contactSearches)
    .set({ status: "failed", diagnostic: "interrupted", error: MESSAGES.interrupted!, finishedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(contactSearches.status, "running"), lt(contactSearches.deadlineAt, new Date())));
}

async function claim(db: Db): Promise<Row | null> {
  const busy = [...busyDomains];
  const rows = await db.execute(sql`
    update ${contactSearches} set status = 'running', diagnostic = null, started_at = now(), updated_at = now(),
      deadline_at = now() + interval '330 seconds'
    where id = (
      select id from ${contactSearches}
      where status = 'pending' and (diagnostic is null or (diagnostic = 'domain_busy' and updated_at < now() - interval '30 seconds'))
        ${busy.length ? sql`and (domain is null or domain not in (${sql.join(busy.map((d) => sql`${d}`), sql`, `)}))` : sql``}
      order by created_at, position
      limit 1
      for update skip locked
    )
    returning id`);
  const id = (rows as unknown as Array<{ id: string }>)[0]?.id;
  if (!id) return null;
  const [row] = await db.select().from(contactSearches).where(eq(contactSearches.id, id));
  return row ?? null;
}

async function process(db: Db, row: Row) {
  const id = row.id;
  const log = [...(row.log ?? [])];
  let flushedAt = Date.now();
  const write = async (values: Partial<typeof contactSearches.$inferInsert> = {}) => {
    await db
      .update(contactSearches)
      .set({ ...values, log: log.slice(-LOG_LINES), updatedAt: new Date() })
      .where(and(eq(contactSearches.id, id), eq(contactSearches.status, "running")));
  };
  const logger = (line: string) => {
    log.push(line.slice(0, 300));
    if (Date.now() - flushedAt >= 2000) {
      flushedAt = Date.now();
      void write().catch(() => undefined);
    }
  };
  const store = (r: ContactResult) => write({ result: r as unknown as Record<string, unknown>, total: r.stats.total });

  const deadline = Deadline.in(DEADLINE_SECONDS - FINALIZE_SECONDS);
  const http = new NodeHttp();
  const resolver = new DomainResolver(http, nodeDns);
  const pipeline = new ContactPipeline(http, nodeDns, leadMentions(db));
  let records: OpenRecord[] | null = null;
  const openRecords = async () => {
    if (records) return records;
    http.withDeadline(deadline);
    try {
      return (records = await resolver.openRecords(row.query));
    } finally {
      http.withDeadline(null);
    }
  };
  const openOnly = async (): Promise<boolean> => {
    const withEmail = (await openRecords()).filter((r) => r.emails.length);
    if (!withEmail.length) return false;
    logger("No website was found; using the addresses open data lists for the company.");
    await store(await pipeline.openDataOnly(withEmail, logger));
    await finish(db, id, "done", "open_data_only");
    return true;
  };
  let lockedDomain: string | null = null;

  try {
    let domain = row.domain;
    const candidates = (row.candidates ?? []) as unknown as Candidate[];
    if (!domain && candidates.some((c) => c.openData && c.chosen)) {
      if (!(await openOnly())) {
        await write();
        await finish(db, id, "failed", "no_domain");
      }
      return;
    }
    if (!domain) {
      logger(`Looking for the website of “${row.query}”…`);
      http.withDeadline(deadline);
      let found: Candidate[];
      try {
        found = await resolver.resolve(row.query);
      } finally {
        http.withDeadline(null);
      }
      // Samo pogoci koji dele prvu reč: unos iz otvorenih podataka sa celim imenom i adresom je bolji odgovor.
      const strong = found.filter((c) => (c.rank ?? 0) <= 2);
      const open = strong.length ? [] : (await openRecords()).filter((r) => r.emails.length);
      if (open.length && found.length && !row.batchId) {
        const first = open[0]!;
        const option: Candidate = { domain: "", name: first.name, description: [first.place, first.source].filter(Boolean).join(" · "), source: first.source, openData: true };
        await write({ candidates: [option, ...found.slice(0, 5)] as unknown as Array<Record<string, unknown>> });
        await db.update(contactSearches).set({ status: "pending", diagnostic: "needs_choice", updatedAt: new Date() }).where(eq(contactSearches.id, id));
        return;
      }
      if (!found.length || open.length) {
        if (await openOnly()) return;
        await write();
        await finish(db, id, "failed", "no_domain");
        return;
      }
      found = found.slice(0, 6);
      if (!row.batchId && found.length > 1) {
        await write({ candidates: found as unknown as Array<Record<string, unknown>> });
        await db.update(contactSearches).set({ status: "pending", diagnostic: "needs_choice", updatedAt: new Date() }).where(eq(contactSearches.id, id));
        return;
      }
      domain = cleanDomain(found[0]!.domain);
      if (!domain) {
        await write();
        await finish(db, id, "failed", "invalid_domain");
        return;
      }
      logger(`Using ${domain}.`);
      await write({ domain, candidates: found as unknown as Array<Record<string, unknown>> });
    }

    if (busyDomains.has(domain)) {
      logger(`Another search for ${domain} is running; waiting for it to finish.`);
      await write();
      await db.update(contactSearches).set({ status: "pending", diagnostic: "domain_busy", startedAt: null, deadlineAt: null, updatedAt: new Date() }).where(eq(contactSearches.id, id));
      return;
    }
    busyDomains.add(domain);
    lockedDomain = domain;

    const maxPages = row.batchId ? Math.min(row.maxPages, 30) : row.maxPages;
    const result = await pipeline.run(domain, maxPages, logger, store, deadline, await openRecords());
    await store(result);
    if (result.blocked) await finish(db, id, "blocked", "unreachable");
    else await finish(db, id, "done", result.partial ? "time_limit" : null);
  } catch (e) {
    console.error("[contacts] greška", e);
    logger("The search stopped because of an unexpected error.");
    await write().catch(() => undefined);
    await finish(db, id, "failed", "error").catch(() => undefined);
  } finally {
    if (lockedDomain) busyDomains.delete(lockedDomain);
  }
}

let ticking = false;
async function tick(db: Db) {
  if (ticking) return;
  ticking = true;
  try {
    await reconcileContactSearches(db);
    while (running.size < CONCURRENCY) {
      const row = await claim(db);
      if (!row) break;
      running.add(row.id);
      void process(db, row).finally(() => running.delete(row.id));
    }
  } catch (e) {
    console.error("[contacts] greška u redu", e);
  } finally {
    ticking = false;
  }
}

/** Pokreće red pretraga kontakata (posebno od glavnog kruga worker-a, da duge pretrage ne koče izvore). */
export function startContactSearches(db: Db) {
  void tick(db);
  setInterval(() => void tick(db), TICK_MS);
}
