import { assess, pick, sortKey, type ContactItem, type EmailItem, type Via } from "./contacts.js";
import { HREF, host, join, parse, sameSite, stripWww } from "./crawl-rules.js";
import { crawl, type Log } from "./crawler.js";
import { Deadline, DeadlineReached } from "./deadline.js";
import { mailProvider, type Dns } from "./dns.js";
import type { OpenRecord } from "./domain.js";
import { extract, type Found } from "./extract.js";
import type { Http } from "./http.js";
import { detect, matchName, nameFromLocal, roleOf, shapeOf, SINGLE_TOKEN_PATTERNS, type DetectedPattern } from "./patterns.js";
import { ExtraSources, FREEMAIL, similarLabel, socialLinks, waybackMonth } from "./sources.js";
import { compareTuples, unescape } from "./text.js";

/**
 * Glavni tok pretrage (preneto iz outsourcing-leads, ContactPipeline.php): domen → sajt → adrese → obrazac. Samo besplatni
 * izvori bez ključa, ovim redom: sajt firme (Impressum prvi), sajtovi iste marke u drugim zemljama, security.txt, JavaScript
 * sajta, Wayback Machine i Common Crawl kad se sajt ne otvara ili je nađeno malo, drugi domeni firme, MX zapisi, oglasi u
 * Scoutline-u i otvoreni podaci. Ništa se ne pogađa. Kad rok prođe, ocenjuje se ono što je skupljeno (`partial`), a sajt
 * koji se ne otvara i nigde nema adrese je `blocked`.
 */
export const ARCHIVE_PAGE_BUDGET = 10;

export interface ContactResult {
  domain: string;
  domains: string[];
  mx: string[];
  provider: string;
  mailDomains: Record<string, { mx: string[]; provider: string }>;
  pagesCrawled: number;
  archivePages: number;
  pattern: DetectedPattern | null;
  contacts: ContactItem[];
  contactPage: string | null;
  social: Array<{ network: string; url: string }>;
  emails: EmailItem[];
  searchedAt: string;
  stats: { total: number; personal: number; role: number; other: number; offDomain: number };
  done: boolean;
  partial?: boolean;
  blocked?: boolean;
  openDataOnly?: boolean;
}

/** Oglasi u bazi koji pominju domen firme: [link oglasa, tekst]. */
export type LeadMentions = (domains: string[]) => Promise<Array<{ url: string; text: string }>>;

interface Rec {
  sources: string[];
  names: Array<[string, string]>;
  via: Via[];
  archived: string[];
  pages: number;
}

const domainOf = (email: string) => email.slice(email.indexOf("@") + 1);

export class ContactPipeline {
  private domain = "";
  private domains: string[] = [];
  private records = new Map<string, Rec>();
  private mxOk: Record<string, boolean> = {};
  private mailDomains: ContactResult["mailDomains"] = {};
  private companyEmails: string[] = [];
  private mx: string[] = [];
  private provider = "";
  private pages = 0;
  private contactPage: string | null = null;
  private social: ContactResult["social"] = [];
  private linkedHosts = new Set<string>();
  private archivePages = 0;
  private siteReachable = false;
  private seenAt = "";
  private openRecords: OpenRecord[] = [];
  private readonly sources: ExtraSources;

  constructor(private readonly http: Http, private readonly dns: Dns, private readonly leadMentions?: LeadMentions) {
    this.sources = new ExtraSources(http);
  }

  private reset(domain: string) {
    this.domain = domain;
    this.domains = domain ? [domain] : [];
    this.records = new Map();
    this.mxOk = {};
    this.mailDomains = {};
    this.companyEmails = [];
    this.mx = [];
    this.provider = "";
    this.pages = 0;
    this.contactPage = null;
    this.social = [];
    this.linkedHosts = new Set();
    this.archivePages = 0;
    this.siteReachable = false;
    this.seenAt = new Date().toISOString();
    this.openRecords = [];
  }

