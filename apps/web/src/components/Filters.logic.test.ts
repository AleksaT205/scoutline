import { describe, expect, it } from "vitest";
import { applyFilters, freshFilters, sortLeads, toLeadQuery } from "./Filters";
import { lead } from "../test/leads";

const ids = (list: Array<{ id: string }>) => list.map((l) => l.id);

describe("lead filters", () => {
  const leads = [
    lead({ id: "tender-high", leadType: "tender", score: 90, budgetEur: 50_000, source: "EU TED tenders", tier: "T1" }),
    lead({ id: "project-mid", leadType: "project", score: 65, budgetEur: 3_000, source: "Freelancer.com", tier: "T2", title: "Booking app for a salon" }),
    lead({ id: "project-low", leadType: "project", score: 30, source: "Freelancer.com" }),
    lead({ id: "hiring", leadType: "hiring_signal", score: 80, source: "RemoteOK" }),
    lead({ id: "won", leadType: "project", score: 70, status: "won" }),
    lead({ id: "hidden", leadType: "project", score: 95, status: "hidden" }),
    lead({ id: "no-budget", leadType: "intent", score: 55, budgetEur: 0, tier: null, postedMinutesAgo: 60 * 24 * 10 }),
  ];

  it("by default shows open projects for the agency, 50+ — no job ads, no won or hidden leads", () => {
    expect(ids(applyFilters(leads, freshFilters()))).toEqual(["tender-high", "project-mid", "no-budget"]);
  });
  it("includes job ads only when Work for → Job ads is switched on", () => {
    const f = freshFilters({ workFor: new Set(["employment"] as const) });
    expect(ids(applyFilters(leads, f))).toEqual(["hiring"]);
  });
  it("Work for separates company work, freelance and job ads", () => {
    const list = [
      lead({ id: "team", leadType: "project", engagement: "team" }),
      lead({ id: "free", leadType: "project", engagement: "freelance" }),
      lead({ id: "tender", leadType: "tender", engagement: "team" }),
      lead({ id: "news", leadType: "intent", engagement: "unknown" }),
      lead({ id: "job", leadType: "hiring_signal", engagement: "employment" }),
      lead({ id: "old-job", leadType: "hiring_signal", engagement: null }), // pre popunjavanja: po tipu
    ];
    expect(ids(applyFilters(list, freshFilters({ minScore: 0 })))).toEqual(["team", "free", "tender", "news"]);
    expect(ids(applyFilters(list, freshFilters({ minScore: 0, workFor: new Set(["freelance"] as const) })))).toEqual(["free"]);
    expect(ids(applyFilters(list, freshFilters({ minScore: 0, workFor: new Set(["employment"] as const) })))).toEqual(["job", "old-job"]);
    expect(toLeadQuery(freshFilters()).workFor).toEqual(["team", "freelance"]);
  });
  it("filters by minimum score", () => {
    expect(ids(applyFilters(leads, freshFilters({ minScore: 70 })))).toEqual(["tender-high"]);
    expect(ids(applyFilters(leads, freshFilters({ minScore: 0 })))).toContain("project-low");
  });
  it("minimum budget shows only leads that state at least that much", () => {
    expect(ids(applyFilters(leads, freshFilters({ minBudget: 5_000 })))).toEqual(["tender-high"]);
    expect(ids(applyFilters(leads, freshFilters({ budgetKnownOnly: true })))).toEqual(["tender-high", "project-mid"]);
  });
  it("filters by country (including 'not stated'), service, industry and deadline", () => {
    const list = [
      lead({ id: "de", country: "DE", category: "mobile", industry: "fintech" }),
      lead({ id: "rs", country: "RS", category: "web_frontend", industry: "saas" }),
      lead({ id: "none", country: null, tier: null, deadline: new Date(Date.now() + 3 * 86_400_000).toISOString() }),
      lead({ id: "late", deadline: new Date(Date.now() + 20 * 86_400_000).toISOString() }),
      lead({ id: "past", deadline: new Date(Date.now() - 86_400_000).toISOString() }),
    ];
    expect(ids(applyFilters(list, freshFilters({ countries: new Set(["RS", "NONE"]) })))).toEqual(["rs", "none"]);
    expect(ids(applyFilters(list, freshFilters({ categories: new Set(["mobile"]) })))).toEqual(["de"]);
    expect(ids(applyFilters(list, freshFilters({ industries: new Set(["saas"]) })))).toContain("rs");
    expect(ids(applyFilters(list, freshFilters({ deadline: "7d" })))).toEqual(["none"]);
    expect(ids(applyFilters(list, freshFilters({ deadline: "open" })))).toEqual(["none", "late"]);
  });
  it("sends the same filters to the server", () => {
    const q = toLeadQuery(freshFilters({ countries: new Set(["DE"]), minBudget: 5_000, query: " app ", sortBy: "source" }));
    expect(q).toMatchObject({ q: "app", countries: ["DE"], minBudget: 5_000, minScore: 50, status: "open", sort: "score" });
  });
  it("filters by source, market, status, age and search text", () => {
    expect(ids(applyFilters(leads, freshFilters({ sources: new Set(["Freelancer.com"]) })))).toEqual(["project-mid"]);
    expect(ids(applyFilters(leads, freshFilters({ markets: new Set(["T2"] as const) })))).toEqual(["project-mid"]);
    expect(ids(applyFilters(leads, freshFilters({ status: "won" })))).toEqual(["won"]);
    expect(ids(applyFilters(leads, freshFilters({ status: "hidden" })))).toEqual(["hidden"]);
    expect(ids(applyFilters(leads, freshFilters({ maxAgeHours: 24 })))).not.toContain("no-budget");
    expect(ids(applyFilters(leads, freshFilters({ query: "  SALON " })))).toEqual(["project-mid"]);
  });
  it("sorts by the chosen column and always puts missing values last", () => {
    const list = [lead({ id: "a", score: 50, budgetEur: 0 }), lead({ id: "b", score: 60, budgetEur: 1_000 }), lead({ id: "c", score: 70, budgetEur: 9_000 })];
    expect(ids(sortLeads(list, "score", "desc"))).toEqual(["c", "b", "a"]);
    expect(ids(sortLeads(list, "budget", "desc"))).toEqual(["c", "b", "a"]);
    expect(ids(sortLeads(list, "budget", "asc"))).toEqual(["b", "c", "a"]);
  });
  it("gives every caller its own filter sets", () => {
    const a = freshFilters();
    a.types.clear();
    expect(freshFilters().types.size).toBe(4);
    const b = freshFilters();
    b.workFor.clear();
    expect(freshFilters().workFor.size).toBe(2);
  });
});
