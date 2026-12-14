/**
 * robots.txt sa pravilima kao Python urllib.robotparser (koji je koristio originalni alat): grupe po redu, prva grupa koja
 * imenuje našeg agenta pobeđuje, „*“ je rezerva, a unutar grupe odlučuje prvo Allow/Disallow pravilo koje odgovara (prefiks).
 */
interface Entry {
  agents: string[];
  rules: Array<[string, boolean]>;
}

const quote = (path: string) => path.split("/").map((p) => encodeURIComponent(p)).join("/");

export class RobotsTxt {
  private entries: Entry[] = [];
  private fallback: Entry | null = null;
  sitemaps: string[] = [];

  static allowAll() {
    return new RobotsTxt();
  }

  static parse(content: string): RobotsTxt {
    const r = new RobotsTxt();
    let state = 0;
    let entry: Entry = { agents: [], rules: [] };
    for (let line of content.split(/\r\n|\r|\n/)) {
      if (line === "") {
        if (state === 1) {
          entry = { agents: [], rules: [] };
          state = 0;
        } else if (state === 2) {
          r.add(entry);
          entry = { agents: [], rules: [] };
          state = 0;
        }
      }
      const hash = line.indexOf("#");
      if (hash >= 0) line = line.slice(0, hash);
      line = line.trim();
      const colon = line.indexOf(":");
      if (!line || colon < 0) continue;
      const field = line.slice(0, colon).trim().toLowerCase();
      let value = line.slice(colon + 1).trim();
      try {
        value = decodeURIComponent(value);
      } catch {
        /* ostaje kakav jeste */
      }
      if (field === "user-agent") {
        if (state === 2) {
          r.add(entry);
          entry = { agents: [], rules: [] };
        }
        entry.agents.push(value);
        state = 1;
      } else if (field === "disallow" || field === "allow") {
        if (state !== 0) {
          entry.rules.push([quote(value), field === "allow" || value === ""]);
          state = 2;
        }
      } else if (field === "crawl-delay" || field === "request-rate") {
        if (state !== 0) state = 2;
      } else if (field === "sitemap") r.sitemaps.push(value);
    }
    if (state === 2) r.add(entry);
    return r;
  }

  private add(entry: Entry) {
    if (entry.agents.includes("*")) this.fallback ??= entry;
    else this.entries.push(entry);
  }

  allowed(url: string, agentToken: string): boolean {
    let path = "/";
    try {
      const u = new URL(url);
      path = quote(decodeURIComponent(u.pathname + u.search)) || "/";
    } catch {
      return true;
    }
    const token = agentToken.toLowerCase();
    for (const e of this.entries) for (const a of e.agents) if (a === "*" || token.includes(a.toLowerCase())) return RobotsTxt.allowance(e, path);
    return this.fallback ? RobotsTxt.allowance(this.fallback, path) : true;
  }

  private static allowance(e: Entry, path: string): boolean {
    for (const [rule, allow] of e.rules) if (rule === "*" || path.startsWith(rule)) return allow;
    return true;
  }
}
