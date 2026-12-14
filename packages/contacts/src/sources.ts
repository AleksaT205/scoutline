import { gunzipSync } from "node:zlib";
import { HREF, host, hrefs, join, localePenalty, parse, sameSite, stripWww, urlScore } from "./crawl-rules.js";
import { MAX_PAGE_BYTES, type Log } from "./crawler.js";
import type { Deadline } from "./deadline.js";
import { extract, type Found } from "./extract.js";
import { isHtml, json, ok, publicHostName, type Http } from "./http.js";
import { decodeBody, sortBy, unescape } from "./text.js";

/**
 * Izvori pored običnog pretraživanja sajta, svi besplatni i bez ključa (preneto iz outsourcing-leads, ExtraSources.php):
 * security.txt, JavaScript fajlovi sajta, Wayback Machine, Common Crawl, sajtovi iste marke u drugim zemljama i linkovi
 * na profile/registre za ručnu proveru. PDF dokumenti još nisu uključeni (vidi docs/CONTACTS.md).
 */
export const WAYBACK_CDX = "https://web.archive.org/cdx/search/cdx";
export const CC_COLLECTIONS = "https://index.commoncrawl.org/collinfo.json";
const SCRIPT_SRC = /<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi;
const CONTACT_RX = ".*(kontakt|contact|impressum|imprint|ueber-uns|uber-uns|about|team|tim|o-nama|saradnja|partner|contatti|contacto).*";
const ASSET_PATH = /\.(pdf|jpe?g|png|gif|css|js|xml)$/i;

export const FREEMAIL = new Set(
  `gmail.com googlemail.com yahoo.com hotmail.com outlook.com live.com icloud.com mail.ru yandex.ru yandex.com gmx.de gmx.net aol.com proton.me
protonmail.com eunet.rs open.telekom.rs sbb.rs ptt.rs yubc.net web.de gmx.ch gmx.at gmx.com bluewin.ch t-online.de freenet.de posteo.de mailbox.org
aon.at chello.at hispeed.ch sunrise.ch me.com hotmail.de yahoo.de outlook.de live.de arcor.de online.de kabelmail.de gmail.ch`.split(/\s+/),
);

const domainOf = (email: string) => email.slice(email.indexOf("@") + 1);

export function onlyDomain(found: Found, domains: string[]): Found {
  return new Map([...found].filter(([e]) => sameSite(domainOf(e), domains)));
}

/** Wayback URL najnovijeg snimka strane (arhiva preusmerava na najbliži snimak). */
export const archived = (url: string) => `https://web.archive.org/web/${new Date().getUTCFullYear()}id_/${url}`;

/** 'https://web.archive.org/web/20261113.../x' → '2026-11' */
export function waybackMonth(url: string): string | null {
  const m = /web\.archive\.org\/web\/(\d{6})/.exec(url);
  return m ? `${m[1]!.slice(0, 4)}-${m[1]!.slice(4, 6)}` : null;
}

/** 'knjaz' ~ 'knjazmilos', 'htec' ~ 'htecgroup' (bar 4 ista slova na početku). */
export function similarLabel(a: string, b: string): boolean {
  a = a.replace(/-/g, "");
  b = b.replace(/-/g, "");
  if (Math.min(a.length, b.length) < 4) return false;
  return a.startsWith(b) || b.startsWith(a);
}

const chunk = <T>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const sleep = (s: number) => new Promise((r) => setTimeout(r, s * 1000));

export class ExtraSources {
  private static ccIndexes: { ids: string[]; at: number } | null = null;

  constructor(private readonly http: Http) {}

  async securityTxt(base: string): Promise<Array<[string, Found]>> {
    for (const path of ["/.well-known/security.txt", "/security.txt"]) {
      const r = await this.http.get(base + path, { timeout: 8, maxBytes: 200_000 });
      if (ok(r) && !r.body.slice(0, 300).toLowerCase().includes("<html")) {
        const found = extract(r.body);
        if (found.size) return [[r.url, found]];
      }
    }
    return [];
  }

  /** Adrese na domenu firme u JavaScript fajlovima istog sajta (imena iz JS-a nisu pouzdana). */
  async jsBundles(pages: Array<[string, string]>, domains: string[], limit = 8): Promise<Array<[string, Found]>> {
    const sources: string[] = [];
    for (const [url, html] of pages)
      for (const m of html.matchAll(SCRIPT_SRC)) {
        const full = join(url, m[1]!);
        if (full && sameSite(host(full), domains) && !sources.includes(full)) sources.push(full);
      }
    const ordered = sortBy(sources, (u) => (/(main|app|index|bundle|page|layout|contact|kontakt)/i.test(u) ? 0 : 1)).slice(0, limit);
    const out: Array<[string, Found]> = [];
    (await this.http.many(ordered, { timeout: 10, maxBytes: 4_000_000 })).forEach((r, i) => {
      if (!ok(r)) return;
      const found = onlyDomain(extract(r.body), domains);
      if (found.size) out.push([ordered[i]!, new Map([...found.keys()].map((e) => [e, []]))]);
    });
    return out;
  }

