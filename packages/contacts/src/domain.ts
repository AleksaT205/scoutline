import { host, sameSite } from "./crawl-rules.js";
import type { Dns } from "./dns.js";
import { json, ok, publicHostName, type Http } from "./http.js";
import { asciiVariants } from "./patterns.js";
import { FREEMAIL, similarLabel } from "./sources.js";
import { ascii, sortBy, unescape } from "./text.js";

/**
 * Ime firme → domen (preneto iz outsourcing-leads, DomainResolver.php i OpenData.php). Izvori: Wikidata (zvanični sajt
 * P856 i adresa P968), pogađanje domena iz imena i OpenStreetMap unosi (Nominatim, najviše jedan zahtev u sekundi,
 * odgovori se pamte nedelju dana). Registri firmi se nikad ne pozivaju automatski.
 */
export const DOMAIN_RX = /^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}(?:[/?#].*)?$/i;
const LEGAL_SUFFIXES = new Set(
  `doo d.o.o. d.o.o ad a.d. a.d jp llc inc inc. ltd ltd. gmbh gmbh. ag sa s.a. sàrl sarl s.à.r.l. s.a.r.l. kg ohg ug gbr e.k. ek e.v. se kgaa mbh &
co co. corp corp. corporation company plc bv nv srl spa oy ab as kd od limited beograd novi sad`.split(/\s+/),
);
/** Tržišta tima (Nemačka, Švajcarska, Austrija), opšti .com / .eu i Srbija. */
export const GUESS_TLDS = ["de", "ch", "at", "com", "eu", "rs"];
/** Završeci koje IT firme često koriste; probaju se samo za puno ime i prvu reč, i rangiraju posle gornjih. */
export const EXTRA_TLDS = ["io", "co", "net", "org", "ai", "dev", "app", "tech", "agency", "digital"];
const PARKING_HOSTS = ["sedo.com", "dan.com", "afternic.com", "hugedomains.com", "godaddy.com", "bodis.com", "parkingcrew.net", "namecheap.com", "domainmarket.com", "squadhelp.com", "atom.com"];
export const WIKIDATA = "https://www.wikidata.org/w/api.php";
export const NOMINATIM = "https://nominatim.openstreetmap.org/search";

export interface Candidate {
  domain: string;
  name: string;
  description: string;
  source: string;
  rank?: number;
  live?: boolean;
  openData?: boolean;
  chosen?: boolean;
}
export interface OpenRecord {
  name: string;
  emails: string[];
  website: string | null;
  place: string;
  source: "Wikidata" | "OpenStreetMap";
  url: string;
}

export const looksLikeDomain = (q: string) => !q.trim().includes(" ") && DOMAIN_RX.test(q.trim());

export function normalizeDomain(value: string): string {
  let v = value.trim().toLowerCase();
  if (v.includes("@") && !v.includes("/")) v = v.slice(v.indexOf("@") + 1);
  if (!v.startsWith("http://") && !v.startsWith("https://")) v = `http://${v}`;
  const h = host(v) ?? "";
  return h.startsWith("www.") ? h.slice(4) : h;
}

/** Očišćen domen koji sme da se pretražuje, ili null. */
export function cleanDomain(value: string): string | null {
  const d = normalizeDomain(value);
  return d && DOMAIN_RX.test(d) && publicHostName(d) ? d : null;
}

export function coreWords(query: string): string[] {
  const words = query.trim().split(/[\s,]+/u).filter(Boolean);
  const core = words.filter((w) => !LEGAL_SUFFIXES.has(w.toLowerCase()));
  return core.length ? core : words;
}

export function slugs(query: string): string[] {
  const parts = coreWords(query).map((w) => asciiVariants(w)[0]).filter((p): p is string => !!p);
  if (!parts.length) return [];
  const out = [parts.join("")];
  if (parts.length > 1) out.push(parts.join("-"), parts[0]!);
  return out;
}

/** Slugovi za pogađanje, najodređeniji prvi (celo ime, prva reč sa svim preslovljavanjima, pa kraći oblici). Najviše šest. */
export function guessSlugs(query: string): string[] {
  const s = slugs(query);
  if (!s.length) return [];
  const words = coreWords(query);
  const first = words.length ? asciiVariants(words[0]!) : [];
  const out = [s[0]!];
  if (words.length > 1) out.push(...first);
  if (words.length === 1) out.push(...first.slice(1));
  if (words.length > 2) out.push(words.slice(0, 2).map((w) => asciiVariants(w)[0] ?? "").join(""));
  if (s[1]) out.push(s[1]);
  return [...new Set(out.filter((x) => x.length >= 2))].slice(0, 6);
}

/**
 * Domen firme za lead, kad oglas navodi adresu na domenu koji liči na ime oglašivača (oglasne table, ATS sistemi,
 * agencije i besplatna pošta se nikad ne uzimaju).
 */
export function leadDomain(company: string, contactEmail: string | null | undefined): string | null {
  if (!contactEmail?.includes("@")) return null;
  const domain = cleanDomain(contactEmail.toLowerCase().split("@")[1]!);
  const slug = slugs(company)[0] ?? "";
  if (!domain || !slug || FREEMAIL.has(domain)) return null;
  return similarLabel(domain.split(".")[0]!.replace(/-/g, ""), slug) ? domain : null;
}

/** Složene reči imena bez pravne forme („Zühlke Engineering AG“ → zuhlke, engineering). */
export function nameWords(company: string): string[] {
  const out: string[] = [];
  for (const w of coreWords(company)) for (const part of ascii(w).toLowerCase().split(/[^a-z0-9]+/)) if (part) out.push(part);
  return [...new Set(out)];
}

/** Svaka reč je početak neke reči u imenu („Zühlke“ odgovara „Zühlke Engineering“). */
export function nameMatches(name: string, words: string[]): boolean {
  const folded = ` ${ascii(name).toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return words.length > 0 && words.every((w) => folded.includes(` ${w}`));
}

export function openEmails(values: unknown[]): string[] {
  const out: string[] = [];
  for (const v of values)
    for (const part of (typeof v === "string" ? v : "").split(/[;,\s]+/)) {
      const e = part.replace(/^mailto:/i, "").trim().toLowerCase();
      if (e && /^[^@\s]+@(?:[a-z0-9-]+\.)+[a-z]{2,24}$/.test(e)) out.push(e);
    }
  return [...new Set(out)];
}

type WikiEntity = { qid: string; label: string; description: string; website: string | null; emails: string[] };

/** Nominatim: jedan zahtev u sekundi za ceo proces, odgovori se pamte nedelju dana. */
const osmCache = new Map<string, { at: number; records: OpenRecord[] }>();
let osmNext = 0;

export class DomainResolver {
  private wikiMemo = new Map<string, WikiEntity[]>();

  constructor(private readonly http: Http, private readonly dns: Dns, private readonly opts: { nominatimIntervalMs?: number } = {}) {}

  private async wikidataEntities(query: string): Promise<WikiEntity[]> {
    const memo = this.wikiMemo.get(query);
    if (memo) return memo;
    const out: WikiEntity[] = [];
    const headers = { Accept: "application/json" };
    const search = await this.http.get(`${WIKIDATA}?${new URLSearchParams({ action: "wbsearchentities", search: query, language: "en", uselang: "en", type: "item", limit: "6", format: "json" })}`, { timeout: 10, delay: false, headers });
    const ids = (((json(search) as { search?: Array<{ id?: unknown }> } | null)?.search ?? []).map((e) => e?.id).filter((x): x is string => typeof x === "string"));
    if (ids.length) {
      const got = await this.http.get(`${WIKIDATA}?${new URLSearchParams({ action: "wbgetentities", ids: ids.join("|"), props: "claims|labels|descriptions", languages: "en|sr|sr-el", format: "json" })}`, { timeout: 10, delay: false, headers });
      const entities = ((json(got) as { entities?: Record<string, unknown> } | null)?.entities ?? {}) as Record<string, Record<string, Record<string, unknown>>>;
      for (const qid of ids) {
        const entity = entities[qid] ?? {};
        // Zvanični sajt (P856) i adresa (P968), prvo „preferred“ rang.
        const values = (prop: string): string[] => {
          const claims = (entity.claims?.[prop] ?? []) as Array<{ rank?: string; mainsnak?: { datavalue?: { value?: unknown } } }>;
          return sortBy(claims, (c) => (c.rank !== "preferred" ? 1 : 0))
            .map((c) => c.mainsnak?.datavalue?.value)
            .filter((v): v is string => typeof v === "string" && v !== "");
        };
        const url = values("P856")[0] ?? null;
        const emails = openEmails(values("P968"));
        if (url === null && !emails.length) continue;
        const pickLang = (obj: Record<string, unknown> | undefined) => {
          const o = (obj ?? {}) as Record<string, { value?: string }>;
          return o.en?.value ?? o["sr-el"]?.value ?? o.sr?.value ?? "";
        };
        out.push({ qid, label: pickLang(entity.labels), description: pickLang(entity.descriptions), website: url ? normalizeDomain(url) : null, emails });
      }
    }
    this.wikiMemo.set(query, out);
    return out;
  }

  /** Wikidata za ime, pa za ime bez pravne forme. */
  private async wikidataFor(query: string): Promise<WikiEntity[]> {
    let found = await this.wikidataEntities(query);
    const core = coreWords(query).join(" ");
    if (!found.length && core && core.toLowerCase() !== query.toLowerCase()) found = await this.wikidataEntities(core);
    return found;
  }

  async openStreetMap(company: string): Promise<OpenRecord[]> {
    const words = nameWords(company);
    if (!words.length) return [];
    const k = words.join(" ");
    const cached = osmCache.get(k);
    if (cached && cached.at > Date.now() - 7 * 86_400_000) return cached.records;
    const interval = this.opts.nominatimIntervalMs ?? 1000;
    const wait = osmNext - Date.now();
    if (wait > 10_000) return []; // druga pretraga drži red duže nego što čekamo
    osmNext = Math.max(Date.now(), osmNext) + interval;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const q = new URLSearchParams({ q: coreWords(company).join(" ") || company, format: "jsonv2", extratags: "1", namedetails: "1", addressdetails: "1", limit: "10", "accept-language": "en" });
    const r = await this.http.get(`${NOMINATIM}?${q}`, { timeout: 10, delay: false, headers: { Accept: "application/json" } });
    const rows = ok(r) ? json(r) : null;
    if (!Array.isArray(rows)) return []; // greška se ne pamti: sledeća pretraga pokušava ponovo
    const records: OpenRecord[] = [];
    for (const row of rows as Array<Record<string, unknown>>) {
      const names = [row.name, ...Object.values((row.namedetails as Record<string, unknown>) ?? {})].filter((n): n is string => typeof n === "string");
      if (!names.some((n) => nameMatches(n, words))) continue;
      const tags = (row.extratags ?? {}) as Record<string, unknown>;
      const emails = openEmails([tags.email, tags["contact:email"]]);
      let website: string | null = null;
      for (const t of ["website", "contact:website", "url"]) {
        const v = tags[t];
        if (typeof v === "string" && (website = cleanDomain(v))) break;
      }
      const type = row.osm_type;
      const id = Number(row.osm_id);
      if ((!emails.length && !website) || !["node", "way", "relation"].includes(String(type)) || !Number.isFinite(id)) continue;
      const a = (row.address ?? {}) as Record<string, unknown>;
      const town = [a.city, a.town, a.village, a.municipality].find((x) => typeof x === "string") as string | undefined;
      const place = [town, typeof a.country === "string" ? a.country : undefined].filter(Boolean).join(", ");
      records.push({ name: String(row.name ?? names[0]), emails, website, place, source: "OpenStreetMap", url: `https://www.openstreetmap.org/${String(type)}/${Math.trunc(id)}` });
    }
    osmCache.set(k, { at: Date.now(), records });
    return records;
  }

  /** Otvoreni podaci za ime firme koji navode adresu ili sajt (Wikidata P968, OpenStreetMap). */
  async openRecords(query: string): Promise<OpenRecord[]> {
    query = query.trim();
    if (!query || looksLikeDomain(query)) return [];
    const words = nameWords(query);
    const records: OpenRecord[] = [];
    for (const e of await this.wikidataFor(query))
      if (e.emails.length && nameMatches(e.label, words))
        records.push({ name: e.label, emails: e.emails, website: e.website ? cleanDomain(e.website) : null, place: e.description, source: "Wikidata", url: `https://www.wikidata.org/wiki/${e.qid}` });
    return [...records, ...(await this.openStreetMap(query))];
  }

  private openCandidates(query: string, records: OpenRecord[]): Candidate[] {
    const out: Candidate[] = [];
    for (const r of records) {
      let domain = r.website;
      if (domain === null) for (const e of r.emails) if ((domain = leadDomain(query, e))) break;
      if (domain) out.push({ domain, name: r.name, description: [r.place, r.source].filter(Boolean).join(" · "), source: r.source });
    }
    return out;
  }

  private async guess(query: string): Promise<Array<Candidate & { live: boolean }>> {
    const candidates: string[] = [];
    const list = guessSlugs(query);
    const tries: string[] = [];
    list.forEach((slug, i) => (i < 2 ? [...GUESS_TLDS, ...EXTRA_TLDS] : GUESS_TLDS).forEach((tld) => tries.push(`${slug}.${tld}`)));
    const unique = [...new Set(tries)].filter(publicHostName);
    const resolved = await Promise.all(unique.map(async (d) => ((await this.dns.addresses(d)).length ? d : null)));
    for (const d of resolved) if (d) candidates.push(d);
    const checked = new Map<string, (Candidate & { live: boolean }) | false | null>(candidates.map((d) => [d, null]));
    for (const scheme of ["https://", "http://"]) {
      const open = [...checked].filter(([, v]) => v === null).map(([d]) => d);
      if (!open.length) break;
      const responses = await this.http.many(open.map((d) => scheme + d), { timeout: 6, delay: false });
      responses.forEach((r, i) => {
        const domain = open[i]!;
        if (r.error || r.status >= 400) return;
        const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(r.body.slice(0, 20000));
        const title = t ? unescape(t[1]!).replace(/\s+/gu, " ").trim().slice(0, 90) : "";
        const final = normalizeDomain(r.url);
        if (/\b(?:for sale|zum verkauf|domain (?:kaufen|zu verkaufen|is for sale)|buy this domain|parked domain|get an email address at)\b/i.test(title)) return void checked.set(domain, false);
        // Pogođen domen koji vodi na nepovezan sajt (univerzitet, stranica grupe) nije domen firme.
        if (final && final !== domain && !similarLabel(final.split(".")[0]!.replace(/-/g, ""), domain.split(".")[0]!.replace(/-/g, ""))) return void checked.set(domain, false);
        if (PARKING_HOSTS.some((p) => final === p || final.endsWith(`.${p}`))) return void checked.set(domain, false);
        checked.set(domain, { domain: final || domain, name: title, description: "", source: "domain guess", live: true });
      });
    }
    const out: Array<Candidate & { live: boolean }> = [];
    for (const [domain, v] of checked) if (v !== false) out.push(v ?? { domain, name: "", description: "", source: "domain guess", live: false });
    return out;
  }

  /** Lista kandidata, najverovatniji prvi. rank 0–2 = jako poklapanje, 3–5 deli samo prvu reč. */
  async resolve(query: string): Promise<Candidate[]> {
    query = query.trim();
    if (!query) return [];
    if (looksLikeDomain(query)) return [{ domain: normalizeDomain(query), name: "", description: "", source: "entered" }];
    const [wikiEntities, guessed, records] = await Promise.all([this.wikidataFor(query), this.guess(query), this.openRecords(query)]);
    const wiki: Candidate[] = wikiEntities.filter((e) => e.website).map((e) => ({ domain: e.website!, name: e.label, description: e.description, source: "Wikidata" }));
    const open = this.openCandidates(query, records);
    // Pogođeni domeni bez sajta (parkirani, samo DNS) prikazuju se samo kad nema ničeg boljeg.
    const live = guessed.filter((c) => c.live);
    const seen = new Set<string>();
    let out: Candidate[] = [];
    for (const c of [...wiki, ...(wiki.length || live.length || open.length ? live : guessed), ...open]) {
      const { live: _l, ...rest } = c as Candidate & { live?: boolean };
      void _l;
      if (rest.domain && !seen.has(rest.domain) && cleanDomain(rest.domain)) {
        seen.add(rest.domain);
        out.push(rest);
      }
    }
    const full = [...new Set([slugs(query)[0] ?? "", ...guessSlugs(query)].filter(Boolean))];
    const first = full[1] ?? "";
    const words = coreWords(query);
    const fold = (s: string) => ascii(s).toLowerCase();
    const folded = words.map((w) => fold(w).replace(/[^a-z0-9]/g, "")).filter(Boolean);
    const rank = (c: Candidate): number => {
      const label = c.domain.split(".")[0]!.replace(/-/g, "");
      const whole = full[0] ?? "";
      if (label === whole || (words.length === 1 && full.includes(label))) return 0;
      const title = fold(unescape(c.name));
      const inTitle = folded.filter((w) => title.includes(w)).length;
      const all = folded.length > 0 && inTitle === folded.length;
      if (whole && label.includes(whole)) return 1;
      // Samo početne reči („Stomatološka ordinacija Raščanin“ → stomatoloskaordinacija.com) su često opšte.
      if (whole && label.length >= 4 && whole.startsWith(label) && words.length > 2 && label !== first) return all ? 1 : 3;
      if (c.source === "Wikidata" && all) return 1;
      if (all) return 2;
      if (label === first) return folded[0] && title.includes(folded[0]) ? 3 : 4;
      return 5;
    };
    const tldOrder = (c: Candidate) => {
      const i = [...GUESS_TLDS, ...EXTRA_TLDS].findIndex((t) => c.domain.endsWith(`.${t}`) && !c.domain.endsWith(`.co.${t}`));
      return i < 0 ? 99 : i;
    };
    out = out.map((c) => ({ ...c, rank: rank(c) }));
    return sortBy(out, (c) => [c.rank!, c.source !== "Wikidata" ? 1 : 0, tldOrder(c)]).slice(0, 10);
  }
}

/** Da li je URL strana sajta firme. */
export const onCompanySite = (url: string, domains: string[]) => sameSite(host(url), domains);
