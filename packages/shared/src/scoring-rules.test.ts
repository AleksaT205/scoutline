import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING_RULES, applyScoringRules, normalizeScoringRules, rulesSummary, type RuleLead } from "./scoring-rules";
import { buildOutcomeBoost, type OutcomeRow } from "./outcome-boost";

const lead = (over: Partial<RuleLead> = {}): RuleLead => ({ title: "React developer for a booking app", body: "Node.js API, TypeScript.", country: "DE", category: "fullstack_app", engagement: "freelance", leadType: "project", budgetEur: 5000, ...over });
const rules = (over: Partial<ReturnType<typeof normalizeScoringRules>> = {}) => ({ ...DEFAULT_SCORING_RULES, ...over });

describe("pravila ocenjivanja (Faza 23)", () => {
  it("podrazumevana pravila ne menjaju ocenu ni za jednu vrstu leada", () => {
    for (const l of [lead(), lead({ engagement: "team", leadType: "tender" }), lead({ engagement: "employment", leadType: "hiring_signal" }), lead({ engagement: null, leadType: "intent", country: null })])
      for (const base of [0, 18, 30, 55, 91]) {
        const max = l.engagement === "employment" ? Math.min(base, 30) : base; // stalni posao je već ograničen na 30
        expect(applyScoringRules(max, l, DEFAULT_SCORING_RULES)).toEqual({ score: max, reasons: [] });
      }
  });
  it("države: ciljna +8, van liste −15, isključena 0", () => {
    expect(applyScoringRules(60, lead(), rules({ targetCountries: ["DE"] }))).toEqual({ score: 68, reasons: ["+8 target country (DE)"] });
    expect(applyScoringRules(60, lead({ country: "US" }), rules({ allowedCountries: ["DE", "AT", "CH"] })).score).toBe(45);
    expect(applyScoringRules(90, lead({ country: "RU" }), rules({ excludedCountries: ["RU"] }))).toEqual({ score: 0, reasons: ["Excluded country (RU)"] });
    expect(applyScoringRules(60, lead({ country: null }), rules({ allowedCountries: ["DE"] })).score).toBe(60); // država nepoznata: bez promene
  });
  it("budžet: ispod najmanjeg −10, a nenaveden budžet se ne kažnjava", () => {
    expect(applyScoringRules(60, lead({ budgetEur: 300 }), rules({ minBudgetFreelance: 500 })).score).toBe(50);
    expect(applyScoringRules(60, lead({ budgetEur: null }), rules({ minBudgetFreelance: 500 })).score).toBe(60);
    expect(applyScoringRules(60, lead({ engagement: "team", budgetEur: 8000 }), rules({ minBudgetTeam: 10000, minBudgetFreelance: 500 })).score).toBe(50);
  });
  it("tehnologije: naša +3 po pominjanju (do 10), tuđa −15 u naslovu / −8 u tekstu, cele reči", () => {
    expect(applyScoringRules(60, lead(), rules({ techWeDo: ["React", "Node.js", "TypeScript", "Go"] }))).toEqual({ score: 69, reasons: ["+9 our stack: React, Node.js, TypeScript"] });
    expect(applyScoringRules(60, lead({ title: "SAP ABAP developer" }), rules({ techWeAvoid: ["SAP"] })).score).toBe(45);
    expect(applyScoringRules(60, lead({ body: "Integration with Salesforce." }), rules({ techWeAvoid: ["Salesforce"] })).score).toBe(52);
    expect(applyScoringRules(60, lead({ title: "Backend developer", body: "Reactive streams" }), rules({ techWeDo: ["React"] })).score).toBe(60);
  });
  it("vrsta posla, stop-izraz, jezik i ono što ne tražimo", () => {
    expect(applyScoringRules(60, lead({ category: "mobile" }), rules({ categories: ["fullstack_app", "web_frontend"] })).score).toBe(50);
    expect(applyScoringRules(80, lead({ body: "Applicants must hold a security clearance." }), rules({ stopPhrases: ["security clearance"] }))).toEqual({ score: 10, reasons: ["Stop phrase: “security clearance”"] });
    expect(applyScoringRules(60, lead({ body: "Fluent Dutch is required." }), rules({ languages: ["en", "de", "sr"] })).reasons).toEqual(["−15 asks for fluent Dutch"]);
    expect(applyScoringRules(60, lead({ body: "Deutsch verhandlungssicher" }), rules({ languages: ["en", "de"] })).score).toBe(60);
    expect(applyScoringRules(70, lead(), rules({ wanted: { team: true, freelance: false, employment: false } }))).toEqual({ score: 30, reasons: ["Not what we look for (freelance)"] });
    // Oglas za posao (30) sa našim stekom ostaje 30 — bez razloga „+9“ koji ne bi ništa promenio
    expect(applyScoringRules(30, lead({ engagement: "employment", leadType: "hiring_signal" }), rules({ techWeDo: ["React", "Node.js", "TypeScript"] }))).toEqual({ score: 30, reasons: [] });
  });
  it("normalizacija odbacuje loše vrednosti, a opis za AI je kratak", () => {
    const n = normalizeScoringRules({ targetCountries: ["de", "XX1", "de"], techWeDo: [" React ", ""], categories: ["mobile", "nope"], languages: ["EN", "zz"], minBudgetTeam: "abc", wanted: { freelance: false } });
    expect(n.targetCountries).toEqual(["DE"]);
    expect(n.techWeDo).toEqual(["React"]);
    expect(n.categories).toEqual(["mobile"]);
    expect(n.languages).toEqual(["en"]);
    expect(n.minBudgetTeam).toBe(0);
    expect(n.wanted).toEqual({ team: true, freelance: false, employment: false });
    expect(rulesSummary(DEFAULT_SCORING_RULES)).toBe("");
    expect(rulesSummary({ ...n, techWeAvoid: ["SAP"] })).toContain("do NOT do (score these low): SAP");
  });
  it("učenje iz ishoda: plus za segment koji prolazi, a isključeno učenje vraća ocenu iz pravila", () => {
    const r = (over: Partial<OutcomeRow>): OutcomeRow => ({ country: "DE", category: "fullstack_app", source: "himalayas", workFor: "freelance", budgetEur: 5000, value: 0, ...over });
    const boost = buildOutcomeBoost([...Array.from({ length: 30 }, () => r({ country: "CH", value: 1 })), ...Array.from({ length: 30 }, () => r({ country: "US", value: -1 }))]);
    const ch = lead({ country: "CH" });
    const on = applyScoringRules(60, ch, DEFAULT_SCORING_RULES, boost);
    expect(on.score).toBeGreaterThan(60);
    expect(on.reasons[0]).toMatch(/learned: CH does better than average/);
    expect(applyScoringRules(60, ch, { ...DEFAULT_SCORING_RULES, learning: false }, boost)).toEqual({ score: 60, reasons: [] });
  });
});
