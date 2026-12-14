import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "@radar/db";
import { createApp } from "./app.js";
import { startWatchdog } from "./monitor.js";
import { startAgentPoller } from "./agents.js";
import { recordError } from "./errors.js";
import { startAutodeploy } from "./autodeploy.js";
import { startSalesJobs } from "./sales.js";
import { startSiteMonitor } from "./project-extras.js";
import { startRouterJobs } from "./router-jobs.js";
import { refreshRuntime } from "./runtime.js";
import { ensureEnvOwner } from "./auth.js";
import { ensureCompanyProfile } from "./company-seed.js";

// Migracije baze se pokreću pri svakom startu (bezbedno — primenjuje samo nove).
// src/ i dist/ su na istoj dubini, pa ista relativna putanja radi u razvoju i posle build-a.
const migrationsFolder =
  process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL("../../../packages/db/migrations", import.meta.url));

const db = createDb();
await migrate(db, { migrationsFolder });
console.log("baza: migracije primenjene");
// Owner nalog iz env-a (OWNER_EMAIL / OWNER_PASSWORD), ako je podešen
await ensureEnvOwner(db).catch((e) => console.warn("[owner]", (e as Error).message));

// Integracije (Settings → Integrations, inače env) — osvežavaju se na minut
await refreshRuntime(db).catch((e) => console.warn("[integrations]", (e as Error).message));
setInterval(() => void refreshRuntime(db).catch(() => undefined), 60_000);

// Jednokratno: šta firma radi (pravila ocenjivanja) i ljudi u Talent — u pozadini, ne zadržava start
void ensureCompanyProfile(db).catch((e) => console.warn("[setup]", (e as Error).message));

const app = createApp(() => db);
startWatchdog(() => db);
startAgentPoller(() => db);
startAutodeploy(() => db);
startSalesJobs(() => db);
startSiteMonitor(() => db);
startRouterJobs(() => db);
// Greške van zahteva (pozadinski poslovi): zabeleži, ne obaraj server
process.on("unhandledRejection", (e) => {
  const err = e instanceof Error ? e : new Error(String(e));
  console.error("[api] unhandled rejection:", err);
  void recordError(db, { source: "api", message: err.message, stack: err.stack, url: "background" }).catch(() => undefined);
});
const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => console.log(`radar-api na http://localhost:${port}`));
