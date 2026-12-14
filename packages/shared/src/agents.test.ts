import { describe, expect, it } from "vitest";
import { TEAM_AGENTS, standupReports, type StandupFacts } from "./agents.js";

const facts: StandupFacts = {
  scout: { newLeads: 5, top: [{ id: "l1", title: "React Native app", company: "Zühlke", score: 88 }], contactsFound: 2 },
  qualifier: { strongWithoutContacts: 3, staleContacted: 1 },
  writer: { draftsWaiting: 2, strongWithoutEmail: 0 },
  inbox: { unhandled: 1, interested: 1, latest: { from: "ana@firma.ch", cls: "interested", leadTitle: "React Native app" } },
  meetings: { lastWeek: 0, dueFollowUps: 2, overdueFollowUps: 0 },
  pm: { activeProjects: 21, overdueTasks: 0, doneYesterday: 1 },
};

describe("jutarnji sastanak", () => {
  it("svaki agent se javlja, redom", () => {
    const r = standupReports(facts, "en");
    expect(r.map((x) => x.agentId)).toEqual(TEAM_AGENTS.map((a) => a.id));
  });

  it("engleski tekst iz brojeva", () => {
    const r = standupReports(facts, "en");
    expect(r[0]!.text).toBe('Since yesterday we have 5 leads. The best one is Zühlke, "React Native app" with a score of 88. I found contacts for 2 leads.');
    expect(r[0]!.links[0]!.href).toBe("#/?lead=l1");
    expect(r[1]!.needsYou).toMatch(/contacts/);
    expect(r[2]!.text).toMatch(/^2 messages are waiting for your approval\./);
    expect(r[3]!.text).toMatch(/1 unhandled reply, 1 of them interested/);
    expect(r[5]!.text).toBe("21 projects are active. 1 task was finished yesterday. Nothing is overdue.");
  });

  it("srpski padeži (1 / 2–4 / 5+ i 11–14)", () => {
    const r = standupReports(facts, "sr");
    expect(r[0]!.text).toMatch(/^Od juče imamo 5 leadova\./);
    expect(r[0]!.name).toBe("Tragač");
    expect(r[1]!.text).toMatch(/^3 leada sa ocenom 70\+/);
    expect(r[2]!.text).toMatch(/^2 poruke čekaju tvoje odobrenje\./);
    expect(r[4]!.text).toMatch(/Danas je na redu 2 podsetnika\./);
    expect(r[5]!.text).toMatch(/^Aktivan je 21 projekat\./);
    expect(standupReports({ ...facts, pm: { ...facts.pm, activeProjects: 3 } }, "sr")[5]!.text).toMatch(/^Aktivna su 3 projekta\./);
    const many = standupReports({ ...facts, scout: { ...facts.scout, newLeads: 12, top: [] } }, "sr");
    expect(many[0]!.text).toMatch(/12 leadova/);
  });

  it("bez novosti — kratko i jasno", () => {
    const empty = standupReports(
      { scout: { newLeads: 0, top: [], contactsFound: 0 }, qualifier: { strongWithoutContacts: 0, staleContacted: 0 }, writer: { draftsWaiting: 0, strongWithoutEmail: 0 }, inbox: { unhandled: 0, interested: 0, latest: null }, meetings: { lastWeek: 0, dueFollowUps: 0, overdueFollowUps: 0 }, pm: { activeProjects: 0, overdueTasks: 0, doneYesterday: 0 } },
      "en",
    );
    expect(empty.every((r) => r.needsYou === null)).toBe(true);
    expect(empty[3]!.text).toBe("No new replies.");
  });
});
