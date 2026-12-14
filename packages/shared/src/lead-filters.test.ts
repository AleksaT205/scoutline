import { describe, expect, it } from "vitest";
import { leadQueryToSearch, parseLeadQuery } from "./lead-filters";

describe("lead query", () => {
  it("round-trips through the query string and drops unknown values", () => {
    const s = leadQueryToSearch({ q: " react app ", countries: ["DE", "NONE"], types: ["project", "tender"], minBudget: 5000, remote: true, deadline: "7d", status: "open", sort: "posted", limit: 1000 });
    const params = new URLSearchParams(s);
    const q = parseLeadQuery((k) => params.get(k) ?? undefined);
    expect(q).toMatchObject({ q: "react app", countries: ["DE", "NONE"], types: ["project", "tender"], minBudget: 5000, remote: true, deadline: "7d", status: "open", sort: "posted", limit: 1000 });
    const bad = parseLeadQuery((k) => ({ types: "nope,project", countries: "germany,de", deadline: "soon", sort: "random" })[k]);
    expect(bad).toMatchObject({ types: ["project"], countries: ["DE"], deadline: undefined, sort: undefined });
  });
  it("is stable, so the same filters hit the same cache entry", () => {
    expect(leadQueryToSearch({ countries: ["AT", "DE"] })).toBe(leadQueryToSearch({ countries: ["DE", "AT"] }));
    expect(leadQueryToSearch({ sort: "score", minScore: 0 })).toBe("");
  });
});