  async run(domain: string, maxPages: number, log: Log, onUpdate: ((s: ContactResult) => void | Promise<void>) | null, deadline: Deadline, openRecords: OpenRecord[] = []): Promise<ContactResult> {
    this.reset(domain);
    this.openRecords = openRecords;
    this.http.withDeadline(deadline);
    let partial = false;
    log(`Looking up MX records for ${domain}…`);
    this.mx = await this.dns.mx(domain);
    this.provider = mailProvider(this.mx);
    log(`Mail provider: ${this.provider}${this.mx.length ? ` (${this.mx[0]})` : ""}`);
    try {
      await this.collect(domain, maxPages, log, onUpdate, deadline);
    } catch (e) {
      if (!(e instanceof DeadlineReached)) throw e;
      partial = true;
      log("Time limit reached — the results below are what was found until then.");
    } finally {
      this.http.withDeadline(null);
    }
    this.otherDomains(log);
    await this.checkMailDomains();
    // Sajt i pošta nisu uvek na istom domenu.
    if (!this.mx.length) {
      const mailDomain = Object.keys(this.mailDomains).find((d) => sameSite(d, this.domains) && this.mxOk[d]);
      if (mailDomain && mailDomain !== domain) this.provider = `${this.mailDomains[mailDomain]!.provider} (mail on ${mailDomain})`;
    }
    const result: ContactResult = { ...this.snapshot(true), partial };
    result.blocked = !partial && !this.siteReachable && result.emails.length === 0;
    log(`Done: ${result.stats.total} addresses on the domain (${result.stats.personal} personal, ${result.stats.role} general), ${this.pages} pages crawled.`);
    return result;
  }

  /** Firma bez sajta: adrese iz otvorenih podataka za njeno ime (sve „Likely“, sa unosom kao izvorom). */
  async openDataOnly(openRecords: OpenRecord[], log: Log): Promise<ContactResult> {
    this.reset("");
    this.openRecords = openRecords;
    this.mergeOpenData(log);
    await this.checkMailDomains();
    return { ...this.snapshot(true), partial: false, blocked: false, openDataOnly: true };
  }

