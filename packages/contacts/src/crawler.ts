import { HREF, LOC, SEED_PATHS, SKIP_EXT, host, hrefs, join, key, normalize, parse, sameSite, stripWww, urlScore } from "./crawl-rules.js";
import type { Deadline } from "./deadline.js";
import { ROBOTS_TOKEN, failed, isHtml, type Http } from "./http.js";
import { RobotsTxt } from "./robots.js";
import { unescape } from "./text.js";

/**
 * Uljudan pretraživač sajta firme (preneto iz outsourcing-leads, Crawler.php): poštuje robots.txt i limit strana,
 * a prvo otvara Impressum, kontakt, „o nama“, tim i strane iz sitemap-a koje liče na njih.
 */
export const MAX_PAGE_BYTES = 3_000_000;
export type Log = (line: string) => void;

/** Red sa prioritetom: veća ocena prva, pri istoj oceni redom dodavanja. */
class CrawlQueue {
  private items: Array<{ score: number; seq: number; url: string }> = [];
  private seq = 0;
  add(score: number, url: string) {
    this.items.push({ score, seq: this.seq++, url });
  }
  pop(): string | undefined {
    if (!this.items.length) return undefined;
    let best = 0;
    for (let i = 1; i < this.items.length; i++) {
      const a = this.items[i]!;
      const b = this.items[best]!;
      if (a.score > b.score || (a.score === b.score && a.seq < b.seq)) best = i;
    }
    return this.items.splice(best, 1)[0]!.url;
  }
  get empty() {
    return this.items.length === 0;
  }
}

/** Daje [url, html] strane sajta. `domains` raste kad sajt preusmerava na drugi domen. */
export async function* crawl(http: Http, domain: string, maxPages: number, log: Log, domains: string[], deadline?: Deadline, concurrency = 4): AsyncGenerator<[string, string]> {
  if (!domains.includes(domain)) domains.push(domain);
  let base: string | null = null;
  let homeHtml: string | null = null;
  for (const candidate of [`https://${domain}`, `https://www.${domain}`, `http://${domain}`]) {
    deadline?.check();
    const r = await http.get(candidate);
    if (failed(r)) {
      log(`Cannot open ${candidate} (${r.error})`);
      continue;
    }
    if (r.status < 400 && isHtml(r, "html")) {
      base = r.url;
      homeHtml = r.body;
      const finalHost = stripWww(host(r.url) ?? "");
      if (finalHost && !sameSite(finalHost, domains)) {
        log(`The site redirects to ${finalHost} — following that domain too.`);
        domains.push(finalHost);
      }
      break;
    }
  }
  if (base === null || homeHtml === null) {
    log(`Site ${domain} is not reachable — skipping the crawl.`);
    return;
  }
  const p = parse(base)!;
  const root = `${p.protocol}//${p.host}`;

  let robots = RobotsTxt.allowAll();
  deadline?.check();
  const rr = await http.get(`${root}/robots.txt`, { maxBytes: 500_000 });
  if (rr.status === 200 && !rr.body.slice(0, 500).toLowerCase().includes("<html")) robots = RobotsTxt.parse(rr.body);

  const seen = new Set<string>();
  const queue = new CrawlQueue();
  const push = (url: string, bonus = 0) => {
    const u = parse(url);
    if (!u || (u.protocol !== "http:" && u.protocol !== "https:") || !sameSite(host(url), domains)) return;
    if (SKIP_EXT.test(u.pathname) || url.length > 300) return;
    const n = normalize(url);
    const k = key(n);
    if (seen.has(k)) return;
    seen.add(k);
    queue.add(urlScore(n) + bonus, n);
  };

  seen.add(key(base));
  const yielded = new Set([key(base)]);
  yield [base, homeHtml];
  let fetched = 1;

  for (const href of hrefs(homeHtml)) {
    const j = join(base, href.trim());
    if (j) push(j, 2);
  }
  for (const path of SEED_PATHS.slice(1)) push(root + path, 1);

  // Sitemap: samo URL-ovi koji liče na kontakt / tim / „o nama“.
  for (const sitemap of (robots.sitemaps.length ? robots.sitemaps : [`${root}/sitemap.xml`]).slice(0, 3)) {
    deadline?.check();
    const r = await http.get(sitemap, { maxBytes: 10_000_000 });
    if (r.status !== 200) {
      if (failed(r) && r.error !== "unsafe_url" && r.error !== "unsafe_address") break;
      continue;
    }
    let locs = [...r.body.matchAll(LOC)].map((m) => m[1]!).slice(0, 2000);
    for (const sub of locs.filter((u) => u.toLowerCase().endsWith(".xml")).slice(0, 3)) {
      deadline?.check();
      const s = await http.get(sub, { maxBytes: 10_000_000 });
      if (s.status === 200) locs = [...locs, ...[...s.body.matchAll(LOC)].map((m) => m[1]!).slice(0, 2000)];
    }
    let added = 0;
    for (const raw of locs) {
      const u = unescape(raw);
      if (!u.toLowerCase().endsWith(".xml") && urlScore(u) > 0) {
        push(u);
        added++;
      }
    }
    if (added) log(`Sitemap: ${added} relevant pages.`);
  }

  while (!queue.empty && fetched < maxPages) {
    deadline?.check();
    const batch: string[] = [];
    while (!queue.empty && batch.length < Math.min(concurrency, maxPages - fetched)) batch.push(queue.pop()!);
    const allowed = batch.filter((u) => robots.allowed(u, ROBOTS_TOKEN));
    const responses = allowed.length ? await http.many(allowed, { maxBytes: MAX_PAGE_BYTES }) : [];
    for (const r of responses) {
      if (failed(r) || r.status >= 400 || !isHtml(r)) continue;
      if (!sameSite(host(r.url), domains)) continue;
      const k = key(r.url);
      if (yielded.has(k)) continue; // preusmerenje na već posećenu stranu
      yielded.add(k);
      fetched++;
      for (const href of r.body.matchAll(HREF)) {
        const j = join(r.url, href[1]!.trim());
        if (j) push(j);
      }
      yield [r.url, r.body];
    }
  }
}
