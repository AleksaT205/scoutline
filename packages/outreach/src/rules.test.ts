import { describe, expect, it } from "vitest";
import { canSendNow, classifyReply, composeBody, consentWarning, followUpSubject, freshText, isOptedOut, startOfDay } from "./rules.js";

const reply = (text: string, extra: Partial<{ from: string; subject: string; headers: Record<string, string> }> = {}) =>
  classifyReply({ from: extra.from ?? "ana@firma.ch", subject: extra.subject ?? "Re: Your app", text, headers: extra.headers });

describe("razvrstavanje odgovora", () => {
  it("prepoznaje zainteresovane, kasnije, ne i pogrešnu osobu (EN/DE/SR)", () => {
    expect(reply("Sounds good — let's schedule a call next week.")).toBe("interested");
    expect(reply("Gerne, schicken Sie uns einen Terminvorschlag.")).toBe("interested");
    expect(reply("Not right now, maybe reach out in Q3.")).toBe("later");
    expect(reply("Kein Bedarf, danke.")).toBe("not_interested");
    expect(reply("I'm no longer with the company, please contact Marko.")).toBe("wrong_person");
    expect(reply("Nismo zainteresovani.")).toBe("not_interested");
  });

  it("odjava ima prednost i važi i na nemačkom i srpskom", () => {
    expect(reply("Please remove me from your list.")).toBe("unsubscribe");
    expect(reply("Bitte keine weiteren E-Mails.")).toBe("unsubscribe");
    expect(reply("Ne šaljite nam više poruke.")).toBe("unsubscribe");
    expect(reply("No thanks")).toBe("unsubscribe");
  });

  it("odbijena poruka i automatski odgovor", () => {
    expect(reply("…", { from: "mailer-daemon@googlemail.com", subject: "Delivery Status Notification (Failure)" })).toBe("bounce");
    expect(reply("I am out of the office until Monday.", { headers: { "Auto-Submitted": "auto-replied" } })).toBe("auto_reply");
    expect(reply("Ich bin im Urlaub", { subject: "Abwesenheitsnotiz" })).toBe("auto_reply");
  });

  it("citirana prethodna poruka se ne računa", () => {
    const text = "Thanks!\n\nOn Mon, 14 Dec 2026 Ana wrote:\n> If you'd rather not hear from us, reply no thanks";
    expect(freshText(text)).toBe("Thanks!");
    expect(reply(text)).toBe("other");
  });
});

describe("pravila slanja", () => {
  // 15. 12. 2026. je utorak
  const at = (iso: string) => new Date(iso);
  it("samo radnim danom u radno vreme, uz razmak i dnevni limit", () => {
    expect(canSendNow(at("2026-12-15T09:00:00Z"), { lastSentAt: null, sentToday: 0, dailyLimit: 20 })).toBe(true);
    expect(canSendNow(at("2026-12-15T18:30:00Z"), { lastSentAt: null, sentToday: 0, dailyLimit: 20 })).toBe(false); // 19:30 u Beogradu
    expect(canSendNow(at("2026-12-19T10:00:00Z"), { lastSentAt: null, sentToday: 0, dailyLimit: 20 })).toBe(false); // subota
    expect(canSendNow(at("2026-12-15T09:00:00Z"), { lastSentAt: null, sentToday: 20, dailyLimit: 20 })).toBe(false);
    expect(canSendNow(at("2026-12-15T09:00:00Z"), { lastSentAt: at("2026-12-15T08:59:00Z"), sentToday: 1, dailyLimit: 20 })).toBe(false);
  });
  it("početak dana po Beogradu", () => {
    expect(startOfDay(at("2026-12-15T09:00:00Z")).toISOString()).toBe("2026-12-14T23:00:00.000Z");
  });
});

describe("ostalo", () => {
  it("upozorenje o pristanku za Nemačku i Austriju", () => {
    expect(consentWarning("DE")).toMatch(/UWG/);
    expect(consentWarning("at")).toMatch(/TKG/);
    expect(consentWarning("CH")).toBeNull();
  });
  it("opt-out po adresi ili domenu", () => {
    expect(isOptedOut("Ana@Firma.ch", ["ana@firma.ch"])).toBe(true);
    expect(isOptedOut("marko@firma.ch", ["@firma.ch"])).toBe(true);
    expect(isOptedOut("marko@druga.ch", ["@firma.ch"])).toBe(false);
  });
  it("podsetnik u istom razgovoru i red za odjavu", () => {
    expect(followUpSubject("Your mobile app")).toBe("Re: Your mobile app");
    expect(followUpSubject("Re: Your mobile app")).toBe("Re: Your mobile app");
    expect(composeBody("Hi Ana,\n\nShort note.", "Aleksa\nAcme Studio", "en")).toMatch(/Acme Studio\n\nIf you'd rather not hear from us/);
  });
});
