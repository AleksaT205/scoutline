import { compareTuples } from "./text.js";

/** Izbor glavnog kontakta za saradnju i ocena pouzdanosti — preneto iz outsourcing-leads (Contacts.php). */

export type Confidence = "high" | "medium" | "low";
export type Via = "site" | "archive" | "js" | "security.txt" | "pdf" | "lead" | "openstreetmap" | "wikidata";
export type Mark = "replied" | "bounced";

export interface EmailItem {
  email: string;
  type: "personal" | "role" | "other";
  role: string | null;
  name: string;
  nameConfirmed: boolean;
  pattern: string | null;
  onDomain: boolean;
  sources: string[];
  pageCount: number;
  via: Via[];
  archived: string[];
  seenAt: string;
  mx: boolean | null;
  confidence: Confidence;
  confidenceNote: string;
  mark?: Mark | null;
  markBy?: string | null;
  markAt?: string | null;
}
export type ContactItem = EmailItem & { priority: number };

/** Manji broj = bolji kontakt za poslovnu saradnju. */
const PRIORITY_GROUPS: Record<number, string> = {
  0: "saradnja partnership partnerships partners partner business bd biz bizdev cooperation collaboration kooperation zusammenarbeit kooperationen",
  1: "info office kontakt contact contacts hello hi hallo mail email post posta upit upiti enquiries inquiries inquiry general ured kancelarija sekretarijat uprava management direktor director anfrage anfragen zentrale empfang sekretariat geschaeftsfuehrung geschaeftsleitung gf",
  2: "marketing",
  3: "sales comercial commercial vendas ventas prodaja komercijala export izvoz ponude ponuda nabavka procurement vertrieb verkauf einkauf angebot angebote",
  4: "press presse pr media mediji communications comm komunikacije kommunikation",
  5: "support podrska help helpdesk customer customerservice korisnicki service servis kundenservice kundendienst",
};
const PRIORITY = new Map<string, number>();
for (const [p, ws] of Object.entries(PRIORITY_GROUPS)) for (const w of ws.split(" ")) PRIORITY.set(w, Number(p));

/** Adrese koje se nikad ne nude kao kontakt za saradnju. */
const NOT_FOR_OUTREACH = new Set(
  `hr personal jobs job careers career posao karijera karriere bewerbung bewerbungen zaposlenje privacy privatnost datenschutz gdpr dsgvo dpo
zzpl noreply no-reply donotreply abuse postmaster webmaster hostmaster security newsletter reklamacije zalbe prigovori billing racuni fakture
faktura invoices invoice rechnung rechnungen buchhaltung kadrovi kadrovska zastita licnost podataka admin administrator unsubscribe bounce rh
rrhh recruiting recruitment talent compliance whistleblowing etika ethics dataprotection`.split(/\s+/),
);
/** Delovi reči koji isključuju adresu i kad su spojeni („licezazastitupodataka@“, „datenschutzbeauftragter@“). */
const NOT_FOR_OUTREACH_PARTS = `zastit podatak privacy privatnost gdpr dsgvo noreply no-reply donotreply career karijer karriere bewerb recruit complian whistle
unsubscribe newsletter selekcij zaposlen dataprotect protection datenschutz reklamac rechnung buchhalt faktur invoice postmaster webmaster hostmaster
abuse personalabteilung`.split(/\s+/);

export const CONF_RANK: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };

const tokens = (local: string) => local.toLowerCase().split(/[._\-+0-9]+/).filter(Boolean);
const domainOf = (email: string) => email.slice(email.indexOf("@") + 1);

/** null = ne za saradnju (hr@, privacy@, noreply@…). Inače manji broj je bolji. */
export function outreachPriority(email: string): number | null {
  const local = email.split("@")[0]!.toLowerCase();
  const toks = tokens(local).length ? tokens(local) : [local];
  if (NOT_FOR_OUTREACH.has(local) || toks.some((t) => NOT_FOR_OUTREACH.has(t))) return null;
  if (NOT_FOR_OUTREACH_PARTS.some((p) => local.includes(p))) return null;
  const ps = toks.map((t) => PRIORITY.get(t)).filter((p): p is number => p !== undefined);
  const whole = PRIORITY.get(local);
  if (whole !== undefined) ps.push(whole);
  return ps.length ? Math.min(...ps) : 6;
}

function monthsAgo(month: string, now = new Date()): number {
  const m = /^(\d{4})-(\d{2})/.exec(month);
  if (!m) return 999;
  return (now.getUTCFullYear() - Number(m[1])) * 12 + (now.getUTCMonth() + 1 - Number(m[2]));
}
const formatMonth = (month: string) => (month.length >= 7 ? `${month.slice(5, 7)}/${month.slice(0, 4)}` : month);

