import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { speakAs, speechChunks, stopSpeaking } from "./speech";

describe("speech chunks", () => {
  it("keeps whole sentences and joins short ones up to the limit", () => {
    expect(speechChunks("Hi. I found 12 leads. Two need you.")).toEqual(["Hi. I found 12 leads. Two need you."]);
    const long = `${"Word ".repeat(30).trim()}. ${"Next ".repeat(30).trim()}.`;
    const parts = speechChunks(long, 220);
    expect(parts.length).toBe(2);
    expect(parts.every((p) => p.length <= 220)).toBe(true);
  });
  it("cuts a very long sentence at a comma or space, never mid-word", () => {
    const s = `${"alpha, beta gamma ".repeat(30)}end`;
    const parts = speechChunks(s, 100);
    expect(parts.every((p) => p.length <= 100)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(s.replace(/\s+/g, " ").trim());
  });
});

/** Lažni speechSynthesis: svaki izgovor završi odmah, osim onih koje test obori. */
function fakeSynth(failFirst: Set<string>) {
  const spoken: string[] = [];
  const synth = {
    speaking: false,
    pending: false,
    cancel: vi.fn(),
    getVoices: () => [],
    addEventListener: vi.fn(),
    speak(u: { text: string; onend?: () => void; onerror?: (e: { error: string }) => void }) {
      spoken.push(u.text);
      setTimeout(() => {
        if (failFirst.has(u.text)) {
          failFirst.delete(u.text);
          u.onerror?.({ error: "synthesis-failed" });
        } else u.onend?.();
      }, 5);
    },
  };
  return { synth, spoken };
}

describe("speakAs", () => {
  beforeEach(() => {
    class U {
      text: string;
      voice = null;
      lang = "";
      pitch = 1;
      rate = 1;
      onend?: () => void;
      onerror?: (e: { error: string }) => void;
      constructor(t: string) {
        this.text = t;
      }
    }
    vi.stubGlobal("SpeechSynthesisUtterance", U);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("speaks part by part and retries a part that failed once", async () => {
    const text = `${"First part of the report goes here ".repeat(5).trim()}. ${"Second part follows with more ".repeat(6).trim()}.`;
    const [a, b] = speechChunks(text);
    const { synth, spoken } = fakeSynth(new Set([b!]));
    vi.stubGlobal("speechSynthesis", synth);
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    await speakAs("scout", text, "en");
    expect(spoken).toEqual([a, b, b]);
  });
  it("stops when the user interrupts", async () => {
    const { synth, spoken } = fakeSynth(new Set());
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    const p = speakAs("scout", "One sentence here. ".repeat(40), "en");
    stopSpeaking();
    await p;
    expect(spoken.length).toBeLessThanOrEqual(1);
  });
});
