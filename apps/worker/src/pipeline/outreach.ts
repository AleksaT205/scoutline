import type { Db } from "@radar/db";
import { draftFollowUps, handleIncoming, loadAccount, readNewMail, sendDue } from "@radar/outreach";

/**
 * Faza 18 — posao u pozadini za javljanje: šalje ODOBRENE poruke (jedna po krugu, u radno vreme, uz dnevni limit),
 * čita odgovore iz sanduča za javljanje (na 5 min) i pravi NACRTE podsetnika (na sat) koji opet čekaju odobrenje.
 */
const READ_EVERY_MS = 5 * 60_000;
const FOLLOW_UP_EVERY_MS = 60 * 60_000;
let readAt = 0;
let followAt = 0;

export async function outreachTick(db: Db) {
  const sent = await sendDue(db);
  if (sent === "sent") console.log("[outreach] poslata 1 poruka");
  if (sent === "failed") console.warn("[outreach] slanje nije uspelo (vidi poruku u redu)");

  if (Date.now() - readAt >= READ_EVERY_MS) {
    readAt = Date.now();
    const account = await loadAccount(db);
    if (account) {
      let matched = 0;
      const n = await readNewMail(account, async (m) => {
        if (await handleIncoming(db, m)) matched++;
      });
      if (n) console.log(`[outreach] pročitano ${n} mejlova, ${matched} odgovora na naše poruke`);
    }
  }
  if (Date.now() - followAt >= FOLLOW_UP_EVERY_MS) {
    followAt = Date.now();
    const n = await draftFollowUps(db);
    if (n) console.log(`[outreach] ${n} nacrta podsetnika čeka odobrenje`);
  }
}
