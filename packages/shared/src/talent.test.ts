import { describe, expect, it } from "vitest";
import { matchTalent, parseSkills, rankTalent, skillPattern } from "./talent";

const person = (over: Partial<Parameters<typeof matchTalent>[0]> & { active?: boolean } = {}) => ({ skills: ["React", "Node.js", "TypeScript"], categories: ["fullstack_app"], availability: "available" as const, availableFrom: null, active: true, ...over });

describe("talent matching", () => {
  it("finds skills as whole words, with .js variants", () => {
    expect(skillPattern("Node.js")!.test("We use Node and Postgres")).toBe(true);
    expect(skillPattern("Next.js")!.test("Built with Next")).toBe(true);
    expect(skillPattern("Java")!.test("JavaScript developer")).toBe(false);
    expect(skillPattern("C#")!.test("C# and .NET backend")).toBe(true);
    expect(skillPattern("Go")!.test("Let's go live")).toBe(true); // kratke reči: korisnik bira veštine, ali bar su cele reči
  });
  it("scores skills, kind of work and availability, and explains why", () => {
    const m = matchTalent(person(), { title: "React developer for a booking app", body: "Node.js API, TypeScript", category: "fullstack_app" });
    expect(m.skills).toEqual(["React", "Node.js", "TypeScript"]);
    expect(m.score).toBeGreaterThanOrEqual(80);
    expect(m.reasons).toContain("Same kind of work");
    expect(m.reasons).toContain("Available now");
    const busy = matchTalent(person({ availability: "busy" }), { title: "React developer", body: "", category: "fullstack_app" });
    expect(busy.score).toBeLessThan(m.score);
    expect(matchTalent(person(), { title: "Accountant for a bakery", body: "Excel", category: "other_dev" }).score).toBeLessThanOrEqual(15);
  });
  it("ranks people and skips inactive or unrelated ones", () => {
    const people = [person({ skills: ["Flutter"], categories: ["mobile"] }), person(), person({ active: false })];
    const ranked = rankTalent(people, { title: "React + Node.js web app", category: "fullstack_app" });
    expect(ranked).toHaveLength(1);
    expect(ranked[0]!.person.skills).toContain("React");
  });
  it("parses a typed list of skills", () => {
    expect(parseSkills("React, node.js; React\n TypeScript , x")).toEqual(["React", "node.js", "TypeScript"]);
  });
});

describe("prijave (Faza 25)", () => {
  it("status prijave ide samo napred", async () => {
    const { candidateRank, CANDIDATE_STATUSES } = await import("./talent");
    expect(CANDIDATE_STATUSES.map(candidateRank)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(candidateRank("cv_ready")).toBeLessThan(candidateRank("sent"));
    expect(candidateRank("nepoznato")).toBe(0);
  });
});