  /** Kontakt URL-ovi koje je Wayback Machine snimio u poslednje tri godine. Spor upit (10–60 s). */
  async waybackCandidates(domain: string, deadline?: Deadline): Promise<string[]> {
    const params: Array<[string, string]> = [
      ["url", domain], ["matchType", "domain"], ["output", "json"], ["fl", "original"], ["collapse", "urlkey"], ["filter", "statuscode:200"],
      ["filter", "mimetype:text/html"], ["filter", `original:${CONTACT_RX}`], ["from", String(new Date().getUTCFullYear() - 3)], ["limit", "500"],
    ];
    const url = `${WAYBACK_CDX}?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&")}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await this.http.get(url, { timeout: 75, delay: false, headers: { Accept: "application/json" } });
      if (ok(r)) {
        const rows = r.body.trim() === "" ? [] : json(r);
        if (Array.isArray(rows)) return rows.slice(1).map((row) => (Array.isArray(row) && typeof row[0] === "string" ? row[0] : null)).filter((u): u is string => !!u);
      }
      // Arhiva je često spora ili ograničava zahteve: kratka pauza pre drugog pokušaja.
      const pause = 3 + 4 * attempt;
      if (attempt === 1 || (deadline && deadline.remaining() < pause + 5)) break;
      await sleep(pause);
    }
    return [];
  }

  /** Otvara kontakt strane iz arhive: prvo živu stranu (možda postoji ali nije linkovana), pa arhiviranu kopiju. */
  async wayback(rawUrls: string[], domains: string[], skip: string[], log: Log, maxPages = 8): Promise<Array<[string, Found, "site" | "archive"]>> {
    const urls: string[] = [];
    const seen = new Set<string>();
    for (const raw of rawUrls) {
      const p = parse(raw.includes("://") ? raw : `http://${raw}`);
      if (!p) continue;
      const h = p.hostname.toLowerCase();
      if (!sameSite(h, domains) || /\.(pdf|jpe?g|png|gif|css|js|xml)$|\/(feed|embed)\/?$/i.test(p.pathname)) continue;
      const k = stripWww(h) + p.pathname.toLowerCase().replace(/\/+$/, "");
      if (seen.has(k) || skip.includes(k)) continue;
      seen.add(k);
      urls.push(`https://${h}${p.pathname || "/"}`);
    }
    const chosen = sortBy(urls, (u) => localePenalty(parse(u)?.pathname ?? "") - urlScore(u)).slice(0, maxPages);
    if (!chosen.length) return [];
    log(`Wayback Machine: ${chosen.length} contact pages the crawler did not visit.`);
    const out: Array<[string, Found, "site" | "archive"]> = [];
    const toArchive: string[] = [];
    for (const part of chunk(chosen, 3)) {
      (await this.http.many(part, { timeout: 10 })).forEach((live, i) => {
        if (ok(live) && isHtml(live) && sameSite(host(live.url), domains)) {
          const found = extract(live.body);
          if (found.size) out.push([live.url, found, "site"]);
        } else toArchive.push(part[i]!);
      });
    }
    for (const part of chunk(toArchive, 3))
      for (const r of await this.http.many(part.map(archived), { timeout: 25 })) {
        if (!ok(r)) continue;
        const found = extract(r.body);
        if (found.size) out.push([r.url, found, "archive"]);
      }
    return out;
  }

  /** Arhivirana početna strana, kad sajt blokira automatski pristup ili ne radi. */
  async waybackHome(domain: string): Promise<[string, string] | null> {
    const r = await this.http.get(archived(`https://${domain}/`), { timeout: 25 });
    return ok(r) && r.body.slice(0, 5000).toLowerCase().includes("<html") ? [r.url, r.body] : null;
  }

  /** Linkovi ka kontakt stranama sa arhivirane početne, otvoreni kao arhivirane kopije. */
  async waybackCrawl(homeUrl: string, homeHtml: string, domains: string[], log: Log, maxPages = 8): Promise<Array<[string, string]>> {
    const original = homeUrl.replace(/^https?:\/\/web\.archive\.org\/web\/\d+id_\//, "");
    const links: string[] = [];
    for (const href of hrefs(homeHtml)) {
      const full = join(original, href.trim());
      const p = full ? parse(full) : null;
      if (full && p && (p.protocol === "http:" || p.protocol === "https:") && sameSite(host(full), domains) && !links.includes(full) && !ASSET_PATH.test(p.pathname))
        links.push(full);
    }
    const chosen = sortBy(
      links.filter((u) => urlScore(u) > 0),
      (u) => localePenalty(parse(u)?.pathname ?? "") - urlScore(u),
    ).slice(0, maxPages);
    if (chosen.length) log(`Archive: opening ${chosen.length} contact pages from the archived version of the site.`);
    const out: Array<[string, string]> = [];
    for (const part of chunk(chosen, 3)) for (const r of await this.http.many(part.map(archived), { timeout: 25 })) if (ok(r) && isHtml(r, "html")) out.push([r.url, r.body]);
    return out;
  }

  private async ccIndexIds(): Promise<string[]> {
    const cached = ExtraSources.ccIndexes;
    if (cached && cached.at > Date.now() - 86_400_000) return cached.ids;
    const r = await this.http.get(CC_COLLECTIONS, { timeout: 15, delay: false, headers: { Accept: "application/json" } });
    const rows = ok(r) ? json(r) : null;
    if (!Array.isArray(rows)) return [];
    const ids = rows
      .slice(0, 3)
      .map((x) => (x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" && /^[A-Za-z0-9-]+$/.test((x as { id: string }).id) ? (x as { id: string }).id : null))
      .filter((x): x is string => !!x);
    ExtraSources.ccIndexes = { ids, at: Date.now() };
    return ids;
  }

  /** Common Crawl (besplatna javna kopija weba, mesečna): početna i kontakt strane. Vraća [url, html, 'YYYY-MM']. */
  async commonCrawl(domain: string, domains: string[], skip: string[], log: Log, maxPages = 10): Promise<Array<[string, string, string]>> {
    type Rec = { url: string; status?: string; mime?: string; filename: string; offset: string; length: string; timestamp?: string; score?: number };
    let records: Rec[] = [];
    for (const index of (await this.ccIndexIds()).slice(0, 2)) {
      const q = new URLSearchParams({ url: domain, matchType: "domain", output: "json", limit: "5000", fl: "url,status,mime,filename,offset,length,timestamp" });
      const r = await this.http.get(`https://index.commoncrawl.org/${index}-index?${q}`, { timeout: 25, delay: false, maxBytes: 8_000_000 });
      if (!ok(r)) continue;
      for (const line of r.body.split(/\r\n|\r|\n/)) {
        if (!line.startsWith("{")) continue;
        try {
          const rec = JSON.parse(line) as Rec;
          if (rec.status === "200" && String(rec.mime ?? "").includes("html") && rec.url && rec.filename && rec.offset && rec.length) records.push(rec);
        } catch {
          /* preskače se */
        }
      }
      if (records.length) break;
    }
    if (!records.length) return [];
    const best = new Map<string, Rec>();
    for (const rec of records) {
      const p = parse(rec.url);
      if (!p) continue;
      const k = stripWww(p.hostname.toLowerCase()) + p.pathname.toLowerCase().replace(/\/+$/, "");
      if (skip.includes(k) || !sameSite(p.hostname.toLowerCase(), domains)) continue;
      let score = urlScore(rec.url) - localePenalty(p.pathname);
      if (p.pathname === "" || p.pathname === "/") score += 6; // početna (podnožje često ima adresu)
      if (score <= 0) continue;
      const prev = best.get(k);
      if (!prev || String(rec.timestamp ?? "") > String(prev.timestamp ?? "")) best.set(k, { ...rec, score });
    }
    const chosen = sortBy([...best.values()], (r) => -(r.score ?? 0)).slice(0, maxPages);
    if (!chosen.length) return [];
    log(`Common Crawl: ${chosen.length} pages from a copy of the site.`);
    records = [];
    const out: Array<[string, string, string]> = [];
    for (const rec of chosen) {
      if (!/^[A-Za-z0-9/._-]+$/.test(rec.filename)) continue;
      const offset = Number(rec.offset);
      const length = Number(rec.length);
      if (!(length > 0 && length <= 4_000_000)) continue;
      const w = await this.http.get(`https://data.commoncrawl.org/${rec.filename}`, { timeout: 20, raw: true, delay: false, headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
      if (w.error || w.status >= 400 || !w.bytes) continue;
      let raw: Buffer;
      try {
        raw = gunzipSync(w.bytes);
      } catch {
        continue;
      }
      // WARC zaglavlje + HTTP zaglavlje, pa telo strane
      const text = raw.toString("latin1");
      const first = text.indexOf("\r\n\r\n");
      const second = first < 0 ? -1 : text.indexOf("\r\n\r\n", first + 4);
      const body = second < 0 ? raw : raw.subarray(second + 4);
      const ts = String(rec.timestamp ?? "");
      out.push([rec.url, decodeBody(body), ts.length >= 6 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}` : ""]);
    }
    return out;
  }

  /**
   * Sajtovi iste marke u drugim zemljama (brand.de / brand.ch / brand.at) za lokalnu kancelariju. Prihvata se samo kad ga
   * sajt firme linkuje ili on linkuje nazad na domen firme — druga firma sa istim imenom se nikad ne uzima.
   */
  async siblings(domain: string, domains: string[], linkedHosts: string[], log: Log, maxSites = 2): Promise<{ domains: string[]; pages: Array<[string, string]> }> {
    const label = domain.split(".")[0]!;
    const candidates = ["de", "ch", "at"].map((tld) => `${label}.${tld}`).filter((c) => c !== domain && !sameSite(c, domains) && publicHostName(c));
    const accepted: string[] = [];
    const pages: Array<[string, string]> = [];
    const homes = await this.http.many(candidates.map((c) => `https://${c}`), { timeout: 8 });
    for (let i = 0; i < homes.length; i++) {
      const home = homes[i]!;
      const candidate = candidates[i]!;
      if (accepted.length >= maxSites || !ok(home) || !isHtml(home, "html")) continue;
      const finalHost = stripWww(host(home.url) ?? "");
      if (sameSite(finalHost, domains)) continue; // preusmerava na sajt firme: ništa novo
      const linkedFromCompany = linkedHosts.some((h) => sameSite(h, [candidate, finalHost]));
      const linksBack = [...home.body.matchAll(HREF)].some((m) => {
        const j = join(home.url, m[1]!.trim());
        return !!j && sameSite(host(j), domains);
      });
      if (!linkedFromCompany && !linksBack) continue;
      accepted.push(finalHost);
      log(`Country site ${finalHost} belongs to the company (${linkedFromCompany ? "linked from the company site" : "links back to the company site"}).`);
      pages.push([home.url, home.body]);
      const p = parse(home.url)!;
      const base = `${p.protocol}//${p.host}`;
      for (const r of await this.http.many([`${base}/impressum`, `${base}/kontakt`, `${base}/contact`], { maxBytes: MAX_PAGE_BYTES }))
        if (ok(r) && isHtml(r) && sameSite(host(r.url), [finalHost])) pages.push([r.url, r.body]);
    }
    return { domains: accepted, pages };
  }
}

/** Profili firme na LinkedIn-u, Facebook-u i Xing-u linkovani sa njenih strana — samo za ručnu proveru, nikad se ne otvaraju. */
export function socialLinks(html: string, baseUrl: string): Array<{ network: string; url: string }> {
  const out: Array<{ network: string; url: string }> = [];
  for (const href of hrefs(html)) {
    const url = join(baseUrl, unescape(href).trim());
    const p = url ? parse(url) : null;
    if (!p || p.protocol !== "https:") continue;
    const h = p.hostname.toLowerCase().replace(/^(www\.|[a-z]{2}\.|m\.)/, "");
    const path = p.pathname.replace(/\/+$/, "");
    const network =
      h === "linkedin.com" && /^\/(company|showcase)\/[^/]+$/i.test(path)
        ? "LinkedIn"
        : h === "xing.com" && /^\/(pages|companies)\/[^/]+$/i.test(path)
          ? "Xing"
          : (h === "facebook.com" || h === "fb.com") && /^\/(?!sharer|share|dialog|plugins|tr|login|policies|help)[A-Za-z0-9.-]{3,}$/i.test(path)
            ? "Facebook"
            : null;
    if (network) {
      const clean = `https://${p.hostname}${path}`;
      if (!out.some((o) => o.url === clean)) out.push({ network, url: clean });
    }
  }
  return out;
}

/** Registri firmi za ručnu proveru (samo linkovi, nikad se ne pozivaju): Nemačka, Švajcarska, Srbija. */
export function registerLinks(company: string): Array<{ country: string; name: string; url: string }> {
  const c = company.trim();
  return [
    { country: "Germany", name: "Handelsregister", url: "https://www.handelsregister.de/rp_web/normalesuche.xhtml" },
    { country: "Germany", name: "Unternehmensregister", url: "https://www.unternehmensregister.de/ureg/" },
    { country: "Switzerland", name: "Zefix", url: `https://www.zefix.ch/en/search/entity/list${c ? `?${new URLSearchParams({ name: c })}` : ""}` },
    { country: "Serbia", name: "APR", url: "https://pretraga.apr.gov.rs/" },
  ];
}
