import { describe, expect, it } from "vitest";
import { detectEngagement as d, isPeriodicPay, leadTypeFor, workForOf } from "./engagement";

describe("engagement: posao za firmu, freelance ili stalni posao", () => {
  it("stalni posao (engleski, nemački, francuski, srpski)", () => {
    // Primer iz Roadmap 5: oglas za stalni posao sa godišnjom platom
    expect(d({ title: "Full-Stack Engineer", body: "Job type: Full Time\nCategories: Full-Stack-Engineer\nDarkroom is building Shadow…", salaryText: "USD 130000–170000 / annual", source: "himalayas", leadType: "project" })).toBe("employment");
    expect(d({ title: "Senior DevOps Engineer", body: "The Company Serving the People… benefits, 401(k) and PTO.", salaryText: "USD 128000–165000 / annual", source: "himalayas" })).toBe("employment");
    expect(d({ title: "Senior React Entwickler (m/w/d)", body: "Wir bieten eine unbefristete Festanstellung in Vollzeit, 30 Tage Urlaub.", source: "arbeitnow", leadType: "hiring_signal" })).toBe("employment");
    expect(d({ title: "Développeur Full Stack", body: "Poste en CDI, télétravail partiel, mutuelle.", source: "wwr" })).toBe("employment");
    expect(d({ title: "PHP programer", body: "Nudimo stalni radni odnos, ugovor na neodređeno i privatno zdravstveno.", source: "helloworld" })).toBe("employment");
    // Agencija koja zapošljava kod sebe nije klijent koji traži agenciju
    expect(d({ title: "Senior Data & AI Consultant", body: "Job type: Full Time\nAt Trility Consulting, a digital agency, we've built a strong remote-work culture. Join our team.", source: "himalayas" })).toBe("employment");
  });
  it("freelance (platforme, satnica, ugovor)", () => {
    expect(d({ title: "WordPress AI Assistant Integration", body: "", salaryText: "$250–750 USD fixed", source: "freelancer" })).toBe("freelance");
    expect(d({ title: "Création d'un site web moderne", body: "Budget : 500 € à 1 000 €", source: "codeur" })).toBe("freelance");
    expect(d({ title: "Web Developer: WordPress & HubSpot", body: "Job type: Contractor\nSimpleTiger is hiring a part-time contract web developer.", salaryText: "USD 20–30 / hourly", source: "himalayas" })).toBe("freelance");
    expect(d({ title: "Cloud DevSecOps Engineer", body: "Remote: yes\nJob type: Experienced, freelance\nBei virtual7 …", source: "arbeitnow" })).toBe("freelance");
    expect(d({ title: "React developer — 3-month contract", body: "Remote, start ASAP.", source: "remoteok" })).toBe("freelance");
    expect(d({ title: "Backend developer", body: "Freelance Projekt, Stundensatz nach Vereinbarung, Projektbasis 6 Monate.", source: "arbeitnow" })).toBe("freelance");
  });
  it("posao za firmu (tender, traže agenciju ili tim)", () => {
    expect(d({ title: "Schulmanagement-Software", body: "", source: "simap", leadType: "tender" })).toBe("team");
    expect(d({ title: "MVP for a fintech startup", body: "We are looking for a development agency to build our MVP. Agencies welcome.", source: "hn" })).toBe("team");
    expect(d({ title: "Mobile app", body: "Seeking a dedicated team for nearshore development of our booking platform.", source: "wwr" })).toBe("team");
    expect(d({ title: "Nova web platforma", body: "Tražimo agenciju koja će izraditi platformu za rezervacije.", source: "email-inbox", leadType: "project" })).toBe("team");
    expect(d({ title: "Relaunch Website", body: "Wir suchen einen externen Dienstleister für den Relaunch unserer Webseite.", source: "email-inbox", leadType: "project" })).toBe("team");
    // Firma koja u oglasu za stalni posao opisuje sebe („nearshore“, „technology partner“) ne traži agenciju
    expect(d({ title: "Senior Engineer", body: "Job type: Full Time\nWe are a nearshore technology partner for global brands.", source: "himalayas" })).toBe("employment");
    expect(d({ title: "Forward Deployed Engineer", body: "Job type: Indefinite contract (unbefristeter Arbeitsvertrag), professional", source: "arbeitnow" })).toBe("employment");
    // „team player“ nije traženje tima
    expect(d({ title: "Frontend Engineer", body: "Job type: Full Time\nWe are looking for a team player.", source: "himalayas" })).toBe("employment");
  });
  it("vest o investiciji je nepoznata, a filter je svrstava uz firme", () => {
    expect(d({ title: "Acme raises $10M Series A", body: "", source: "tc-funding", leadType: "intent" })).toBe("unknown");
    expect(workForOf("unknown")).toBe("team");
    expect(workForOf(null, "hiring_signal")).toBe("employment");
  });
  it("tip leada prati vrstu angažmana, a plata i satnica nisu budžet", () => {
    expect(leadTypeFor("employment", "project")).toBe("hiring_signal");
    expect(leadTypeFor("freelance", "hiring_signal")).toBe("project");
    expect(leadTypeFor("employment", "tender")).toBe("tender");
    expect(isPeriodicPay("USD 128000–165000 / annual")).toBe(true);
    expect(isPeriodicPay("EUR 50–52 / hourly")).toBe(true);
    expect(isPeriodicPay("$25–50 USD per hour")).toBe(true);
    expect(isPeriodicPay("$250–750 USD fixed")).toBe(false);
  });
});
