/**
 * Faza 18 — pravila javljanja leadovima (bez mreže, bez baze): razvrstavanje odgovora, opt-out, termini slanja,
 * upozorenja o pristanku po zemlji i potpis sa odjavom. Ništa ne ide napolje bez odobrenja čoveka; ova pravila
 * samo odlučuju KADA i KAKO, nikad DA LI.
 */

export const OUTREACH_STATUSES = ["draft", "approved", "sent", "failed", "rejected", "cancelled"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];
export const REPLY_CLASSES = ["interested", "later", "not_interested", "wrong_person", "unsubscribe", "auto_reply", "bounce", "other"] as const;
export type ReplyClass = (typeof REPLY_CLASSES)[number];

/** Podrazumevana podešavanja: mali dnevni obim (zagrevanje), najviše dva podsetnika. */
export const DEFAULTS = {
  dailyLimit: 20,
  followUpDays: [4, 9] as number[],
  minGapMinutes: 3,
  /** Radno vreme primaoca, približno: radni dan 8–17 po Beogradu (isto vreme zona kao DACH). */
  sendFromHour: 8,
  sendToHour: 17,
  timeZone: "Europe/Belgrade",
};
export const MAX_FOLLOW_UPS = 2;

export interface OutreachSettings {
  fromName: string;
  fromEmail: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  user: string;
  dailyLimit: number;
  followUpDays: number[];
  signature: string;
  /** false (podrazumevano) = poruke se šalju samo ručno iz ličnog mejla; worker ništa ne šalje */
  autoSend: boolean;
}

