import { describe, expect, it } from "vitest";
import { outreachPriority, pick, type EmailItem } from "./contacts.js";
import { key, sameSite, urlScore } from "./crawl-rules.js";
import { Deadline } from "./deadline.js";
import { mailProvider, type Dns } from "./dns.js";
import { guessSlugs, leadDomain, looksLikeDomain, nameMatches, nameWords } from "./domain.js";
import { decodeCfemail, extract } from "./extract.js";
import { checkUrl, failure, publicAddress, publicHostName, type FetchOptions, type FetchResult, type Http } from "./http.js";
import { matchName, shapeOf } from "./patterns.js";
import { ContactPipeline } from "./pipeline.js";
import { RobotsTxt } from "./robots.js";

describe("extract", () => {
  it("nalazi mailto, običan tekst i obfuskaciju", () => {
    const html = `<a href="mailto:Info@Firma.de">pišite</a> <p>Marko Petrović marko.petrovic@firma.de</p> <p>sales [at] firma [dot] de</p>`;
    const found = extract(html);
    expect([...found.keys()].sort()).toEqual(["info@firma.de", "marko.petrovic@firma.de", "sales@firma.de"]);
    expect(found.get("marko.petrovic@firma.de")).toContainEqual(["Marko", "Petrović"]);
  });

  it("dekodira Cloudflare zaštitu i odbacuje lažne adrese", () => {
    const hex = "42" + [..."hi@acme.ch"].map((c) => (c.charCodeAt(0) ^ 0x42).toString(16).padStart(2, "0")).join("");
    expect(decodeCfemail(hex)).toBe("hi@acme.ch");
    const found = extract(`<span data-cfemail="${hex}"></span> logo@2x.png max.mustermann@firma.de name@example.com`);
    expect([...found.keys()]).toEqual(["hi@acme.ch"]);
  });

  it("ispravlja ćirilična slova u adresi", () => {
    expect([...extract("оffice@firma.rs").keys()]).toEqual(["office@firma.rs"]);
  });
});

describe("contacts", () => {
  const item = (email: string, extra: Partial<EmailItem> = {}): EmailItem => ({
    email, type: "role", role: null, name: "", nameConfirmed: false, pattern: null, onDomain: true, sources: ["https://firma.de/kontakt"],
    pageCount: 1, via: ["site"], archived: [], seenAt: "", mx: true, confidence: "high", confidenceNote: "", ...extra,
  });

  it("nikad ne nudi hr@, privacy@ ni noreply@ za saradnju", () => {
    expect(outreachPriority("hr@firma.de")).toBeNull();
    expect(outreachPriority("datenschutzbeauftragter@firma.de")).toBeNull();
    expect(outreachPriority("partnership@firma.de")).toBe(0);
    expect(outreachPriority("info@firma.de")).toBe(1);
  });

  it("bira adresu za saradnju pre info@, preskače Bounced i ljude", () => {
    const list = [item("info@firma.de"), item("kooperation@firma.de"), item("sales@firma.de", { mark: "bounced" }), item("ana.anic@firma.de", { type: "personal" })];
    expect(pick(list, "firma.de").map((c) => c.email)).toEqual(["kooperation@firma.de", "info@firma.de"]);
  });
});

describe("obrasci", () => {
  it("prepoznaje ime.prezime sa srpskim slovima", () => {
    expect(matchName("marko.petrovic", "Marko", "Petrović")?.[0]).toBe("{first}.{last}");
    expect(matchName("djordje.djordjevic", "Đorđe", "Đorđević")?.[0]).toBe("{first}.{last}");
  });
  it("ne pravi osobu od „north.macedonia“", () => {
    expect(shapeOf("north.macedonia")).toBeNull();
    expect(shapeOf("ana.jovanovic")).toBe("{first}.{last}");
  });
});

describe("pravila pretraživanja", () => {
  it("Impressum i kontakt su ispred bloga", () => {
    expect(urlScore("https://x.de/impressum")).toBeGreaterThan(urlScore("https://x.de/kontakt"));
    expect(urlScore("https://x.de/kontakt")).toBeGreaterThan(urlScore("https://x.de/blog/neuigkeiten-aus-dem-team-im-november"));
  });
  it("isti sajt i ključ bez www", () => {
    expect(sameSite("www.firma.de", ["firma.de"])).toBe(true);
    expect(sameSite("firma.de.evil.com", ["firma.de"])).toBe(false);
    expect(key("https://www.firma.de/kontakt/")).toBe("firma.de/kontakt");
  });
  it("robots.txt", () => {
    const r = RobotsTxt.parse("User-agent: *\nDisallow: /intern\n\nSitemap: https://x.de/s.xml");
    expect(r.allowed("https://x.de/intern/a", "scoutline")).toBe(false);
    expect(r.allowed("https://x.de/kontakt", "scoutline")).toBe(true);
    expect(r.sitemaps).toEqual(["https://x.de/s.xml"]);
  });
});

