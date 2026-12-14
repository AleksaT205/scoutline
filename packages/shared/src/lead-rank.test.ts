import { describe, expect, it } from "vitest";
import { rankLeadNow, rankLeadsNow, type RankInput } from "./lead-rank";

const NOW = Date.parse("2026-12-14T12:00:00Z");
const days = (n: number) => new Date(NOW + n * 86_400_000);
const lead = (over: Partial<RankInput> & { company?: string } = {}): RankInput & { company?: string } => ({ score: 70, type: "project", status: "new", budgetEur: null, postedAt: days(-5), createdAt: days(-5), deadline: null, ...over });

describe("best leads right now", () => {
  it("a fresh lead with a budget beats an older one with the same score", () => {
    const fresh = rankLeadNow(lead({ postedAt: days(-0.5), budgetEur: 8000 }), NOW);
    const old = rankLeadNow(lead({ postedAt: days(-40) }), NOW);
    expect(fresh.points).toBeGreaterThan(old.points + 20);
    expect(fresh.reasons).toEqual(["posted today", "budget €8k"]);
    expect(old.reasons[0]).toBe("old: posted 40 days ago");
  });
  it("expired deadlines are dropped, tight ones pushed down, comfortable ones up", () => {
    expect(rankLeadNow(lead({ type: "tender", deadline: days(-1) }), NOW).expired).toBe(true);
    const tight = rankLeadNow(lead({ type: "tender", deadline: days(2) }), NOW);
    const good = rankLeadNow(lead({ type: "tender", deadline: days(14) }), NOW);
    expect(good.points - tight.points).toBeGreaterThanOrEqual(19);
    expect(tight.reasons).toContain("deadline in 2 days — too tight");
  });
  it("leads already in progress and job ads rank below new projects", () => {
    expect(rankLeadNow(lead({ status: "contacted" }), NOW).points).toBeLessThan(rankLeadNow(lead(), NOW).points);
    expect(rankLeadNow(lead({ type: "hiring_signal" }), NOW).reasons).toContain("job ad, weak signal");
  });
  it("ranks a list, skips expired and keeps at most two per company", () => {
    const list = [
      lead({ score: 90, company: "Acme", postedAt: days(-1) }),
      lead({ score: 89, company: "Acme", postedAt: days(-1) }),
      lead({ score: 88, company: "acme ", postedAt: days(-1) }),
      lead({ score: 95, company: "Late GmbH", deadline: days(-2) }),
      lead({ score: 75, company: "Fresh d.o.o.", postedAt: days(-0.2), budgetEur: 30_000, hasContacts: true }),
      lead({ score: 80, company: "Old Ltd", postedAt: days(-45) }),
    ];
    const top = rankLeadsNow(list, { now: NOW, limit: 4 });
    expect(top.map((x) => x.lead.company)).toEqual(["Acme", "Acme", "Fresh d.o.o.", "Old Ltd"]);
    expect(top[2]!.rank.reasons).toEqual(["posted today", "budget €30k", "contact found"]);
  });
});
