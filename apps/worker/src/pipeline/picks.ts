import { computeOutcomeBoost, pickToday, type Db } from "@radar/db";
import { belgradeDay } from "@radar/shared";
import { sendTelegramText, telegramConfigured } from "@radar/scoring";

/**
 * Scout-ov dnevni izbor (Faza 24): u 07:00 po Beogradu, a pri pokretanju odmah ako za danas još nema izbora.
 * Posle izbora: pretraga kontakata za izabrane (u pickToday) i jedna jutarnja poruka na Telegram.
 */
const DASHBOARD_URL = (process.env.DASHBOARD_URL ?? "https://scoutline-app.netlify.app").replace(/\/+$/, "");
const esc = (s: string) => s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
let doneFor = "";
let startup = true;
let learnedFor = "";

/** Učenje iz ishoda (Faza 26): jednom dnevno (i pri pokretanju), pre jutarnjeg izbora. */
export async function maybeLearn(db: Db) {
  const { day } = belgradeDay();
  if (learnedFor === day) return;
  learnedFor = day;
  const b = await computeOutcomeBoost(db);
  console.log(`[learn] ${b.outcomes} ishoda, ${b.segments.length} segmenata utiče na ocenu`);
}

export async function maybePickToday(db: Db) {
  const { day, hour } = belgradeDay();
  if (doneFor === day) return;
  if (!startup && hour < 7) return;
  startup = false;
  const r = await pickToday(db, { actor: "Scout (agent)" });
  doneFor = day;
  if (!r.created) return;
  console.log(`[scout] izbor za ${day}: ${r.picks.length} leadova`);
  if (r.toppedUp || !telegramConfigured()) return; // dopuna postojećeg izbora ne šalje poruku ponovo
  const kind = (e: string | null, t: string | null) => (t === "tender" ? "Tender" : e === "freelance" ? "Freelance" : "Company");
  const lines = r.picks.slice(0, 5).map((p) => `${p.place}. <b>${esc(p.title.slice(0, 90))}</b>${p.company ? ` — ${esc(p.company.slice(0, 50))}` : ""}\n   ${kind(p.engagement, p.leadType)} · ${p.score ?? 0}${p.reasons.length ? ` · ${esc(p.reasons.slice(0, 2).join(" · "))}` : ""}`);
  await sendTelegramText([`☀️ <b>Scout's picks for today</b>`, "", ...lines, ...(r.picks.length > 5 ? ["", `+ ${r.picks.length - 5} more on Today`] : []), "", `<a href="${esc(DASHBOARD_URL)}/#/today">Open Today</a>`].join("\n"));
}