const OPT_OUT = /\b(unsubscribe|remove me|opt[ -]?out|stop (?:emailing|sending)|don'?t (?:contact|email) (?:me|us)|no thanks|not interested, please remove|abmelden|austragen|keine (?:weiteren )?(?:e-?mails|werbung|nachrichten)|bitte nicht mehr|odjavi|ne (?:šaljite|saljite)|ne želim(?:o)? (?:više )?(?:poruke|mejlove))\b/i;
const NOT_INTERESTED = /\b(not interested|no interest|no need|we(?:'re| are) (?:good|fine|covered|all set)|kein (?:interesse|bedarf)|nicht interessiert|haben (?:bereits|schon) (?:einen|eine) (?:partner|dienstleister|agentur)|nije nam potrebno|nismo zainteresovani|ne treba nam)\b/i;
const LATER = /\b(later|next (?:quarter|year|month)|in (?:a few|some) (?:weeks|months)|not (?:right )?now|reach out (?:again )?in|get back to (?:you|us) (?:in|later)|später|nächste[ns]? (?:jahr|quartal|monat)|aktuell nicht|derzeit nicht|kasnije|sledeće godine|sledećeg meseca|javite se (?:za|kroz))\b/i;
const WRONG = /\b(wrong person|not the right (?:person|contact)|no longer (?:with|at|work)|left the company|please contact|reach out to (?:my|our) colleague|nicht (?:mehr )?zuständig|nicht mehr im unternehmen|wenden sie sich an|pogrešna osoba|više ne radi|obratite se)\b/i;
const INTERESTED = /\b(interested|let'?s (?:talk|chat|schedule|set up)|happy to (?:talk|chat|meet)|book a (?:call|meeting)|send (?:me|us) (?:more|details|a proposal|your)|what (?:are|would be) (?:your|the) (?:rates|prices|costs)|call (?:me|us)|available (?:on|for)|termin|gerne|interessiert|lassen sie uns|rufen sie|zainteresovan|može(?:mo)? (?:razgovor|poziv|sastanak)|pošaljite (?:ponudu|više))\b/i;
const AUTO = /\b(out of (?:the )?office|automatic reply|auto(?:matic)?[- ]?reply|autoreply|on (?:vacation|holiday|leave)|abwesenheit|abwesend|automatische antwort|nicht im büro|im urlaub|odsutan|odsutna|na odmoru|automatski odgovor)\b/i;

/** Razvrstavanje odgovora pravilima (rezerva kad AI nije dostupan; AI može samo da preciznije razvrsta „other“). */
export function classifyReply(input: { from: string; subject: string; text: string; headers?: Record<string, string> }): ReplyClass {
  const from = input.from.toLowerCase();
  const subject = input.subject;
  const h = Object.fromEntries(Object.entries(input.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  if (/^(mailer-daemon|postmaster)@/.test(from) || /delivery status notification|undeliver|delivery (?:has )?failed|returned mail|unzustellbar|nicht zugestellt/i.test(subject) || (h["content-type"] ?? "").includes("delivery-status"))
    return "bounce";
  if ((h["auto-submitted"] && h["auto-submitted"] !== "no") || h["x-autoreply"] || h["x-autorespond"] || (h.precedence ?? "").match(/auto_reply|bulk/) || AUTO.test(subject) || AUTO.test(input.text.slice(0, 400)))
    return "auto_reply";
  // Samo nov tekst, bez citata prethodne poruke.
  const fresh = freshText(input.text);
  if (OPT_OUT.test(fresh) || /^\s*(unsubscribe|stop|abmelden|odjava)\s*$/i.test(subject)) return "unsubscribe";
  if (WRONG.test(fresh)) return "wrong_person";
  if (NOT_INTERESTED.test(fresh)) return "not_interested";
  if (LATER.test(fresh)) return "later";
  if (INTERESTED.test(fresh)) return "interested";
  return "other";
}

/** Tekst odgovora bez citirane prethodne poruke („On … wrote:“, „>“ linije, „Am … schrieb“). */
export function freshText(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*(On .+ wrote:|Am .+ schrieb .+:|-{2,}\s*Original Message|Von:\s|From:\s|Dana .+ je napisao)/i.test(line)) break;
    out.push(line);
  }
  return out.join("\n").trim();
}

/**
 * Pristanak za poslovni mejl po zemlji primaoca. Nemačka (UWG §7) i Austrija (TKG §174) traže prethodni pristanak i za
 * B2B reklamne mejlove — hladan mejl tamo nosi pravni rizik; bolje je preporuka, telefon ili odgovor na njihov oglas/tender.
 */
export function consentWarning(country: string | null | undefined): string | null {
  const c = (country ?? "").toUpperCase();
  if (c === "DE") return "Germany: unsolicited marketing email needs prior consent (UWG §7), also between businesses. Prefer a reply to their own posting, a referral or a call.";
  if (c === "AT") return "Austria: unsolicited marketing email needs prior consent (TKG §174), also between businesses. Prefer a reply to their own posting, a referral or a call.";
  return null;
}

/** Red za odjavu koji ide uz svaku poruku (pravo na prigovor, GDPR čl. 21). */
export function optOutLine(lang: "en" | "sr" | "de"): string {
  if (lang === "sr") return "Ako ne želite da vam ponovo pišemo, odgovorite sa „ne, hvala“ i nećemo se javljati.";
  if (lang === "de") return "Wenn Sie keine weiteren Nachrichten wünschen, antworten Sie einfach mit „nein danke“.";
  return "If you'd rather not hear from us, just reply “no thanks” and we won't write again.";
}

export function composeBody(body: string, signature: string, lang: "en" | "sr" | "de"): string {
  return [body.trim(), signature.trim(), optOutLine(lang)].filter(Boolean).join("\n\n");
}

/** Sati i dan u nedelji u datoj zoni. */
function local(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  return { hour, weekend: wd === "Sat" || wd === "Sun" };
}

/** Da li sme da se šalje sada: radni dan, radno vreme, razmak od prethodnog slanja i dnevni limit. */
export function canSendNow(now: Date, opts: { lastSentAt: Date | null; sentToday: number; dailyLimit: number; minGapMinutes?: number; fromHour?: number; toHour?: number; timeZone?: string }): boolean {
  const { hour, weekend } = local(now, opts.timeZone ?? DEFAULTS.timeZone);
  if (weekend || hour < (opts.fromHour ?? DEFAULTS.sendFromHour) || hour >= (opts.toHour ?? DEFAULTS.sendToHour)) return false;
  if (opts.sentToday >= opts.dailyLimit) return false;
  if (opts.lastSentAt && now.getTime() - opts.lastSentAt.getTime() < (opts.minGapMinutes ?? DEFAULTS.minGapMinutes) * 60_000) return false;
  return true;
}

/** Početak današnjeg dana u zoni slanja (za brojanje dnevnog limita). */
export function startOfDay(now: Date, timeZone = DEFAULTS.timeZone): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const guess = new Date(`${ymd}T00:00:00Z`);
  // pomeraj zone u tom trenutku
  const offset = new Date(guess.toLocaleString("en-US", { timeZone })).getTime() - new Date(guess.toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return new Date(guess.getTime() - offset);
}

/** Naslov podsetnika: isti razgovor („Re: …“). */
export const followUpSubject = (subject: string) => (/^re:/i.test(subject.trim()) ? subject.trim() : `Re: ${subject.trim()}`);

/** Adresa ili ceo domen je na listi onih koji ne žele poruke. */
export function isOptedOut(email: string, optOuts: Iterable<string>): boolean {
  const e = email.toLowerCase();
  const domain = `@${e.split("@")[1] ?? ""}`;
  for (const o of optOuts) if (o === e || o === domain) return true;
  return false;
}