/**
 * Pouzdanost (besplatno, ništa se ne šalje): gde je adresa nađena i da li njen domen prima poštu.
 * high = objavljena sada na sajtu firme (strane, security.txt) ili nam je odgovorila;
 * medium = samo u JavaScript-u sajta, u arhivi do 12 meseci, u oglasu u Scoutline-u ili u OpenStreetMap / Wikidata;
 * low = samo u starijoj arhivi, ili domen nema MX zapis.
 */
export function assess(
  item: Pick<EmailItem, "email" | "via"> & { mark?: Mark | null },
  allSources: string[],
  mxOk: Record<string, boolean> = {},
  archived: string[] = [],
): [Confidence, string] {
  if (item.mark === "replied") return ["high", "Replied to us"];
  const domain = domainOf(item.email);
  if (mxOk[domain] === false) return ["low", `domain ${domain} has no MX record — mail will not arrive`];
  const via = item.via.length ? item.via : (["site"] as Via[]);
  const live = allSources.filter((u) => !u.includes("web.archive.org") && !u.startsWith("https://data.commoncrawl"));
  if (via.some((v) => v === "site" || v === "security.txt" || v === "pdf") && live.length) {
    const n = live.length;
    return ["high", `${via.includes("site") || via.includes("security.txt") ? "published on the company website" : "in a document published on the company website"}${n > 1 ? ` (on ${n} pages)` : ""}`];
  }
  if (via.includes("js")) return ["medium", "in the website's code, but not visibly published"];
  if (via.includes("lead")) return ["medium", "stated in a job or tender listing about the company, imported into Scoutline"];
  if (via.includes("openstreetmap") || via.includes("wikidata"))
    return ["medium", `listed for the company on ${via.includes("openstreetmap") ? "OpenStreetMap" : "Wikidata"} — check that the entry is this company`];
  if (via.includes("archive")) {
    const newest = archived.length ? [...archived].sort().at(-1)! : "";
    if (newest && monthsAgo(newest) <= 12) return ["medium", `published on the company website (copy of the site from ${formatMonth(newest)}) — the site does not allow a direct check`];
    return ["low", `only in an old version of the website${newest ? ` (${formatMonth(newest)})` : " (date unknown)"} — it may no longer work`];
  }
  return ["medium", ""];
}

/** Redosled: 0 = opšte adrese za kontakt, 1 = adrese ljudi, 2 = opšte ali ne za saradnju (hr@, privacy@…). */
export const groupOf = (item: Pick<EmailItem, "type" | "email">) => (item.type === "personal" ? 1 : outreachPriority(item.email) === null ? 2 : 0);

export function sortKey(item: EmailItem): Array<boolean | number | string> {
  const p = outreachPriority(item.email);
  const c = CONF_RANK[item.confidence] ?? 1;
  return [!item.onDomain, groupOf(item), c === 2, p ?? 9, c, item.email];
}

/**
 * Najbolje adrese za prvi kontakt: opšte adrese firme. Redosled: nesigurne poslednje; odgovorile prve; grupa prioriteta
 * 0–1, 2–4, 5+; tačan domen firme pre poddomena i drugih domena; zatim broj strana na kojima se pojavljuje.
 * Adrese sa oznakom Bounced se nikad ne nude.
 */
export function pick(emails: EmailItem[], domain: string, limit = 4): ContactItem[] {
  const scored: Array<[Array<boolean | number | string>, EmailItem, number]> = [];
  for (const e of emails) {
    if (!e.onDomain || e.type === "personal" || e.mark === "bounced") continue;
    let p = outreachPriority(e.email);
    if (p === null) continue;
    if (e.type === "other" && p === 6) {
      if (/^[a-z]{3,}[._][a-z]{3,}$/.test(e.email.split("@")[0]!)) continue; // verovatno osoba (pavel.sukup@)
      p = 7; // nepoznat oblik (npr. „bosnia@“), ipak bolje nego ništa
    }
    const ed = domainOf(e.email);
    const c = CONF_RANK[e.confidence] ?? 1;
    const family = ed === domain ? 0 : ed.endsWith(`.${domain}`) ? 1 : 2;
    const bucket = p <= 1 ? 0 : p <= 4 ? 1 : 2;
    scored.push([[c === 2, e.mark !== "replied", bucket, family, -(e.pageCount || e.sources.length), p, c, e.email.length, e.email], e, p]);
  }
  scored.sort((a, b) => compareTuples(a[0], b[0]));
  if (!scored.length && domain === "") {
    // Firma bez sajta: adrese iz otvorenih podataka su njen kontakt, i kad liče na ime (schreinerei.straub@gmx.ch).
    for (const e of emails) if (e.onDomain && e.mark !== "bounced") scored.push([[], e, 7]);
  }
  return scored.slice(0, limit).map(([, e, p]) => ({ ...e, priority: p }));
}
