import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { contactMarks, decryptSecret, encryptSecret, leadEvents, leads, outreachMessages, outreachOptOuts, outreachReplies, rawItems, settings, type Db, type Secret } from "@radar/db";
import { sendTelegramText } from "@radar/scoring";
import { newMessageId, sendMessage, type IncomingMail, type MailAccount } from "./mail.js";
import { DEFAULTS, MAX_FOLLOW_UPS, canSendNow, classifyReply, composeBody, followUpSubject, isOptedOut, startOfDay, type OutreachSettings, type ReplyClass } from "./rules.js";

/**
 * Faza 18 — rad sa bazom koji dele API i worker: podešavanja sanduča (lozinka šifrovana), slanje odobrenih poruka
 * u dozvoljenim terminima, nacrti podsetnika i posledice odgovora (lead → Replied, odjava, bounce).
 */
type StoredSettings = Partial<OutreachSettings> & { password?: Secret };
const KEY = "outreach";
const ESC = (s: string) => s.replace(/[&<>]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);

export function emptySettings(): OutreachSettings {
  return { fromName: "", fromEmail: "", smtpHost: "", smtpPort: 465, smtpSecure: true, imapHost: "", imapPort: 993, user: "", dailyLimit: DEFAULTS.dailyLimit, followUpDays: DEFAULTS.followUpDays, signature: "", autoSend: false };
}

export async function readSettings(db: Db): Promise<{ settings: OutreachSettings; passwordHint: string | null; password: string | null }> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY)).limit(1);
  const v = (row?.value ?? {}) as StoredSettings;
  const { password, ...rest } = v;
  return { settings: { ...emptySettings(), ...rest }, passwordHint: password?.hint ?? null, password: decryptSecret(password) };
}

/** Čuva podešavanja; lozinka se menja samo kad je poslata (prazno = ostaje stara, null = briše se). */
export async function writeSettings(db: Db, next: Partial<OutreachSettings>, password?: string | null) {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY)).limit(1);
  const cur = (row?.value ?? {}) as StoredSettings;
  const value: StoredSettings = { ...cur, ...next };
  if (password === null) delete value.password;
  else if (password) value.password = encryptSecret(password);
  await db.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}

/** Nalog spreman za slanje, ili null kad sanduče nije podešeno. */
export async function loadAccount(db: Db): Promise<MailAccount | null> {
  const { settings: s, password } = await readSettings(db);
  if (!s.fromEmail || !s.smtpHost || !s.user || !password) return null;
  return { ...s, imapHost: s.imapHost || s.smtpHost.replace(/^smtp\./, "imap."), password };
}

export async function optOutSet(db: Db): Promise<Set<string>> {
  return new Set((await db.select({ v: outreachOptOuts.value }).from(outreachOptOuts)).map((r) => r.v));
}

export async function addOptOut(db: Db, value: string, source: "reply" | "manual", actor: string | null, reason?: string) {
  const v = value.trim().toLowerCase();
  await db.insert(outreachOptOuts).values({ value: v, source, actor, reason: reason ?? null }).onConflictDoNothing();
  // Sve što još nije poslato tom primaocu (ili domenu) se otkazuje.
  const pending = await db.select({ id: outreachMessages.id, to: outreachMessages.toEmail }).from(outreachMessages).where(inArray(outreachMessages.status, ["draft", "approved"]));
  const ids = pending.filter((p) => isOptedOut(p.to, [v])).map((p) => p.id);
  if (ids.length) await db.update(outreachMessages).set({ status: "cancelled", error: "Opted out", updatedAt: new Date() }).where(inArray(outreachMessages.id, ids));
}

export async function cancelThread(db: Db, threadId: string, reason: string) {
  await db
    .update(outreachMessages)
    .set({ status: "cancelled", error: reason, updatedAt: new Date() })
    .where(and(eq(outreachMessages.threadId, threadId), inArray(outreachMessages.status, ["draft", "approved"])));
}

async function setMark(db: Db, email: string, mark: "replied" | "bounced", actor: string) {
  const values = { email, domain: email.split("@")[1] ?? "", mark, actor, updatedAt: new Date() };
  await db.insert(contactMarks).values(values).onConflictDoUpdate({ target: contactMarks.email, set: values });
}

