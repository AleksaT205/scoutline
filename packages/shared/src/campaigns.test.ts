import { describe, expect, it } from "vitest";
import { campaignBrief, funnelRates, normalizeRules, outcomeInsights, type Segment } from "./campaigns.js";

describe("pravila kampanje", () => {
  it("čisti unos iz forme", () => {
    const r = normalizeRules({ countries: "ch, de,xyz, CH", leadTypes: ["tender", "bogus"], keywords: "React Native\n  fintech ,a", minScore: "150" });
    expect(r).toEqual({ countries: ["CH", "DE"], leadTypes: ["tender"], categories: [], keywords: ["react native", "fintech"], minScore: 100 });
    expect(normalizeRules(null).minScore).toBe(60);
  });
  it("kratak opis za agente", () => {
    expect(campaignBrief({ name: "Swiss fintech", offer: "A React Native team\nfor 6 months", rules: normalizeRules({ countries: ["CH"], minScore: 70 }) })).toBe("“Swiss fintech” — target: countries CH; score 70+. Offer: A React Native team for 6 months");
  });
});

describe("učenje iz ishoda", () => {
  const seg = (dimension: Segment["dimension"], value: string, contacted: number, replied: number, won = 0): Segment => ({ dimension, value, contacted, replied, meetings: 0, won });
  it("mali uzorak se ne tumači", () => {
    const r = outcomeInsights([seg("country", "CH", 4, 2)]);
    expect(r.insights).toHaveLength(1);
    expect(r.insights[0]!.kind).toBe("thin");
  });
  it("nalazi šta radi i šta ne, uz prosek", () => {
    const r = outcomeInsights([seg("country", "CH", 10, 5, 1), seg("country", "DE", 20, 1), seg("country", "US", 12, 0), seg("type", "tender", 3, 3), seg("type", "project", 30, 6)]);
    expect(r.overall).toEqual({ contacted: 42, replied: 6, rate: 14 });
    expect(r.insights.map((i) => `${i.kind}:${i.value}`)).toEqual(["works:CH", "weak:US"]);
    expect(r.insights[0]!.text).toContain("5 of 10 replied (50%, average 14%), 1 won");
  });
  it("stope levka", () => {
    expect(funnelRates({ matched: 100, fresh: 80, contacted: 20, replied: 5, positive: 2, meetings: 2, won: 1, lost: 3 })).toEqual({ reply: 25, meeting: 10, win: 5 });
  });
});
