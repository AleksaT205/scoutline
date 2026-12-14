import { describe, expect, it } from "vitest";
import { chunkTranscript, cleanTranscript, mergeResults, parseModelJson, quoteFound, rulesExtract, validateResult } from "./meetings.js";

const T = `Ana: We need the iOS app live by end of March, the board already approved it.
Marko: Budget is around 60k EUR for the first version.
Ana: Our worry is that offshore teams disappear after launch.
Marko: Next step: we'll send you a proposal by Friday.`;

describe("transkript", () => {
  it("čisti VTT", () => {
    const vtt = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\n<v Ana>Hello there</v>\n\n2\n00:00:04.000 --> 00:00:06.000\n<v Ana>Hello there</v>";
    expect(cleanTranscript(vtt)).toBe("Ana: Hello there");
  });
  it("deli dug tekst na kraju reda", () => {
    const text = Array.from({ length: 400 }, (_, i) => `Line ${i} with some words in it`).join("\n");
    const parts = chunkTranscript(text, 2000);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.join("")).toBe(text);
    expect(parts.every((p) => p.length <= 2000)).toBe(true);
  });
});

describe("izlaz modela", () => {
  it("prihvata JSON u ogradama i proverava citate", () => {
    const raw = parseModelJson(
      '```json\n{"summary":"Client wants an iOS app.","decisions":[{"text":"App goes live by March","quote":"live by end of March, the board already approved it"}],"nextSteps":[{"text":"Send proposal","owner":"us","due":"2026-12-18","quote":"we\'ll send you a proposal by Friday"},{"text":"Sign NDA","owner":"client","due":"tomorrow","quote":"they will sign the NDA tomorrow"}],"budget":{"text":"~€60k","quote":"Budget is around 60k EUR"},"sentiment":"positive"}\n```',
    )!;
    const r = validateResult(T, raw, "ai:test");
    expect(r.decisions[0]!.verified).toBe(true);
    expect(r.nextSteps[0]).toMatchObject({ owner: "us", due: "2026-12-18", verified: true });
    // izmišljen citat i datum koji nije datum
    expect(r.nextSteps[1]).toMatchObject({ verified: false, due: null });
    expect(r.budget?.verified).toBe(true);
    expect(r.timeline).toBeNull();
    expect(r.sentiment).toBe("positive");
  });
  it("odbija nevažeći JSON", () => {
    expect(parseModelJson("no json here")).toBeNull();
    expect(quoteFound(T, "short")).toBe(false);
  });
  it("spaja delove bez duplikata", () => {
    const a = validateResult(T, { summary: "A.", nextSteps: [{ text: "Send proposal", quote: "we'll send you a proposal by Friday" }] }, "ai:x");
    const b = validateResult(T, { summary: "B.", nextSteps: [{ text: "send proposal", quote: "we'll send you a proposal by Friday" }], sentiment: "neutral" }, "ai:x");
    const m = mergeResults([a, b]);
    expect(m.nextSteps).toHaveLength(1);
    expect(m.summary).toBe("A. B.");
  });
});

describe("rezerva bez AI-a", () => {
  it("izvlači sledeće korake, budžet i rok kao citate", () => {
    const r = rulesExtract(T);
    expect(r.nextSteps.map((s) => s.text)).toEqual(["Marko: Next step: we'll send you a proposal by Friday."]);
    expect(r.budget?.text).toMatch(/60k EUR/);
    expect(r.timeline?.text).toMatch(/end of March/);
  });
});
