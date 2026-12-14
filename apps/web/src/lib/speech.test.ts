import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { availableVoiceStyles, loadVoices, speakAs, speechChunks, stopSpeaking } from "./speech";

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

describe("voice styles", () => {
  const voice = (name: string, lang: string) => ({ name, lang, default: false, localService: false, voiceURI: name }) as SpeechSynthesisVoice;
  const VOICES = [
    voice("Microsoft Никола Online (Natural) - Serbian (Cyrillic, Serbia)", "sr-RS"),
    voice("Microsoft Софија Online (Natural) - Serbian (Cyrillic, Serbia)", "sr-RS"),
    voice("Microsoft Goran Online (Natural) - Bosnian (Bosnia and Herzegovina)", "bs-BA"),
    voice("Microsoft Andrew Multilingual Online (Natural) - English (United States)", "en-US"),
    voice("Microsoft Ava Multilingual Online (Natural) - English (United States)", "en-US"),
  ];
  const run = async (style: string, agent: string) => {
    const said: Array<{ text: string; voice: string; pitch: number }> = [];
    class U {
      voice: SpeechSynthesisVoice | null = null;
      lang = "";
      pitch = 1;
      rate = 1;
      onend?: () => void;
      onerror?: () => void;
      constructor(public text: string) {}
    }
    vi.stubGlobal("SpeechSynthesisUtterance", U);
    const synth = { speaking: false, pending: false, cancel: vi.fn(), getVoices: () => VOICES, addEventListener: vi.fn(), speak: (u: U) => (said.push({ text: u.text, voice: u.voice?.name ?? "", pitch: u.pitch }), setTimeout(() => u.onend?.(), 1)) };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    localStorage.setItem("agentVoiceStyle", style);
    await loadVoices();
    await speakAs(agent, "Dobro jutro, imamo novog klijenta.", "sr");
    return said[0]!;
  };
  afterEach(() => (vi.unstubAllGlobals(), localStorage.clear()));

  it("classic: Serbian voices read Cyrillic", async () => {
    const s = await run("classic", "scout");
    expect(s.voice).toContain("Никола");
    expect(s.text).toMatch(/^Добро јутро/);
  });
  it("multilingual: each agent has their own voice, Latin text, natural pitch", async () => {
    const scout = await run("multi", "scout");
    const qualifier = await run("multi", "qualifier");
    expect(scout.voice).toContain("Andrew");
    expect(qualifier.voice).toContain("Ava");
    expect(scout.text).toMatch(/^Dobro jutro/);
    expect(scout.pitch).toBe(1);
  });
  it("regional: Bosnian and Croatian voices get Latin, Serbian ones Cyrillic", async () => {
    expect((await run("regional", "writer")).voice).toContain("Goran");
    expect((await run("regional", "writer")).text).toMatch(/^Dobro jutro/);
    expect((await run("regional", "scout")).text).toMatch(/^Добро јутро/);
    expect(availableVoiceStyles("sr")).toEqual(["classic", "multi", "regional"]);
    expect(availableVoiceStyles("en")).toEqual(["classic", "multi"]);
  });
});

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
