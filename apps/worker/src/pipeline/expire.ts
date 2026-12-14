import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { leadEvents, leads, rawItems, type Db } from "@radar/db";
import { EXPIRY_DAYS, belgradeDay, expiryReason } from "@radar/shared";
import { USER_AGENT } from "../connectors/types.js";

/**
 * Oglasi koji više ne važe se sklanjaju iz liste (status hidden + događaj sa razlogom):
 *  1. rok prošao, ili bez roka i star (pravila u @radar/shared lead-expiry) — jednom dnevno, sve odjednom;
 *  2. link više ne postoji (404 / 410) — po malo u svakom krugu, prvo najbolji leadovi.
 * Diraju se samo novi leadovi koje tim nije sačuvao; sve se vidi u detalju leada i može da se vrati.
 */
const DAY = 86_400_000;
const ACTOR = "Scoutline";

async function hide(db: Db, items: Array<{ id: string; reason: string }>, kind: "expired" | "gone") {
  for (let k = 0; k < items.length; k += 500) {
    const part = items.slice(k, k + 500);
    const ids = part.map((x) => x.id);
    const done = await db.update(leads).set({ status: "hidden", updatedAt: new Date() }).where(and(inArray(leads.id, ids), eq(leads.status, "new"))).returning({ id: leads.id });
    const ok = new Set(done.map((d) => d.id));
    const events = part.filter((x) => ok.has(x.id));
    if (events.length) await db.insert(leadEvents).values(events.flatMap((x) => [{ leadId: x.id, type: "status_changed", data: { from: "new", to: "hidden", reason: x.reason, auto: kind }, actor: ACTOR }]));
  }
}

let expiredFor = "";
/** Jednom dnevno (i pri startu): rok prošao ili star oglas bez roka. */
export async function maybeExpireLeads(db: Db): Promise<void> {
  const { day } = belgradeDay();
  if (expiredFor === day) return;
  const now = Date.now();
  const oldest = new Date(now - Math.min(...Object.values(EXPIRY_DAYS)) * DAY).toISOString();
  const rows = await db
    .select({ id: leads.id, leadType: leads.leadType, source: rawItems.sourceId, deadline: rawItems.deadline, postedAt: rawItems.postedAt, createdAt: leads.createdAt })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(and(eq(leads.status, "new"), isNull(leads.savedAt), or(lt(rawItems.deadline, new Date(now - DAY)), sql`coalesce(${rawItems.postedAt}, ${leads.createdAt}) < ${oldest}::timestamptz`)));
  const out: Array<{ id: string; reason: string }> = [];
  for (const r of rows) {
    const reason = expiryReason(r, now);
    if (reason) out.push({ id: r.id, reason });
  }
  await hide(db, out, "expired");
  expiredFor = day;
  if (out.length) console.log(`[expire] sklonjeno ${out.length} isteklih leadova (od ${rows.length} proverenih)`);
}

const CHECK_PER_TICK = 12;
const RECHECK_DAYS = 3;
/** U svakom krugu: da li link oglasa još postoji. 404 / 410 → lead se sklanja. Ostale greške (blokada, mreža) ne znače ništa. */
export async function checkLeadLinks(db: Db): Promise<void> {
  const rows = await db
    .select({ id: leads.id, rawId: rawItems.id, url: rawItems.url })
    .from(leads)
    .innerJoin(rawItems, eq(leads.rawItemId, rawItems.id))
    .where(
      and(
        eq(leads.status, "new"),
        isNull(leads.duplicateOf),
        sql`${rawItems.url} like 'http%'`,
        sql`${rawItems.sourceId} not like 'email%'`, // linkovi iz mejlova traže prijavu
        lt(leads.createdAt, new Date(Date.now() - 2 * DAY)),
        or(isNull(rawItems.linkCheckedAt), lt(rawItems.linkCheckedAt, new Date(Date.now() - RECHECK_DAYS * DAY))),
      ),
    )
    .orderBy(sql`${rawItems.linkCheckedAt} asc nulls first`, sql`${leads.score} desc nulls last`)
    .limit(CHECK_PER_TICK);
  if (!rows.length) return;
  const gone: Array<{ id: string; reason: string }> = [];
  await Promise.all(
    rows.map(async (r) => {
      try {
        const res = await fetch(r.url, { method: "GET", redirect: "follow", headers: { "User-Agent": USER_AGENT, Accept: "text/html,*/*" }, signal: AbortSignal.timeout(12_000) });
        void res.body?.cancel().catch(() => undefined);
        if (res.status === 404 || res.status === 410) gone.push({ id: r.id, reason: `The ad is no longer online (HTTP ${res.status})` });
      } catch {
        /* mreža ili blokada — ne zaključujemo ništa */
      }
    }),
  );
  await db.update(rawItems).set({ linkCheckedAt: new Date() }).where(inArray(rawItems.id, rows.map((r) => r.rawId)));
  await hide(db, gone, "gone");
  if (gone.length) console.log(`[expire] ${gone.length} oglasa više ne postoji (od ${rows.length} proverenih linkova)`);
}