/** Posle slanja: lead „new“ prelazi u „contacted“, uz zapis u istoriji. */
export async function afterSent(db: Db, msg: { id: string; leadId: string; toEmail: string; step: number }, via: "smtp" | "manual", actor: string) {
  const [lead] = await db.select({ status: leads.status }).from(leads).where(eq(leads.id, msg.leadId)).limit(1);
  if (lead?.status === "new") {
    await db.update(leads).set({ status: "contacted", updatedAt: new Date() }).where(eq(leads.id, msg.leadId));
    await db.insert(leadEvents).values({ leadId: msg.leadId, type: "status_changed", data: { from: "new", to: "contacted" }, actor });
  }
  await db.insert(leadEvents).values({ leadId: msg.leadId, type: "email_sent", data: { to: msg.toEmail, step: msg.step, via, messageId: msg.id }, actor });
}

/**
 * Posledice odgovora. Svaki ljudski odgovor zaustavlja podsetnike i pomera lead u „replied“; odjava dodaje adresu na
 * listu; bounce označava adresu kao Bounced (Contacts je više ne nudi); automatski odgovor ne menja ništa.
 */
export async function applyReply(
  db: Db,
  r: { threadId: string | null; leadId: string | null; fromEmail: string; subject: string; text: string; cls: ReplyClass; classifiedBy: string; messageId?: string | null; receivedAt?: Date; bouncedTo?: string | null },
  actor = "outreach",
): Promise<boolean> {
  if (r.messageId) {
    const [dup] = await db.select({ id: outreachReplies.id }).from(outreachReplies).where(eq(outreachReplies.messageId, r.messageId)).limit(1);
    if (dup) return false;
  }
  await db.insert(outreachReplies).values({
    threadId: r.threadId, leadId: r.leadId, fromEmail: r.fromEmail, subject: r.subject.slice(0, 300), text: r.text.slice(0, 8000), class: r.cls, classifiedBy: r.classifiedBy,
    messageId: r.messageId ?? null, receivedAt: r.receivedAt ?? new Date(), handled: r.cls === "auto_reply",
  });
  if (r.cls === "auto_reply") return true;
  if (r.threadId) await cancelThread(db, r.threadId, r.cls === "bounce" ? "Bounced" : "Replied");
  if (r.cls === "bounce") {
    if (r.bouncedTo) await setMark(db, r.bouncedTo, "bounced", actor);
    if (r.threadId) await db.update(outreachMessages).set({ error: "Bounced", updatedAt: new Date() }).where(and(eq(outreachMessages.threadId, r.threadId), eq(outreachMessages.status, "sent")));
    return true;
  }
  if (r.cls === "unsubscribe") await addOptOut(db, r.fromEmail, "reply", actor, "Asked not to be contacted");
  if (r.leadId) {
    const [lead] = await db.select({ status: leads.status, title: rawItems.title }).from(leads).innerJoin(rawItems, eq(leads.rawItemId, rawItems.id)).where(eq(leads.id, r.leadId)).limit(1);
    if (lead && (lead.status === "new" || lead.status === "contacted")) {
      await db.update(leads).set({ status: "replied", updatedAt: new Date() }).where(eq(leads.id, r.leadId));
      await db.insert(leadEvents).values({ leadId: r.leadId, type: "status_changed", data: { from: lead.status, to: "replied" }, actor });
    }
    await db.insert(leadEvents).values({ leadId: r.leadId, type: "reply_received", data: { from: r.fromEmail, class: r.cls }, actor });
    if (lead) {
      const label = { interested: "👍 Interested", later: "⏳ Later", not_interested: "✋ Not interested", wrong_person: "↪️ Wrong person", unsubscribe: "🚫 Unsubscribed", other: "💬 Reply" }[r.cls as string] ?? "💬 Reply";
      await sendTelegramText(`${label} — <b>${ESC(r.fromEmail)}</b>\n${ESC(lead.title.slice(0, 160))}\n\n${ESC(r.text.slice(0, 400))}`).catch(() => false);
    }
  }
  if (r.cls !== "unsubscribe") await setMark(db, r.fromEmail, "replied", actor);
  return true;
}

