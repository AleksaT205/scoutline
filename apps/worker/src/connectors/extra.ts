import { XMLParser } from "fast-xml-parser";
import { getJson, getText, htmlToText, type Connector, type RawItem } from "./types.js";

/**
 * Dodatni izvori (decembar 2026), svi preko javnog API-ja ili RSS-a:
 * - Codeur.com — francuska freelance platforma: mnogo manjih web/app projekata sa budžetom (RSS „Tous les projets“).
 * - simap.ch — švajcarske javne nabavke (zvanični API, isti kao na sajtu). Podatke od danas sme da prenosi tek od 08:00.
 * - Arbeitnow Switzerland — isti javni API kao Arbeitnow, švajcarski oglasi.
 * - Working Nomads — javni API, samo kategorija Development.
 */
const xml = new XMLParser({ ignoreAttributes: true });

// ── Codeur.com ────────────────────────────────────────────────────────────────
/** Kategorije koje radimo (ostalo — prodaja, dizajn, tekstovi — preskačemo). */
const CODEUR_DEV = /d[ée]veloppement|application|site (web|internet|vitrine|e-?commerce)|wordpress|woocommerce|shopify|prestashop|magento|api|saas|int[ée]gration|logiciel|base de donn[ée]es|automatisation|intelligence artificielle|machine learning|chatbot|maintenance|webmaster|gestion site web|admin syst[èe]me|react|node|php|python|no-?code/i;
/** „Budget : Moins de 500 €“ / „500 € à 1 000 €“ / „1 000 € à 10 000 €“ / „Plus de 10 000 €“ → procena u evrima. */
export function codeurBudget(text: string): { label: string | null; eur: number | null } {
  const m = text.match(/Budget\s*:\s*([^-<\n]+?)\s*(?:-|<|\n|$)/i);
  const label = m?.[1]?.trim() ?? null;
  if (!label) return { label: null, eur: null };
  const nums = [...label.matchAll(/(\d[\d\s ]*)/g)].map((x) => Number(x[1]!.replace(/[\s ]/g, ""))).filter((n) => n > 0);
  if (/moins de/i.test(label) && nums[0]) return { label, eur: Math.round(nums[0] * 0.6) };
  if (/plus de/i.test(label) && nums[0]) return { label, eur: nums[0] };
  if (nums.length >= 2) return { label, eur: Math.round((nums[0]! + nums[1]!) / 2) };
  return { label, eur: nums[0] ?? null };
}
const codeur: Connector = {
  id: "codeur",
  name: "Codeur.com",
  kind: "rss",
  intervalMinutes: 60,
  defaultType: "project",
  curated: true, // već izabrano po kategoriji (naslovi su na francuskom, pa ih filter za engleske naslove ne bi prepoznao)
  async fetch() {
    const doc = xml.parse(await getText("https://www.codeur.com/projects.rss"));
    const items = [doc?.rss?.channel?.item ?? []].flat() as Array<{ title: string; link: string; pubDate?: string; guid?: string | number; description?: string }>;
    const out: RawItem[] = [];
    for (const it of items) {
      const raw = String(it.description ?? "");
      const cats = raw.match(/Cat[ée]gories\s*:\s*([^<]+)/i)?.[1]?.trim() ?? "";
      if (!CODEUR_DEV.test(`${cats} ${it.title}`)) continue;
      const { label, eur } = codeurBudget(raw);
      const text = htmlToText(raw.replace(/<p>\s*Budget\s*:[^<]*<\/p>/i, "").replace(/<p>\s*<a [^>]*>Voir ce projet[^<]*<\/a>\s*<\/p>/i, ""));
      out.push({
        externalId: String(it.guid ?? it.link),
        url: String(it.link),
        title: htmlToText(String(it.title)).slice(0, 300),
        body: [`FREELANCE PROJECT on Codeur.com (France)${label ? ` · budget ${label}` : ""}`, cats ? `Categories: ${cats}` : "", "", text.slice(0, 4000)].join("\n"),
        companyName: null,
        location: "France",
        salaryText: label,
        postedAt: it.pubDate ? new Date(it.pubDate) : null,
        leadType: "project",
        budgetEur: eur,
        country: "FR",
      });
    }
    return out;
  },
};

