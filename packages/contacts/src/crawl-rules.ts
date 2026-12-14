/** Ocena URL-ova, provera „isti sajt“ i rad sa linkovima — preneto iz outsourcing-leads (CrawlRules.php). */

/** Početne putanje (Impressum prvi: obavezan je u Nemačkoj, Austriji i Švajcarskoj). */
export const SEED_PATHS = ["/", "/impressum", "/kontakt", "/contact", "/about", "/ueber-uns", "/team", "/en/contact", "/de/kontakt"];
export const SKIP_EXT = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|css|js|mjs|json|xml|rss|zip|rar|7z|gz|tar|exe|dmg|apk|mp3|mp4|avi|mov|webm|wav|woff2?|ttf|eot|pdf|docx?|xlsx?|pptx?)(?:$|\?)/i;
export const HREF = /<a\b[^>]*?href\s*=\s*["']([^"'#][^"']*)["']/gi;
export const LOC = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;

const LOW_VALUE = new Set(
  "news blog vesti novosti article articles clanak tag tags category kategorija kategorie product products produkt produkte proizvod shop prodavnica insights publications events veranstaltungen termine aktuelles neuigkeiten meldungen archive archiv page seite strana".split(" "),
);
const KEYWORD_TIERS: Array<[number, string]> = [
  [12, "impressum imprint impresum"],
  [8, "kontakt contact contacts kontaktformular saradnja contatti contacto kontakty stik get-in-touch reach-us ansprechpartner"],
  [4, "about about-us o-nama onama o_nama ueber-uns uber-uns ueber uber unternehmen team tim people ljudi leadership management menadzment rukovodstvo uprava geschaeftsleitung geschaftsleitung geschaeftsfuehrung geschaftsfuhrung vorstand board press presse media mediji newsroom offices locations standorte lokacije company kompanija who-we-are wir ko-smo partners investors investitori predstavnistv odbor rukovodstv izvrsni executive direktori management-team nas-tim our-team"],
  [2, "careers karijera karriere jobs posao legal privacy privatnost datenschutz terms uslovi support podrska help sales prodaja vertrieb distribut staff zaposleni gdpr"],
];
const KEYWORDS = KEYWORD_TIERS.flatMap(([p, ws]) => ws.split(" ").map((w) => [w, p] as const));

function segmentPoints(segment: string): number {
  const words = segment.split(/[-_.]/);
  let best = 0;
  for (const [kw, p] of KEYWORDS) {
    const hit = kw.includes("-") || kw.includes("_") ? segment.includes(kw) : kw.length <= 3 ? words.includes(kw) : words.some((w) => w.startsWith(kw));
    if (hit && p > best) best = p;
  }
  return best;
}

export function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Veća ocena = verovatnije sadrži kontakte. Dugi delovi (naslovi članaka) ne donose poene. */
export function urlScore(url: string): number {
  let path = (parse(url)?.pathname ?? "").toLowerCase();
  try {
    path = decodeURIComponent(path);
  } catch {
    /* ostaje kodirano */
  }
  const segments = path.split("/").filter(Boolean);
  let score = -segments.length;
  let best = 0;
  for (const s of segments) {
    if (LOW_VALUE.has(s)) score -= 4;
    if (s.split("-").length > 4) continue;
    best = Math.max(best, segmentPoints(s));
  }
  return score + best;
}

export function sameSite(host: string | null | undefined, domains: string[]): boolean {
  if (!host) return false;
  const h = host.toLowerCase();
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

export function host(url: string): string | null {
  const h = parse(url)?.hostname;
  return h ? h.replace(/^\[|\]$/g, "").toLowerCase() : null;
}

export const stripWww = (h: string) => (h.startsWith("www.") ? h.slice(4) : h);

/** urljoin; null za nevažeći link ili javascript:/mailto:. */
export function join(base: string, ref: string): string | null {
  try {
    return new URL(ref, base).toString();
  } catch {
    return null;
  }
}

/** Šema, mala slova hosta, putanja bez završne kose crte i upit; bez fragmenta. */
export function normalize(url: string): string {
  const u = parse(url.split("#")[0]!);
  if (!u) return url;
  let path = u.pathname || "/";
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`;
}

/** Ključ za duplikate: bez šeme, bez www, bez završne kose crte. */
export function key(url: string): string {
  const n = normalize(url);
  return stripWww(n.slice(n.indexOf("://") + 3));
}

/** Strane na nemačkom, engleskom, srpskom ili bez jezika idu pre /el/, /fr_FR/… */
export function localePenalty(path: string): number {
  const m = /\/([a-z]{2}(?:[_-][a-zA-Z]{2,6})*)(?=\/|$)/.exec(path);
  if (!m) return 0;
  return ["de", "en", "sr", "rs", "me", "ba", "hr"].includes(m[1]!.slice(0, 2).toLowerCase()) ? 0 : 6;
}

export function hrefs(html: string): string[] {
  return [...html.matchAll(HREF)].map((m) => m[1]!);
}