/** Dolazni mejl → razgovor (po In-Reply-To / References, inače po adresi pošiljaoca) → applyReply. */
export async function handleIncoming(db: Db, m: IncomingMail): Promise<boolean> {
  const cls = classifyReply({ from: m.from, subject: m.subject, text: m.text, headers: m.headers });
  const ids = [m.inReplyTo, ...m.references].filter((x): x is string => !!x);
  let thread: { threadId: string; leadId: string; toEmail: string } | undefined;
  if (ids.length)
    [thread] = await db.select({ threadId: outreachMessages.threadId, leadId: outreachMessages.leadId, toEmail: outreachMessages.toEmail }).from(outreachMessages).where(inArray(outreachMessages.messageId, ids)).limit(1);
  let bouncedTo: string | null = null;
  if (!thread && cls === "bounce") {
    // Odbijena poruka: primalac je u tekstu obaveštenja.
    const sent = await db.select({ threadId: outreachMessages.threadId, leadId: outreachMessages.leadId, toEmail: outreachMessages.toEmail }).from(outreachMessages).where(eq(outreachMessages.status, "sent")).orderBy(desc(outreachMessages.sentAt)).limit(500);
    thread = sent.find((s) => m.text.toLowerCase().includes(s.toEmail.toLowerCase()));
  }
  if (!thread && m.from)
    [thread] = await db
      .select({ threadId: outreachMessages.threadId, leadId: outreachMessages.leadId, toEmail: outreachMessages.toEmail })
      .from(outreachMessages)
      .where(and(eq(outreachMessages.toEmail, m.from), eq(outreachMessages.status, "sent")))
      .orderBy(desc(outreachMessages.sentAt))
      .limit(1);
  if (!thread) return false; // nije odgovor na naše poruke — ostaje u sandučetu za čoveka
  if (cls === "bounce") bouncedTo = thread.toEmail;
  return applyReply(db, { threadId: thread.threadId, leadId: thread.leadId, fromEmail: cls === "bounce" ? thread.toEmail : m.from, subject: m.subject, text: m.text, cls, classifiedBy: "rules", messageId: m.messageId, receivedAt: m.date, bouncedTo });
}

/** Tekst podsetnika (bez AI-a; čovek ga menja pre odobrenja). */
export function followUpText(lang: string, step: number, name: string | null): string {
  const hi = lang === "sr" ? `Poštovani${name ? ` ${name}` : ""},` : lang === "de" ? `Guten Tag${name ? ` ${name}` : ""},` : `Hi${name ? ` ${name}` : ""},`;
  if (lang === "sr")
    return step === 1
      ? `${hi}\n\nsamo da vratim prethodnu poruku na vrh — da li bi kratak poziv od 15 minuta bio koristan ove ili sledeće nedelje?`
      : `${hi}\n\nposlednja poruka od mene: ako sada nije pravi trenutak, potpuno razumem. Ako se potreba pojavi kasnije, slobodno odgovorite na ovaj mejl.`;
  if (lang === "de")
    return step === 1
      ? `${hi}\n\nich wollte meine letzte Nachricht kurz wieder nach oben holen — wäre ein kurzes Gespräch (15 Minuten) diese oder nächste Woche hilfreich?`
      : `${hi}\n\nletzte Nachricht von mir: Wenn es gerade nicht passt, verstehe ich das gut. Falls der Bedarf später entsteht, antworten Sie einfach auf diese E-Mail.`;
  return step === 1
    ? `${hi}\n\njust bringing my last note back to the top — would a short 15-minute call this week or next be useful?`
    : `${hi}\n\nlast note from me: if now isn't the right time, no problem at all. If the need comes up later, just reply to this email.`;
}

/**
 * Nacrti podsetnika: razgovor bez odgovora, poslednja poslata poruka starija od zadatog broja dana i nema poruke koja
 * čeka → novi NACRT (step+1) u redu za odobravanje. Najviše dva podsetnika.
 */
export async function draftFollowUps(db: Db, now = new Date()): Promise<number> {
  const { settings: s } = await readSettings(db);
  const days = s.followUpDays.length ? s.followUpDays : DEFAULTS.followUpDays;
  const sent = await db.select().from(outreachMessages).where(and(eq(outreachMessages.status, "sent"), eq(outreachMessages.followUps, true), isNotNull(outreachMessages.sentAt))).orderBy(desc(outreachMessages.step));
  const byThread = new Map<string, typeof sent[number]>();
  for (const m of sent) if (!byThread.has(m.threadId) || byThread.get(m.threadId)!.step < m.step) byThread.set(m.threadId, m);
  const optOuts = await optOutSet(db);
  let n = 0;
  for (const last of byThread.values()) {
    if (last.step >= MAX_FOLLOW_UPS || last.error === "Bounced") continue;
    const wait = days[last.step] ?? days.at(-1) ?? 7;
    if (now.getTime() - last.sentAt!.getTime() < wait * 86_400_000) continue;
    const [open] = await db.select({ id: outreachMessages.id }).from(outreachMessages).where(and(eq(outreachMessages.threadId, last.threadId), inArray(outreachMessages.status, ["draft", "approved"]))).limit(1);
    const [stopped] = await db.select({ id: outreachMessages.id }).from(outreachMessages).where(and(eq(outreachMessages.threadId, last.threadId), eq(outreachMessages.status, "cancelled"))).limit(1);
    const [replied] = await db.select({ id: outreachReplies.id }).from(outreachReplies).where(and(eq(outreachReplies.threadId, last.threadId), sql`${outreachReplies.class} <> 'auto_reply'`)).limit(1);
    if (open || stopped || replied || isOptedOut(last.toEmail, optOuts)) continue;
    await db.insert(outreachMessages).values({
      threadId: last.threadId, leadId: last.leadId, step: last.step + 1, toEmail: last.toEmail, toName: last.toName, lang: last.lang,
      subject: followUpSubject(last.subject), body: followUpText(last.lang, last.step + 1, last.toName), inReplyTo: last.messageId, createdBy: "outreach",
    });
    n++;
  }
  return n;
}