// ── simap.ch ──────────────────────────────────────────────────────────────────
type SimapProject = { id: string; publicationId: string; title?: Record<string, string | null>; publicationDate?: string; pubType?: string; procOfficeName?: Record<string, string | null>; orderAddress?: { countryId?: string; city?: Record<string, string | null> } };
type SimapDetail = { base?: { creationLanguage?: string }; procurement?: { orderDescription?: Record<string, string | null>; cpvCode?: { code?: string; label?: Record<string, string | null> } }; dates?: { offerDeadline?: string | null } };
const pickLang = (m: Record<string, string | null> | undefined) => (m ? (m.en ?? m.de ?? m.fr ?? m.it ?? Object.values(m).find(Boolean) ?? null) : null);
const SIMAP_TERMS = ["Software", "Informatik", "Applikation", "Webseite", "Plattform"];
const simap: Connector = {
  id: "simap",
  name: "simap.ch (Switzerland)",
  kind: "api",
  intervalMinutes: 360,
  defaultType: "tender",
  async fetch() {
    // Izdavač dozvoljava prenos podataka od danas tek od 08:00 po švajcarskom vremenu
    const zurichHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Zurich" }).format(new Date()));
    const until = zurichHour < 8 ? `&newestPublicationUntil=${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}` : "";
    const seen = new Set<string>();
    const found: SimapProject[] = [];
    for (const term of SIMAP_TERMS) {
      const data = await getJson<{ projects?: SimapProject[] }>(`https://www.simap.ch/api/publications/v2/project/project-search?search=${encodeURIComponent(term)}&newestPubTypes=tender&projectSubTypes=service${until}`);
      for (const p of data.projects ?? []) {
        if (p.pubType !== "tender" || seen.has(p.publicationId) || !/^[0-9a-f-]{36}$/i.test(p.id) || !/^[0-9a-f-]{36}$/i.test(p.publicationId)) continue;
        seen.add(p.publicationId);
        found.push(p);
      }
    }
    const out: RawItem[] = [];
    for (const p of found.slice(0, 40)) {
      let d: SimapDetail = {};
      try {
        d = await getJson<SimapDetail>(`https://www.simap.ch/api/publications/v1/project/${p.id}/publication-details/${p.publicationId}`);
      } catch {
        /* bez detalja — naslov i naručilac su dovoljni za ocenu */
      }
      const lang = d.base?.creationLanguage;
      const title = (lang && p.title?.[lang]) || pickLang(p.title) || "Swiss public tender";
      const buyer = pickLang(p.procOfficeName);
      const desc = (lang && d.procurement?.orderDescription?.[lang]) || pickLang(d.procurement?.orderDescription) || "";
      const cpv = pickLang(d.procurement?.cpvCode?.label) ?? d.procurement?.cpvCode?.code ?? null;
      const deadline = d.dates?.offerDeadline ? new Date(d.dates.offerDeadline) : null;
      out.push({
        externalId: p.publicationId,
        url: `https://www.simap.ch/en/project-detail/${p.id}?publicationId=${p.publicationId}`,
        title: htmlToText(title).slice(0, 300),
        body: [
          "PUBLIC TENDER (procurement notice — the buyer is looking for an external supplier).",
          `Buyer: ${buyer ?? "unknown"} (CH)`,
          cpv ? `Category: ${cpv}` : "",
          deadline ? `Deadline: ${deadline.toISOString().slice(0, 10)}` : "",
          "",
          htmlToText(desc).slice(0, 4000),
        ]
          .filter((l, i) => l !== "" || i === 4)
          .join("\n"),
        companyName: buyer,
        location: pickLang(p.orderAddress?.city) ?? "Switzerland",
        salaryText: null,
        postedAt: p.publicationDate ? new Date(p.publicationDate) : null,
        leadType: "tender",
        deadline,
        country: "CH",
      });
    }
    return out;
  },
};

// ── Arbeitnow Switzerland ─────────────────────────────────────────────────────
const arbeitnowCh: Connector = {
  id: "arbeitnow-ch",
  name: "Arbeitnow Switzerland",
  kind: "api",
  intervalMinutes: 120,
  defaultType: "hiring_signal",
  async fetch() {
    type Job = { slug: string; company_name: string; title: string; description?: string; remote?: boolean; url: string; location?: string; created_at?: number; job_types?: string[] };
    const data = await getJson<{ data?: Job[] }>("https://www.arbeitnow.ch/api/job-board-api");
    return (data.data ?? []).map((j) => ({
      externalId: `ch-${j.slug}`,
      url: j.url,
      title: j.title,
      // Opis stiže kao HTML sa kodiranim znakovima (&lt;p&gt;) — prvi prolaz ih dekodira, drugi skida oznake
      body: [j.remote ? "Remote: yes" : "", j.job_types?.length ? `Job type: ${j.job_types.join(", ")}` : "", htmlToText(htmlToText(j.description))].filter(Boolean).join("\n"),
      companyName: j.company_name,
      location: j.location || "Switzerland",
      salaryText: null,
      postedAt: j.created_at ? new Date(j.created_at * 1000) : null,
      country: "CH",
    }));
  },
};

