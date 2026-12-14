import { describe, expect, it } from "vitest";
import { belgradeDay, choosePicks, type PickCandidate } from "./scout-picks";

const NOW = Date.parse("2026-12-15T07:00:00Z");
const day = (n: number) => new Date(NOW + n * 86_400_000);
let n = 0;
const c = (over: Partial<PickCandidate> = {}): PickCandidate => ({ id: `l${++n}`, company: `Co ${n}`, score: 70, type: "project", status: "new", budgetEur: null, postedAt: day(-1), createdAt: day(-1), deadline: null, workFor: "team", ...over });

describe("Scout-ov dnevni izbor", () => {
  it("pet najboljih, bar jedan freelance i bar jedan posao za firmu", () => {
    const list = [...Array.from({ length: 8 }, (_, k) => c({ score: 90 - k })), c({ score: 60, workFor: "freelance" }), c({ score: 55, workFor: "freelance" })];
    const picks = choosePicks(list, { now: NOW, size: 5 });
    expect(picks).toHaveLength(5);
    expect(picks.filter((p) => p.lead.workFor === "freelance")).toHaveLength(1);
    expect(picks.filter((p) => p.lead.workFor === "team")).toHaveLength(4);
    expect(picks[0]!.lead.score).toBe(90);
  });
  it("bez stalnih poslova, bez isteklih rokova, bez isključenih (nedavno izabranih ili odbačenih)", () => {
    const job = c({ score: 99, workFor: "employment", type: "hiring_signal" });
    const late = c({ score: 98, type: "tender", deadline: day(-1) });
    const seen = c({ score: 97 });
    const ok = c({ score: 50, workFor: "freelance" });
    const picks = choosePicks([job, late, seen, ok], { now: NOW, exclude: new Set([seen.id]) });
    expect(picks.map((p) => p.lead.id)).toEqual([ok.id]);
  });
  it("jedna firma najviše jednom", () => {
    const picks = choosePicks([c({ company: "Acme", score: 90 }), c({ company: "acme", score: 89 }), c({ company: "Other", score: 50 })], { now: NOW });
    expect(picks.map((p) => p.lead.company)).toEqual(["Acme", "Other"]);
  });
  it("dan i sat po Beogradu", () => {
    expect(belgradeDay(new Date("2026-12-15T05:30:00Z"))).toEqual({ day: "2026-12-15", hour: 6 });
    expect(belgradeDay(new Date("2026-12-14T23:30:00Z"))).toEqual({ day: "2026-12-15", hour: 0 });
  });
});
