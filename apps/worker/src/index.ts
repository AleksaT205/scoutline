/**
 * Worker: periodično preuzima oglase sa izvora, ocenjuje ih i šalje dobre na Telegram.
 * Tok: izvor → novi oglasi → prefilter → lead → ocena (AI ili pravila) → Telegram.
 */
import { createDb, settings } from "@radar/db";
import { CONNECTORS } from "./connectors/sources.js";
import { aiConfigured } from "@radar/scoring";
import { telegramConfigured } from "@radar/scoring";
import { maybeLearn, maybePickToday } from "./pipeline/picks.js";
import { checkLeadLinks, maybeExpireLeads } from "./pipeline/expire.js";
import { clearRunRequest, ingest, lastSuccess, notifyNew, purgeExpired, registerSources, scorePending, sourceControls, backfillEngagement } from "./pipeline/run.js";
import { githubConfigured, syncGithub } from "./pipeline/github.js";
import { refreshRuntime } from "./runtime.js";
import { maybeLearnRouterRules } from "./pipeline/router-learn.js";
import { startContactSearches } from "./pipeline/contacts.js";
import { outreachTick } from "./pipeline/outreach.js";

const GITHUB_EVERY_MS = 5 * 60_000;
let githubAt = 0;

const TICK_MS = Number(process.env.WORKER_INTERVAL_MS ?? 60_000);
const SCORE_BATCH = Number(process.env.SCORE_BATCH ?? 10);
const ENABLED = (process.env.SOURCES ?? CONNECTORS.map((c) => c.id).join(",")).split(",");

const db = createDb();
// Izvor bez podešavanja (npr. Email-in bez IMAP naloga, SAM.gov bez ključa) se ne pokreće.
// Podešavanja mogu da se promene u aplikaciji, pa se lista proverava na svaki krug.
await refreshRuntime(db);
const activeConnectors = () => CONNECTORS.filter((c) => ENABLED.includes(c.id) && (c.enabled?.() ?? true));
const connectors = activeConnectors();
const skipped = CONNECTORS.filter((c) => c.enabled && !c.enabled()).map((c) => c.id);
const registered = new Set(connectors.map((c) => c.id));
const lastRun = new Map<string, number>();
let busy = false;
let engagementDone = false;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    await refreshRuntime(db);
    const now = activeConnectors();
    const fresh = now.filter((c) => !registered.has(c.id));
    if (fresh.length) {
      await registerSources(db, fresh);
      fresh.forEach((c) => registered.add(c.id));
      console.log(`[worker] uključeni izvori: ${fresh.map((c) => c.id).join(", ")}`);
    }
    const controls = await sourceControls(db);
    for (const c of now) {
      const ctl = controls.get(c.id);
      const last = lastRun.get(c.id) ?? 0;
      const manual = !!ctl?.runAt && ctl.runAt.getTime() > last; // „Run now“ radi i za pauziran izvor
      const due = (ctl?.enabled ?? true) && Date.now() - last >= (ctl?.interval ?? c.intervalMinutes) * 60_000;
      if (!due && !manual) continue;
      lastRun.set(c.id, Date.now());
      await ingest(db, c);
      if (manual) await clearRunRequest(db, c.id);
    }
    await scorePending(db, SCORE_BATCH);
    // Faza 22: vrsta angažmana za stare leadove (po 500 u krugu, dok ih ima)
    if (!engagementDone) {
      let n = 0;
      for (let k = 0; k < 10; k++) {
        const done = await backfillEngagement(db); // po 500; do 5.000 u jednom krugu
        n += done;
        if (done < 500) {
          engagementDone = true;
          break;
        }
      }
      if (n) console.log(`[engagement] popunjeno ${n}${engagementDone ? " — gotovo" : ""}`);
    }
    // Faza 24: Scout-ov dnevni izbor (posle popunjavanja vrste angažmana, da stalni poslovi sigurno ne uđu)
    await maybeLearn(db).catch((e) => console.warn("[learn]", (e as Error).message));
    if (engagementDone) await maybePickToday(db).catch((e) => console.warn("[scout]", (e as Error).message));
    // Oglasi koji više ne važe: rok prošao / star bez roka (dnevno), link više ne postoji (po malo u svakom krugu)
    await maybeExpireLeads(db).catch((e) => console.warn("[expire]", (e as Error).message));
    await checkLeadLinks(db).catch((e) => console.warn("[expire]", (e as Error).message));
    await notifyNew(db);
    await purgeExpired(db);
    // Delivery: PR-ovi → status taskova (na 5 min)
    if (githubConfigured() && Date.now() - githubAt >= GITHUB_EVERY_MS) {
      githubAt = Date.now();
      await syncGithub(db);
    }
    // Faza 18: slanje odobrenih poruka, čitanje odgovora, nacrti podsetnika
    await outreachTick(db).catch((e) => console.warn("[outreach]", (e as Error).message));
    // AI Router: predlozi izmene pravila iz statistike (jednom dnevno, bez poziva modela)
    await maybeLearnRouterRules(db);
    // Otkucaj srca — API proverava da worker radi (monitoring)
    const beat = { at: new Date().toISOString(), ai: aiConfigured() };
    await db.insert(settings).values({ key: "worker_heartbeat", value: beat }).onConflictDoUpdate({ target: settings.key, set: { value: beat, updatedAt: new Date() } });
  } catch (e) {
    console.error("[worker] greška", e);
  } finally {
    busy = false;
  }
}

await registerSources(db, connectors);
for (const [id, at] of await lastSuccess(db)) lastRun.set(id, at);
console.log(
  `[worker] start · izvori: ${connectors.map((c) => c.id).join(", ")}${skipped.length ? ` (nije podešeno: ${skipped.join(", ")})` : ""} · AI: ${aiConfigured() ? "da" : "ne (pravila)"} · Telegram: ${telegramConfigured() ? "da" : "ne"} · GitHub: ${githubConfigured() ? "da" : "ne"}`,
);
// Faza 17: pretrage kontakata imaju svoj red (traju do 4 min, ne smeju da koče izvore)
startContactSearches(db);
await tick();
setInterval(() => void tick(), TICK_MS);