// ── Working Nomads ────────────────────────────────────────────────────────────
const workingNomads: Connector = {
  id: "workingnomads",
  name: "Working Nomads",
  kind: "api",
  intervalMinutes: 120,
  defaultType: "hiring_signal",
  async fetch() {
    type Job = { url: string; title: string; description?: string; company_name?: string; category_name?: string; tags?: string; location?: string; pub_date?: string };
    const jobs = await getJson<Job[]>("https://www.workingnomads.com/api/exposed_jobs/");
    return (Array.isArray(jobs) ? jobs : [])
      .filter((j) => j.category_name === "Development")
      .map((j) => ({
        externalId: j.url,
        url: j.url,
        title: j.title,
        body: [j.tags ? `Skills: ${j.tags}` : "", htmlToText(j.description)].filter(Boolean).join("\n"),
        companyName: j.company_name ?? null,
        location: j.location || "Remote",
        salaryText: null,
        postedAt: j.pub_date ? new Date(j.pub_date) : null,
      }));
  },
};

// ── Web3 / kripto oglasi ──────────────────────────────────────────────────────
// Oba izvora su oglasi za posao: stalni poslovi ostaju sa niskom ocenom, a ugovori (contract, freelance) prolaze kao freelance.
const rss = new XMLParser({ ignoreAttributes: true });
type RssItem = { title?: string; link?: string; description?: string; pubDate?: string; guid?: string };
const rssItems = (doc: { rss?: { channel?: { item?: RssItem | RssItem[] } } }) => [doc?.rss?.channel?.item ?? []].flat() as RssItem[];
const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** „Role at Company“ → [uloga, firma] */
export function splitRoleAtCompany(title: string): { role: string; company: string | null } {
  const t = unescape(unescape(title)).trim();
  const i = t.lastIndexOf(" at ");
  return i > 0 && i < t.length - 4 ? { role: t.slice(0, i).trim(), company: t.slice(i + 4).trim() } : { role: t, company: null };
}

const cryptoJobsList: Connector = {
  id: "cryptojobslist",
  name: "CryptoJobsList",
  kind: "rss",
  intervalMinutes: 120,
  defaultType: "hiring_signal",
  async fetch() {
    return rssItems(rss.parse(await getText("https://crypto.jobs/feed/rss")))
      .filter((it) => it.title && it.link)
      .map((it) => {
        const { role, company } = splitRoleAtCompany(String(it.title));
        const m = /-at-([a-z0-9-]+)\.png/.exec(String(it.description ?? ""));
        return {
          externalId: String(it.guid ?? it.link),
          url: String(it.link),
          title: role,
          body: htmlToText(it.description),
          companyName: company ?? (m ? m[1]!.replace(/-/g, " ") : null),
          location: /\bremote\b/i.test(String(it.description ?? "").slice(0, 1500)) ? "Remote" : null,
          salaryText: null,
          postedAt: it.pubDate ? new Date(it.pubDate) : null,
        };
      });
  },
};

const cryptocurrencyJobs: Connector = {
  id: "cryptocurrencyjobs",
  name: "Cryptocurrency Jobs",
  kind: "rss",
  intervalMinutes: 180,
  defaultType: "hiring_signal",
  async fetch() {
    return rssItems(rss.parse(await getText("https://cryptocurrencyjobs.co/index.xml")))
      .filter((it) => it.title && it.link && /\/(engineering|design|product)\//.test(String(it.link)))
      .map((it) => {
        const { role, company } = splitRoleAtCompany(String(it.title));
        const body = unescape(htmlToText(it.description));
        return {
          externalId: String(it.guid ?? it.link),
          url: String(it.link),
          title: role,
          // Kratak opis ne pominje tehnologiju — izvor je ceo o blockchain-u, pa to stoji u tekstu
          body: `${body}\nBlockchain / Web3 role (Cryptocurrency Jobs).`,
          companyName: company,
          location: /\bremote\b/i.test(body) ? "Remote" : null,
          salaryText: null,
          postedAt: it.pubDate ? new Date(it.pubDate) : null,
        };
      });
  },
};

export const EXTRA_PROJECT_CONNECTORS: Connector[] = [codeur, simap];
export const EXTRA_JOB_CONNECTORS: Connector[] = [arbeitnowCh, workingNomads, cryptoJobsList, cryptocurrencyJobs];