/**
 * Šalje odobrene poruke čiji je termin stigao: radni dan i radno vreme, razmak između poruka i dnevni limit.
 * Jedna poruka po pozivu (worker zove na svaki krug), pa razmak važi prirodno.
 */
export async function sendDue(db: Db, now = new Date()): Promise<"sent" | "idle" | "no_account" | "waiting" | "failed"> {
  const account = await loadAccount(db);
  if (!account || !account.autoSend) return "no_account"; // samo ručno slanje: worker ne šalje ništa
  const [due] = await db
    .select()
    .from(outreachMessages)
    .where(and(eq(outreachMessages.status, "approved"), sql`(${outreachMessages.sendAfter} is null or ${outreachMessages.sendAfter} <= now())`))
    .orderBy(asc(outreachMessages.approvedAt))
    .limit(1);
  if (!due) return "idle";
  const [last] = await db.select({ at: outreachMessages.sentAt }).from(outreachMessages).where(eq(outreachMessages.sentVia, "smtp")).orderBy(desc(outreachMessages.sentAt)).limit(1);
  const [today] = await db.select({ n: sql<number>`count(*)::int` }).from(outreachMessages).where(and(eq(outreachMessages.sentVia, "smtp"), gte(outreachMessages.sentAt, startOfDay(now))));
  if (!canSendNow(now, { lastSentAt: last?.at ?? null, sentToday: today?.n ?? 0, dailyLimit: account.dailyLimit || DEFAULTS.dailyLimit })) return "waiting";
  if (isOptedOut(due.toEmail, await optOutSet(db))) {
    await db.update(outreachMessages).set({ status: "cancelled", error: "Opted out", updatedAt: new Date() }).where(eq(outreachMessages.id, due.id));
    return "idle";
  }
  const [bounced] = await db.select({ e: contactMarks.email }).from(contactMarks).where(and(eq(contactMarks.email, due.toEmail), eq(contactMarks.mark, "bounced"))).limit(1);
  if (bounced) {
    await db.update(outreachMessages).set({ status: "cancelled", error: "Address bounced earlier", updatedAt: new Date() }).where(eq(outreachMessages.id, due.id));
    return "idle";
  }
  // Prethodne poruke razgovora za References.
  const thread = await db.select({ messageId: outreachMessages.messageId }).from(outreachMessages).where(and(eq(outreachMessages.threadId, due.threadId), eq(outreachMessages.status, "sent"))).orderBy(asc(outreachMessages.step));
  const refs = thread.map((t) => t.messageId).filter((x): x is string => !!x);
  const messageId = newMessageId(account.fromEmail);
  // Rezervacija pre slanja: drugi proces je ne može poslati dvaput.
  const claimed = await db.update(outreachMessages).set({ status: "sent", sentVia: "smtp", sentAt: new Date(), messageId, attempts: due.attempts + 1, updatedAt: new Date() }).where(and(eq(outreachMessages.id, due.id), eq(outreachMessages.status, "approved"))).returning({ id: outreachMessages.id });
  if (!claimed.length) return "idle";
  const lang = (due.lang === "sr" || due.lang === "de" ? due.lang : "en") as "en" | "sr" | "de";
  const res = await sendMessage(account, { to: due.toEmail, subject: due.subject, text: composeBody(due.body, account.signature, lang), messageId, inReplyTo: refs.at(-1) ?? due.inReplyTo, references: refs });
  if (!res.ok) {
    const retry = !res.permanent && due.attempts + 1 < 3;
    await db
      .update(outreachMessages)
      .set({ status: retry ? "approved" : "failed", sentAt: null, sentVia: null, messageId: null, error: res.error, sendAfter: retry ? new Date(Date.now() + 30 * 60_000) : due.sendAfter, updatedAt: new Date() })
      .where(eq(outreachMessages.id, due.id));
    if (res.permanent) await setMark(db, due.toEmail, "bounced", "outreach");
    return "failed";
  }
  await afterSent(db, due, "smtp", due.approvedBy ?? "outreach");
  return "sent";
}

export const replyClasses: ReplyClass[] = ["interested", "later", "not_interested", "wrong_person", "unsubscribe", "auto_reply", "bounce", "other"];
