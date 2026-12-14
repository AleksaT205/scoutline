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
    expect(r[0]!.text).toBe("Since yesterday we have 5 leads. The best one is from Zühlke, with a score of 88. I found contacts for 2 leads.");
    expect(r[0]!.links[0]!.href).toBe("#/?lead=l1");
    expect(r[1]!.needsYou).toMatch(/contacts/);
    expect(r[2]!.text).toMatch(/^2 messages are waiting for your approval\./);
    expect(r[3]!.text).toMatch(/1 unhandled reply, 1 of them interested/);
    expect(r[5]!.text).toBe("21 projects are active. 1 task was finished yesterday. Nothing is overdue.");
  });

  it("srpski padeži (1 / 2–4 / 5+ i 11–14)", () => {
    const r = standupReports(facts, "sr");
    expect(r[0]!.text).toMatch(/^Od juče imamo 5 leadova\./);
    expect(r[0]!.name).toBe("Scout");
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

import { agentSsml, handoffLine, routeMeetingMessage, speechText } from "./agents.js";

describe("sastanak uživo", () => {
  it("poruka ide agentu po imenu, pa po temi, a kratak odgovor onome ko je pitao", () => {
    expect(routeMeetingMessage("Proverivaču, koliko ih ima iz Švajcarske?", "scout")).toBe("qualifier");
    expect(routeMeetingMessage("Vođo, šta kasni?", "scout")).toBe("pm");
    expect(routeMeetingMessage("Može, uradi to", "qualifier")).toBe("qualifier");
    expect(routeMeetingMessage("Hajde da napišemo poruku za onu firmu iz Ciriha što traži React tim", "scout")).toBe("writer");
    expect(routeMeetingMessage("Koji projekti kasne ove nedelje i ko radi na njima sada?", "scout")).toBe("pm");
    expect(routeMeetingMessage("Pišče, napiši", "scout", ["scout", "pm"])).toBe("scout");
    expect(routeMeetingMessage("Dobro, a ima li nešto iz Švajcarske što nije tender za nas?", "qualifier")).toBe("qualifier"); // nastavak razgovora
    expect(routeMeetingMessage("Nađi mi firme iz Ciriha koje traže React programere", null)).toBe("scout"); // pauziran agent ne dobija reč
  });
  it("prepoznaje engleska imena kako ih zapiše prepoznavanje govora na srpskom", () => {
    expect(routeMeetingMessage("Skaute, koji su najbolji leadovi danas?", "pm")).toBe("scout");
    expect(routeMeetingMessage("Скауте, шта има ново?", "pm")).toBe("scout"); // ćirilica iz prepoznavanja govora
    expect(routeMeetingMessage("Pitanje za skauta: ima li nešto iz Nemačke?", "writer")).toBe("scout");
    expect(routeMeetingMessage("Tragač, šta ima?", "pm")).toBe("scout"); // č na kraju reči
    expect(routeMeetingMessage("Kvalifajer, proveri ovo", "scout")).toBe("qualifier");
    expect(routeMeetingMessage("Rajteru, napiši poruku", "scout")).toBe("writer");
    expect(routeMeetingMessage("Inboks, ima li odgovora?", "scout")).toBe("inbox");
    expect(routeMeetingMessage("Projekt lid, šta kasni?", "scout")).toBe("pm");
    expect(routeMeetingMessage("Skaute, reci rajteru da napiše poruku", "pm")).toBe("scout"); // prvi pomenut
    expect(routeMeetingMessage("Jesi li pisao onoj firmi juče i šta su rekli na to?", "inbox")).toBe("inbox"); // „pisao“ nije Pisac
  });
  it("pitanje o leadovima ne ostaje kod agenta koji ne ume da ih pretražuje", () => {
    expect(routeMeetingMessage("Koji su najbolji leadovi iz Nemačke koje imamo ove nedelje?", "pm")).toBe("scout");
    expect(routeMeetingMessage("Koji su najbolji leadovi iz Nemačke koje imamo ove nedelje?", "qualifier")).toBe("qualifier");
  });
  it("predaja reči i SSML sa srpskim glasom", () => {
    const r = standupReports(facts, "sr");
    expect(handoffLine(r[1], "sr")).toBe("Qualifier, ti nastavljaš.");
    expect(handoffLine(undefined, "en")).toBe("That's all from me.");
    const ssml = agentSsml("scout", "Imamo 5 leadova & <b>jedan</b> jak: https://x.rs/a", "sr");
    expect(ssml).toContain("name='sr-Latn-RS-NicholasNeural'");
    expect(ssml).toContain("xml:lang='sr-Latn-RS'");
    expect(ssml).toContain("Imamo 5 lidova &amp; &lt;b&gt;jedan&lt;/b&gt; jak:");
    expect(speechText("986 leadova sa ocenom 70+ još nema kontakt. Qualifier, ti nastavljaš.", "sr")).toBe("986 lidova sa ocenom 70 i više još nema kontakt. Proverivaču, ti nastavljaš.");
    expect(speechText("5 taskova kasni. Pogledaj Outreach i novi email za Project lead.", "sr")).toBe("5 zadataka kasni. Pogledaj porukama i novi imejl za vođa projekata.");
    expect(speechText("5 leads scoring 70+", "en")).toBe("5 leads scoring 70+");
    expect(standupReports(facts, "sr")[0]!.text).toBe("Od juče imamo 5 leadova. Najbolji je iz firme Zühlke, sa ocenom 88. Za 2 leada sam našao kontakte.");
    expect(ssml).not.toContain("https://");
  });
});

import { cyrToLat, latToCyr } from "./agents.js";

describe("ćirilica za izgovor", () => {
  it("preslovljava digrafe, kvačice i velika slova", () => {
    expect(latToCyr("Od juče imamo 5 lidova. Proverivaču, ti nastavljaš.")).toBe("Од јуче имамо 5 лидова. Проверивачу, ти настављаш.");
    expect(latToCyr("Njegoš, Ljubljana, džem, Đorđe, šuma, žaba, ćup")).toBe("Његош, Љубљана, џем, Ђорђе, шума, жаба, ћуп");
    expect(latToCyr("Zühlke i Riksarkivet")).toBe("Зихлке и Риксаркивет");
    expect(cyrToLat("Ајде, нађи ми најбоље лидове. Љубав, Његош, џем, Ђорђе.")).toBe("Ajde, nađi mi najbolje lidove. Ljubav, Njegoš, džem, Đorđe.");
  });
});