  private async collect(domain: string, maxPages: number, log: Log, onUpdate: ((s: ContactResult) => void | Promise<void>) | null, deadline: Deadline) {
    // Wayback indeks je spor (10–60 s): kreće odmah i radi dok se sajt pretražuje.
    const waybackQuery = this.sources.waybackCandidates(domain, deadline).catch(() => [] as string[]);
    const keyPages: Array<[string, string]> = [];
    const crawledKeys: string[] = [];
    let baseUrl: string | null = null;

    // 1) sajt firme
    for await (const [url, html] of crawl(this.http, domain, maxPages, log, this.domains, deadline)) {
      this.pages++;
      this.siteReachable = true;
      const p = parse(url);
      const path = p ? stripWww(p.host) + p.pathname : url;
      crawledKeys.push(path.toLowerCase().replace(/\/+$/, ""));
      baseUrl ??= p ? `${p.protocol}//${p.host}` : null;
      const isContact = !!p && /kontakt|contact/i.test(p.pathname + p.search);
      if (this.contactPage === null && isContact) this.contactPage = url;
      if (this.pages === 1 || (isContact && keyPages.length < 4)) keyPages.push([url, html]);
      const n = this.merge(extract(html), url);
      this.collectLinks(html, url);
      log(`[${this.pages}/${maxPages}] ${url}${n ? ` — ${n} new addresses` : ""}`);
      if (onUpdate && (n || this.pages % 5 === 0)) await onUpdate(this.snapshot());
    }

    // 2) sajtovi iste marke u drugim zemljama (lokalna kancelarija)
    if (this.pages > 0) {
      deadline.check();
      const sib = await this.sources.siblings(domain, this.domains, [...this.linkedHosts], log);
      this.domains.push(...sib.domains);
      for (const [url, html] of sib.pages) {
        this.pages++;
        const n = this.merge(extract(html), url);
        this.collectLinks(html, url);
        log(`[${this.pages}] ${url}${n ? ` — ${n} new addresses` : ""}`);
      }
    }

    // 3) sajt blokira automatski pristup ili ne radi → arhivirana početna i njene kontakt strane
    if (this.pages === 0) {
      log("The site does not open (it blocks automated access or is down) — searching internet archives.");
      deadline.check();
      const home = await this.sources.waybackHome(domain);
      if (home) {
        this.archivePages++;
        this.merge(extract(home[1]), home[0], "archive");
        keyPages.push(home);
        deadline.check();
        for (const [url, html] of await this.sources.waybackCrawl(home[0], home[1], this.domains, log, Math.max(0, ARCHIVE_PAGE_BUDGET - this.archivePages))) {
          this.archivePages++;
          const n = this.merge(extract(html), url, "archive");
          if (n) log(`Archive: ${url} — ${n} new addresses`);
        }
      }
      if (this.onDomainCount() === 0) {
        deadline.check();
        await this.mergeCommonCrawl(domain, [], log);
      }
    }

    const base = baseUrl ?? `https://${domain}`;

    // 4) security.txt i JavaScript fajlovi sajta
    deadline.check();
    for (const [url, found] of await this.sources.securityTxt(base)) this.merge(found, url, "security.txt");
    deadline.check();
    for (const [url, found] of await this.sources.jsBundles(keyPages, this.domains)) {
      const n = this.merge(found, url, "js");
      if (n) log(`JS file ${(parse(url)?.pathname.split("/").pop() ?? url).slice(0, 40)} — ${n} new addresses`);
    }

    // 5) Wayback: kontakt strane koje pretraživač nije našao (kad je nađeno malo adresa)
    if (this.weak() || this.onDomainCount() < 3) {
      deadline.check();
      log("Waiting for the Wayback Machine…");
      const remaining = Math.max(0, deadline.remaining() * 1000);
      const urls = await Promise.race([waybackQuery, new Promise<string[]>((r) => setTimeout(() => r([]), remaining))]);
      if (!urls.length) log("The Wayback Machine has no contact pages for this domain (or did not answer).");
      deadline.check();
      for (const [url, found, via] of await this.sources.wayback(urls, this.domains, crawledKeys, log, Math.max(0, ARCHIVE_PAGE_BUDGET - this.archivePages))) {
        if (via === "archive") this.archivePages++;
        const n = this.merge(found, url, via);
        if (n) log(`${via === "archive" ? "Archive:" : "Unlinked page:"} ${url} — ${n} new addresses`);
        if (via === "site" && this.contactPage === null && /kontakt|contact/i.test(url)) this.contactPage = url;
      }
      if (this.pages > 0 && this.weak() && this.onDomainCount() < 3) {
        deadline.check();
        await this.mergeCommonCrawl(domain, crawledKeys, log);
      }
    }

    // 6) adrese koje sama firma navodi u oglasima već uvezenim u Scoutline
    await this.mergeLeads(log);
    // 7) otvoreni podaci (OpenStreetMap, Wikidata)
    this.mergeOpenData(log);
    if (onUpdate) await onUpdate(this.snapshot());
  }

