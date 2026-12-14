import { describe, expect, it } from "vitest";
import { buildOutcomeBoost, learnedBoost, outcomeValue, type OutcomeRow } from "./outcome-boost";

const row = (over: Partial<OutcomeRow> = {}): OutcomeRow => ({ country: "DE", category: "fullstack_app", source: "ted", workFor: "team", budgetEur: 50_000, value: 0, ...over });
const many = (k: number, over: Partial<OutcomeRow>) => Array.from({ length: k }, () => row(over));

describe("učenje iz ishoda (Faza 26)", () => {
  it("najjači signal leada", () => {
    expect(outcomeValue([])).toBeNull();
    expect(outcomeValue(["replied", "lost"])).toBe(0.5);
    expect(outcomeValue(["replied", "won"])).toBe(1);
    expect(outcomeValue(["saved_pick", "dismissed"])).toBe(-1);
  });
  it("ispod 15 ishoda u segmentu nema nikakve promene", () => {
    const b = buildOutcomeBoost([...many(14, { country: "CH", value: 1 }), ...many(14, { country: "US", value: -1 })]);
    expect(b.segments.filter((s) => s.dimension === "country")).toEqual([]);
    expect(learnedBoost(b, row({ country: "CH", source: "x", category: "y", workFor: "freelance", budgetEur: null })).points).toBe(0);
  });
  it("dobar segment dobija plus, loš minus, sa razlogom", () => {
    const rows = [...many(30, { country: "CH", source: "simap", value: 1 }), ...many(30, { country: "US", source: "sam", value: -1 }), ...many(30, { country: "DE", source: "ted", value: 0 })];
    const b = buildOutcomeBoost(rows);
    const ch = b.segments.find((s) => s.dimension === "country" && s.value === "CH")!;
    const us = b.segments.find((s) => s.dimension === "country" && s.value === "US")!;
    expect(ch.boost).toBeGreaterThan(0);
    expect(us.boost).toBeLessThan(0);
    const up = learnedBoost(b, row({ country: "CH", source: "other", category: "x", budgetEur: null, workFor: "freelance" }));
    expect(up.points).toBe(ch.boost);
    expect(up.reasons[0]).toMatch(/^\+\d+ learned: CH does better than average \(30 outcomes\)$/);
  });
  it("nikad više od ±10 ukupno, ma koliko segmenata se poklopi", () => {
    const rows = [...many(200, { value: 1, country: "CH", source: "simap", category: "mobile", workFor: "freelance", budgetEur: 500 }), ...many(200, { value: -1, country: "US", source: "sam", category: "other_dev", workFor: "team", budgetEur: 90_000 })];
    const b = buildOutcomeBoost(rows);
    expect(b.segments.every((s) => Math.abs(s.boost) <= 6)).toBe(true);
    const best = learnedBoost(b, row({ country: "CH", source: "simap", category: "mobile", workFor: "freelance", budgetEur: 500 }));
    const worst = learnedBoost(b, row({ country: "US", source: "sam", category: "other_dev", workFor: "team", budgetEur: 90_000 }));
    expect(best.points).toBe(10);
    expect(worst.points).toBe(-10);
  });
});
