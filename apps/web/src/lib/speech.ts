/**
 * Glas pregledača za agente (bez ključa i servera). Microsoft Edge ima ugrađene prirodne („Natural“) glasove, i za
 * srpski (Nicholas, Sophie) — njih biramo prve. U ostalim pregledačima ostaje osnovni glas sistema.
 */
export type SpeechLang = "en" | "sr";

const MALE = /nicholas|ryan|thomas|guy|andrew|brian|christopher|eric|roger|steffan|william|liam|connor|srecko|goran/i;
const FEMALE = /sophie|sonia|libby|jenny|aria|emma|ava|michelle|maisie|ana|clara|natasha|gabrijela|vesna/i;
/** Koji agent ima koji pol glasa i koji po redu glas uzima (da se glasovi razlikuju). */
const SLOT: Record<string, ["m" | "f", number]> = { scout: ["m", 0], qualifier: ["f", 0], writer: ["m", 1], inbox: ["f", 1], meetings: ["f", 2], pm: ["m", 2] };
/** Kad postoje samo dva glasa (srpski), agenti se razlikuju i visinom i brzinom. */
const TUNE: Record<string, [pitch: number, rate: number]> = { scout: [1, 1.04], qualifier: [1, 1.03], writer: [0.9, 1], inbox: [1.1, 1.06], meetings: [0.92, 1], pm: [1.08, 0.98] };

let cache: SpeechSynthesisVoice[] = [];
/** Glasovi se u nekim pregledačima učitavaju sa zakašnjenjem. */
export function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  if (!synth) return Promise.resolve([]);
  const now = synth.getVoices();
  if (now.length) return Promise.resolve((cache = now));
  return new Promise((resolve) => {
    const done = () => resolve((cache = synth.getVoices()));
    synth.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1500);
  });
}

const forLang = (voices: SpeechSynthesisVoice[], lang: SpeechLang) => {
  const want = lang === "sr" ? ["sr"] : ["en-gb", "en-us", "en"];
  for (const w of want) {
    const hit = voices.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith(w));
    if (hit.length) return hit;
  }
  // Srpski ne postoji: hrvatski ili bosanski su najbliži
  return lang === "sr" ? voices.filter((v) => /^(hr|bs)/i.test(v.lang)) : [];
};
const natural = (v: SpeechSynthesisVoice) => /natural|neural|online/i.test(v.name);

/** Da li ovaj pregledač ima prirodan glas za jezik (Edge), osnovni, ili nijedan. */
export function voiceQuality(lang: SpeechLang): "natural" | "basic" | "none" {
  const list = forLang(cache, lang);
  return !list.length ? "none" : list.some(natural) ? "natural" : "basic";
}

function pick(agentId: string, lang: SpeechLang): SpeechSynthesisVoice | null {
  let list = forLang(cache, lang);
  if (!list.length) return null;
  if (list.some(natural)) list = list.filter(natural);
  const [gender, n] = SLOT[agentId] ?? ["m", 0];
  const same = list.filter((v) => (gender === "m" ? MALE : FEMALE).test(v.name));
  const pool = same.length ? same : list;
  return pool[n % pool.length] ?? null;
}

/** Agent izgovara tekst glasom pregledača; završava se kad izgovori (ili odmah, ako glasa nema). */
export async function speakAs(agentId: string, text: string, lang: SpeechLang): Promise<void> {
  const synth = window.speechSynthesis;
  if (!synth) return;
  if (!cache.length) await loadVoices();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    const v = pick(agentId, lang);
    u.voice = v;
    u.lang = v?.lang ?? (lang === "sr" ? "sr-RS" : "en-GB");
    const [pitch, rate] = TUNE[agentId] ?? [1, 1];
    u.pitch = pitch;
    u.rate = rate;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    synth.cancel();
    synth.speak(u);
  });
}