  /** Oglasi u Scoutline-u: računaju se samo adrese na domenima firme, oglas je izvor, oznaka „Likely“. */
  private async mergeLeads(log: Log) {
    if (!this.leadMentions) return;
    const domains = [...new Set(this.domains.filter((d) => /^[a-z0-9.-]+$/.test(d)))];
    if (!domains.length) return;
    const rows = await this.leadMentions(domains);
    let n = 0;
    for (const row of rows) {
      const found: Found = new Map([...extract(row.text)].filter(([e]) => sameSite(domainOf(e), domains)));
      if (found.size && /^https?:\/\//.test(row.url)) n += this.merge(found, row.url, "lead");
    }
    if (rows.length) log(`Leads in Scoutline: ${rows.length} listing(s) mention the company domain — ${n} new addresses`);
  }

  private async mergeCommonCrawl(domain: string, skip: string[], log: Log) {
    for (const [url, html, month] of await this.sources.commonCrawl(domain, this.domains, skip, log)) {
      const n = this.merge(extract(html), url, "archive", month);
      if (n) log(`Common Crawl: ${url} — ${n} new addresses`);
    }
  }

  /** Firma ima unos čiji je sajt njen (tada važe sve adrese iz unosa), inače samo adrese na njenim domenima. */
  private mergeOpenData(log: Log) {
    let n = 0;
    const used = new Set<string>();
    for (const r of this.openRecords) {
      const own = this.domain === "" || (r.website !== null && sameSite(r.website, this.domains));
      const found: Found = new Map();
      for (const e of r.emails)
        if (own || sameSite(domainOf(e), this.domains)) {
          found.set(e, []);
          if (own && !this.companyEmails.includes(e)) this.companyEmails.push(e);
        }
      if (found.size && r.url.startsWith("https://")) {
        n += this.merge(found, r.url, r.source === "Wikidata" ? "wikidata" : "openstreetmap");
        used.add(r.source);
      }
    }
    if (used.size) log(`Open data (${[...used].join(", ")}): ${n} new addresses`);
  }

  /** Nema još info/office/saradnja adrese. */
  private weak(): boolean {
    return !pick(this.build()[0], this.domain).some((c) => c.priority <= 1);
  }

  private onDomainCount(): number {
    return [...this.records.keys()].filter((e) => sameSite(domainOf(e), this.domains)).length;
  }

  /** Da li je izvor strana sajta firme (živa ili arhivirana kopija). */
  private fromCompanySite(url: string): boolean {
    const m = /^https?:\/\/web\.archive\.org\/web\/\d+(?:id_)?\/(.+)$/.exec(url);
    const u = m ? (m[1]!.includes("://") ? m[1]! : `http://${m[1]}`) : url;
    return sameSite(host(u), this.domains);
  }

  /**
   * Drugi domeni firme: domen koji liči na ime firme; potpuno drugi domen samo kad firma nema adresu na svom domenu a taj
   * domen je na bar tri njene strane (inače bi agencije i partneri iz podnožja postali kontakt); besplatna pošta samo kad
   * je objavljena na sajtu i na sopstvenom domenu nema ničega.
   */
  private otherDomains(log: Log) {
    if (!this.domain) return;
    const mainLabel = this.domain.split(".")[0]!;
    const pagesByDomain = new Map<string, string[]>();
    for (const [email, r] of this.records) {
      const d = domainOf(email);
      if (sameSite(d, this.domains)) continue;
      const pages = r.sources.filter((u) => this.fromCompanySite(u));
      if (pages.length) pagesByDomain.set(d, [...new Set([...(pagesByDomain.get(d) ?? []), ...pages])]);
    }
    const sorted = [...pagesByDomain.keys()].sort();
    for (const d of sorted)
      if (!FREEMAIL.has(d) && similarLabel(d.split(".")[0]!, mainLabel)) {
        this.domains.push(d);
        log(`The company also uses the domain ${d} for email.`);
      }
    if (this.onDomainCount() === 0) {
      const candidates = sorted
        .filter((d) => !FREEMAIL.has(d) && !this.domains.includes(d) && pagesByDomain.get(d)!.length >= 3)
        .map((d) => [pagesByDomain.get(d)!.length, d] as [number, string])
        .sort((a, b) => compareTuples(b, a));
      if (candidates.length) {
        const [n, d] = candidates[0]!;
        this.domains.push(d);
        log(`The company has no address on its own domain; ${d} appears on ${n} pages of the site — probably its mail domain.`);
      }
    }
    if (this.onDomainCount() === 0) {
      for (const [email, r] of this.records) if (FREEMAIL.has(domainOf(email)) && r.sources.some((u) => this.fromCompanySite(u))) this.companyEmails.push(email);
      if (this.companyEmails.length) log(`The company uses a free mail service as its contact: ${[...this.companyEmails].sort().join(", ")}`);
    }
  }

  /** MX zapis i pružalac pošte za svaki domen adrese (najviše 25 upita). */
  private async checkMailDomains() {
    const list = [...new Set([this.domain, ...[...this.records.keys()].map(domainOf)].filter(Boolean))].slice(0, 25);
    await Promise.all(
      list.map(async (d) => {
        const mx = d === this.domain ? this.mx : await this.dns.mx(d);
        this.mxOk[d] = mx.length > 0;
        this.mailDomains[d] = { mx: mx.slice(0, 3), provider: mailProvider(mx) };
      }),
    );
  }

  /** PDF-ovi i drugi hostovi linkovani sa strana firme; profili na društvenim mrežama za ručnu proveru. */
  private collectLinks(html: string, url: string) {
    if (!this.fromCompanySite(url)) return;
    for (const m of html.matchAll(HREF)) {
      const j = join(url, unescape(m[1]!).trim());
      const h = j ? host(j) : null;
      if (!h || sameSite(h, this.domains)) continue;
      if (this.linkedHosts.size < 300) this.linkedHosts.add(stripWww(h));
    }
    for (const link of socialLinks(html, url)) if (this.social.length < 8 && !this.social.some((s) => s.url === link.url)) this.social.push(link);
  }

  private merge(found: Found, url: string, via: Via = "site", archivedMonth?: string | null): number {
    let n = 0;
    const month = via === "archive" && !archivedMonth ? waybackMonth(url) : archivedMonth;
    for (const [email, names] of found) {
      let r = this.records.get(email);
      if (!r) {
        r = { sources: [], names: [], via: [], archived: [], pages: 0 };
        this.records.set(email, r);
        n++;
      }
      if (!r.via.includes(via)) r.via.push(via);
      if (month && !r.archived.includes(month)) r.archived.push(month);
      if (!r.sources.includes(url)) {
        r.sources.push(url);
        r.pages++;
      }
      for (const nm of names) if (!r.names.some(([f, l]) => f === nm[0] && l === nm[1])) r.names.push(nm);
    }
    return n;
  }

  private build(withMx = false): [EmailItem[], DetectedPattern | null] {
    const emails: EmailItem[] = [];
    const confirmed: string[] = [];
    const single: string[] = [];
    const shapes: string[] = [];
    for (const [email, r] of this.records) {
      const local = email.slice(0, email.indexOf("@"));
      const d = domainOf(email);
      const onDomain = sameSite(d, this.domains) || this.companyEmails.includes(email);
      const item: EmailItem = {
        email, type: "other", role: null, name: "", nameConfirmed: false, pattern: null, onDomain,
        sources: r.sources.slice(0, 10), pageCount: r.pages, via: (r.via.length ? [...r.via] : (["site"] as Via[])).sort(),
        archived: [...r.archived].sort(), seenAt: this.seenAt, mx: withMx && d in this.mxOk ? this.mxOk[d]! : null,
        confidence: "medium", confidenceNote: "",
      };
      const role = roleOf(local);
      if (role !== null) {
        item.type = "role";
        item.role = role;
      } else {
        let hit: [string, string, string] | null = null;
        for (const [f, l] of r.names) if ((hit = matchName(local, f, l))) break;
        if (hit) {
          const [pattern, f, l] = hit;
          item.type = "personal";
          item.name = `${f} ${l}`;
          item.pattern = pattern;
          if (SINGLE_TOKEN_PATTERNS.includes(pattern)) {
            if (onDomain) single.push(pattern);
          } else {
            item.nameConfirmed = true;
            if (onDomain) confirmed.push(pattern);
          }
        } else {
          const shape = shapeOf(local);
          if (shape) {
            item.type = "personal";
            item.name = nameFromLocal(local);
            item.pattern = shape;
            if (onDomain) shapes.push(shape);
          }
        }
      }
      [item.confidence, item.confidenceNote] = assess(item, r.sources, withMx ? this.mxOk : {}, r.archived);
      emails.push(item);
    }
    // Opšte adrese za kontakt prve, pa adrese ljudi, pa hr@/privacy@ i slične, pa drugi domeni.
    emails.sort((a, b) => compareTuples(sortKey(a), sortKey(b)));
    return [emails, detect(confirmed.length ? confirmed : single.length >= 2 ? single : [], shapes)];
  }

  snapshot(done = false): ContactResult {
    const [emails, pattern] = this.build(true);
    const on = emails.filter((e) => e.onDomain);
    return {
      domain: this.domain,
      domains: [...new Set(this.domains)].sort(),
      mx: this.mx,
      provider: this.provider,
      mailDomains: this.mailDomains,
      pagesCrawled: this.pages,
      archivePages: this.archivePages,
      pattern,
      contacts: pick(emails, this.domain),
      contactPage: this.contactPage,
      social: this.social,
      emails,
      searchedAt: this.seenAt,
      stats: {
        total: on.length,
        personal: on.filter((e) => e.type === "personal").length,
        role: on.filter((e) => e.type === "role").length,
        other: on.filter((e) => e.type === "other").length,
        offDomain: emails.length - on.length,
      },
      done,
    };
  }
}