describe("bezbednost mreže", () => {
  it("odbija privatne i lokalne adrese", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "100.64.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) expect(publicAddress(ip)).toBe(false);
    expect(publicAddress("8.8.8.8")).toBe(true);
    expect(publicAddress("2a00:1450::1")).toBe(true);
    expect(publicHostName("router.local")).toBe(false);
    expect(checkUrl("http://localhost/")).toBe("unsafe_url");
    expect(checkUrl("http://user:pw@firma.de/")).toBe("unsafe_url");
    expect(checkUrl("https://firma.de:8443/")).toBe("unsafe_url");
    expect(checkUrl("https://firma.de/kontakt")).toBeInstanceOf(URL);
  });
  it("pružalac pošte iz MX", () => {
    expect(mailProvider(["aspmx.l.google.com"])).toBe("Google Workspace");
    expect(mailProvider([])).toBe("No MX records");
  });
});

describe("domen", () => {
  it("slugovi iz imena bez pravne forme", () => {
    expect(looksLikeDomain("firma.de")).toBe(true);
    expect(looksLikeDomain("Firma GmbH")).toBe(false);
    expect(guessSlugs("Zühlke Engineering AG")).toEqual(["zuhlkeengineering", "zuhlke", "zuehlke", "zuhlke-engineering"]);
    expect(nameWords("Zühlke Engineering AG")).toEqual(["zuhlke", "engineering"]);
    expect(nameMatches("Zühlke Engineering d.o.o.", ["zuhlke"])).toBe(true);
  });
  it("domen leada samo kad adresa liči na ime firme", () => {
    expect(leadDomain("Htec Group", "jobs@htecgroup.com")).toBe("htecgroup.com");
    expect(leadDomain("Htec Group", "ana@gmail.com")).toBeNull();
    expect(leadDomain("Htec Group", "hire@greenhouse.io")).toBeNull();
  });
});

/** Lažni sajt: putanja → HTML. Ostalo vraća 404. */
class FakeHttp implements Http {
  requested: string[] = [];
  constructor(private readonly pages: Record<string, string>) {}
  withDeadline() {}
  async get(url: string, _o?: FetchOptions): Promise<FetchResult> {
    this.requested.push(url);
    if (!checkUrl(url) || typeof checkUrl(url) === "string") return failure(url, "unsafe_url");
    const body = this.pages[url];
    if (body === undefined) return url.includes("firma.de") ? { url, status: 404, contentType: "text/html", body: "", error: null } : failure(url, "dns");
    return { url, status: 200, contentType: url.endsWith(".txt") ? "text/plain" : "text/html", body, error: null };
  }
  many(urls: string[], o?: FetchOptions) {
    return Promise.all(urls.map((u) => this.get(u, o)));
  }
}
const fakeDns: Dns = { addresses: async () => ["93.184.216.34"], mx: async (d) => (d === "firma.de" ? ["mx.firma.de"] : []) };

describe("pipeline", () => {
  it("pretražuje sajt (Impressum prvi), poštuje robots.txt i bira kontakt", async () => {
    const http = new FakeHttp({
      "https://firma.de": `<a href="/impressum">Impressum</a> <a href="/intern">x</a> <a href="/blog/a-very-long-article-title-here">b</a>`,
      "https://firma.de/robots.txt": "User-agent: *\nDisallow: /intern",
      "https://firma.de/impressum": `<p>Geschäftsführer: Ana Jovanović, ana.jovanovic@firma.de</p><p>info@firma.de</p><p>datenschutz@firma.de</p>`,
      "https://firma.de/kontakt": `<a href="mailto:kooperation@firma.de">Kooperation</a> Agentur: hello@agentur.com`,
      "https://firma.de/intern": `secret@firma.de`,
    });
    const lines: string[] = [];
    const leads = async () => [{ url: "https://board.example/job/1", text: "Apply: jobs@firma.de or ceo@other.com" }];
    const result = await new ContactPipeline(http, fakeDns, leads).run("firma.de", 10, (l) => lines.push(l), null, Deadline.in(30));
    const emails = result.emails.map((e) => e.email);
    expect(emails).toContain("info@firma.de");
    expect(emails).toContain("jobs@firma.de");
    expect(emails).not.toContain("secret@firma.de");
    expect(emails).not.toContain("ceo@other.com");
    expect(http.requested.indexOf("https://firma.de/impressum")).toBeLessThan(http.requested.indexOf("https://firma.de/kontakt"));
    expect(result.contacts[0]!.email).toBe("kooperation@firma.de");
    expect(result.contacts.map((c) => c.email)).not.toContain("datenschutz@firma.de");
    const ana = result.emails.find((e) => e.email === "ana.jovanovic@firma.de")!;
    expect(ana.type).toBe("personal");
    expect(ana.name).toBe("Ana Jovanović");
    expect(result.emails.find((e) => e.email === "jobs@firma.de")!.confidence).toBe("medium");
    expect(result.emails.find((e) => e.email === "hello@agentur.com")!.onDomain).toBe(false);
    expect(result.contactPage).toBe("https://firma.de/kontakt");
    expect(result.provider).toBe("Own / other mail server");
    expect(result.blocked).toBe(false);
    expect(result.partial).toBe(false);
  });

  it("sajt koji se ne otvara i nigde nema adresa je blocked", async () => {
    const result = await new ContactPipeline(new FakeHttp({}), fakeDns).run("nema-sajta.de", 10, () => undefined, null, Deadline.in(30));
    expect(result.blocked).toBe(true);
    expect(result.emails).toEqual([]);
  });
});
