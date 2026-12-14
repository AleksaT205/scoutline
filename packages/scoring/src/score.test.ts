import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING_RULES } from "@radar/shared";
import { scoreItem } from "./score.js";

const base = { company: "Acme", location: null, salaryText: null, useAi: false as const };
const inDays = (d: number) => new Date(Date.now() + d * 86_400_000);

describe("tip leada", () => {
  it("tender ostaje tender, sa budžetom iz izvora i bonusom", async () => {
    const r = await scoreItem({
      ...base,
      title: "Development of a citizen web portal",
      body: "PUBLIC TENDER. Web application development and maintenance.",
      leadType: "tender",
      budgetHintEur: 120_000,
      deadline: inDays(30),
      prior: { country: "DE", remoteOk: null },
    });
    expect(r.leadType).toBe("tender");
    expect(r.budgetEur).toBe(120_000);
    expect(r.score).toBeGreaterThanOrEqual(60);
    expect(r.status).toBe("new");
  });

  it("tender kome je prošao rok se sakriva", async () => {
    const r = await scoreItem({ ...base, title: "Software development services", body: "Tender", leadType: "tender", deadline: inDays(-1) });
    expect(r.score).toBe(0);
    expect(r.status).toBe("hidden");
  });

  it("oglas za stalno zaposlenje je slab signal", async () => {
    const r = await scoreItem({ ...base, title: "Senior Full-stack Engineer (React, Node)", body: "Full-time position, great benefits.", leadType: "hiring_signal" });
    expect(r.leadType).toBe("hiring_signal");
    expect(r.aiScore).toBeLessThanOrEqual(50);
  });

  it("oglas sa contract/freelance postaje projekat", async () => {
    const r = await scoreItem({ ...base, title: "Freelance React developer for MVP", body: "Contract, 3 months, remote." });
    expect(r.leadType).toBe("project");
  });
});

describe("vrsta angažmana (Faza 22)", () => {
  it("stalni posao sa godišnjom platom: bez budžeta, ocena najviše 30, tip hiring_signal", async () => {
    const r = await scoreItem({
      ...base,
      company: "Darkroom",
      title: "Full-Stack Engineer",
      body: "Job type: Full Time\nCategories: Full-Stack-Engineer\nReact, TypeScript, Node.js, AI agents. Remote.",
      salaryText: "USD 130000–170000 / annual",
      source: "himalayas",
      leadType: "project",
      prior: { country: "US", remoteOk: true },
    });
    expect(r.engagement).toBe("employment");
    expect(r.leadType).toBe("hiring_signal");
    expect(r.budgetEur).toBeNull();
    expect(r.score).toBeLessThanOrEqual(30);
    expect(r.why[0]).toMatch(/^Permanent job ad/);
  });
  it("ugovor sa satnicom je freelance prilika, a satnica nije budžet", async () => {
    const r = await scoreItem({ ...base, title: "Senior Data Science Engineer for AML Project", body: "Job type: Contractor\nWe are looking for a Senior Data Science Engineer for a 6-month contract.", salaryText: "EUR 50–52 / hourly", source: "himalayas", prior: { country: "DE", remoteOk: true } });
    expect(r.engagement).toBe("freelance");
    expect(r.leadType).toBe("project");
    expect(r.budgetEur).toBeNull();
    expect(r.score).toBeGreaterThan(30);
  });
  it("Freelancer.com sa fiksnom cenom zadržava budžet; tender je posao za firmu", async () => {
    const f = await scoreItem({ ...base, title: "WordPress AI Assistant Integration", body: "FREELANCE PROJECT", salaryText: "$250–750 USD fixed", source: "freelancer", leadType: "project" });
    expect(f.engagement).toBe("freelance");
    expect(f.budgetEur).toBeGreaterThan(300);
    const t = await scoreItem({ ...base, title: "Web portal development", body: "PUBLIC TENDER", leadType: "tender", source: "ted", deadline: inDays(20) });
    expect(t.engagement).toBe("team");
  });
});

describe("pravila tima u oceni (Faza 23)", () => {
  it("osnovna ocena ostaje, a pravila menjaju konačnu sa razlogom", async () => {
    const input = { ...base, title: "SAP ABAP developer, 6-month contract", body: "Contract role, remote.", source: "himalayas", prior: { country: "DE", remoteOk: true } };
    const plain = await scoreItem(input);
    expect(plain.score).toBe(plain.baseScore);
    const ruled = await scoreItem({ ...input, rules: { ...DEFAULT_SCORING_RULES, techWeAvoid: ["SAP"], targetCountries: ["DE"] } });
    expect(ruled.baseScore).toBe(plain.baseScore);
    expect(ruled.score).toBe(Math.max(0, plain.baseScore - 15 + 8));
    expect(ruled.why.slice(0, 2)).toEqual(["+8 target country (DE)", "−15 tech we don't do: SAP"]);
    const excluded = await scoreItem({ ...input, rules: { ...DEFAULT_SCORING_RULES, excludedCountries: ["DE"] } });
    expect(excluded.score).toBe(0);
    expect(excluded.status).toBe("hidden");
  });
});
