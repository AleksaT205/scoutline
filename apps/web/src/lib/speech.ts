/**
 * Glas pregledača za agente (bez ključa i servera). Microsoft Edge ima ugrađene prirodne („Natural“) glasove, i za
 * srpski (Nicholas, Sophie) — njih biramo prve. U ostalim pregledačima ostaje osnovni glas sistema.
 *
 * Pouzdanost: Chromium/Edge prekida duže izgovore posle ~15 s, a prirodni glasovi idu preko mreže pa ponekad jedna
 * rečenica ne uspe. Zato se tekst izgovara deo po deo (rečenice do ~220 znakova), deo koji pukne se ponovi jednom,
 * a čuvar vremena pušta dalje ako pregledač „zaboravi“ da javi kraj — sastanak nikad ne stane.
 */
import { latToCyr } from "@radar/shared";

export type SpeechLang = "en" | "sr";

const MALE = /nicholas|никола|ryan|thomas|guy|andrew|brian|christopher|eric|roger|steffan|william|liam|connor|sre[cć]ko|goran/i;
const FEMALE = /sophie|софија|sonia|libby|jenny|aria|emma|ava|michelle|maisie|ana|clara|natasha|gabrijela|vesna/i;
/** Koji agent ima koji pol glasa i koji po redu glas uzima (da se glasovi razlikuju). */
const SLOT: Record<string, ["m" | "f", number]> = { scout: ["m", 0], qualifier: ["f", 0], writer: ["m", 1], inbox: ["f", 1], meetings: ["f", 2], pm: ["m", 2] };
/** Kad postoje samo dva glasa (srpski), agenti se razlikuju i visinom i brzinom. */
const TUNE: Record<string, [pitch: number, rate: number]> = { scout: [1, 1.02], qualifier: [1, 1.02], writer: [0.94, 0.97], inbox: [1.06, 1.06], meetings: [0.95, 0.96], pm: [1.05, 1.08] };

/* ---------- Brzina (pamti se u pregledaču) ---------- */
export const VOICE_SPEEDS = [1, 1.15, 1.3] as const;
const SPEED_KEY = "agentVoiceSpeed";
export function getVoiceSpeed(): number {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return (VOICE_SPEEDS as readonly number[]).includes(v) ? v : 1.15;
  } catch {
    return 1.15;
  }
}
export function setVoiceSpeed(v: number) {
  try {
    localStorage.setItem(SPEED_KEY, String(v));
  } catch {
    /* privatni režim */
  }
}

/* ---------- Stil glasa (pamti se u pregledaču) ----------
 * classic  — glasovi jezika (srpski: Nikola i Sofija; agenti se razlikuju visinom i brzinom)
 * multi    — Edge-ovi višejezični glasovi (Andrew, Ava, Brian, Emma…): noviji, svaki agent svoj glas, sami prepoznaju
 *            jezik teksta i pravilno izgovaraju strana imena
 * regional — srpski + bosanski + hrvatski prirodni glasovi: šest različitih domaćih glasova (samo za srpski) */
export const VOICE_STYLES = ["classic", "multi", "regional"] as const;
export type VoiceStyle = (typeof VOICE_STYLES)[number];
const STYLE_KEY = "agentVoiceStyle";
export function getVoiceStyle(): VoiceStyle {
  try {
    const v = localStorage.getItem(STYLE_KEY) as VoiceStyle | null;
    return v && VOICE_STYLES.includes(v) ? v : "classic";
  } catch {
    return "classic";
  }
}
export function setVoiceStyle(v: VoiceStyle) {
  try {
    localStorage.setItem(STYLE_KEY, v);
  } catch {
    /* privatni režim */
  }
}
/** Koji glas dobija koji agent u stilovima sa više glasova (po imenu glasa u Edge-u). */
const CAST: Record<Exclude<VoiceStyle, "classic">, Record<string, RegExp>> = {
  multi: { scout: /andrew\s?multilingual/i, qualifier: /ava\s?multilingual/i, writer: /brian\s?multilingual/i, inbox: /emma\s?multilingual/i, meetings: /(william|florian|remy)\s?multilingual/i, pm: /(giuseppe|hyunsu|seraphina|vivienne)\s?multilingual/i },
  regional: { scout: /никола|nicholas/i, qualifier: /софија|sophie/i, writer: /goran/i, inbox: /vesna/i, meetings: /gabrijela/i, pm: /sre[cć]ko/i },
};
const multilingual = (v: SpeechSynthesisVoice) => /multilingual/i.test(v.name) && /natural|online/i.test(v.name);
const regionalVoice = (v: SpeechSynthesisVoice) => /^(sr|hr|bs)/i.test(v.lang) && /natural|online/i.test(v.name);

/** Stilovi koje ovaj pregledač može da ponudi za jezik (van Edge-a ostaje samo classic). */
export function availableVoiceStyles(lang: SpeechLang): VoiceStyle[] {
  const out: VoiceStyle[] = ["classic"];
  if (cache.some(multilingual)) out.push("multi");
  if (lang === "sr" && cache.some((v) => /^(hr|bs)/i.test(v.lang) && regionalVoice(v))) out.push("regional");
  return out;
}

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

/** macOS šaljivi glasovi — nikad za agente. */
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|ralph|kathy|princess|deranged|hysterical|pipe organ)\b/i;
const forLang = (all: SpeechSynthesisVoice[], lang: SpeechLang) => {
  const voices = all.filter((v) => !NOVELTY.test(v.name));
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

function pick(agentId: string, lang: SpeechLang, style: VoiceStyle = "classic"): SpeechSynthesisVoice | null {
  if (style !== "classic" && (style === "multi" || lang === "sr")) {
    const pool = cache.filter(style === "multi" ? multilingual : regionalVoice);
    const cast = pool.find((v) => CAST[style][agentId]?.test(v.name));
    if (cast) return cast;
    // Glas iz podele ne postoji u ovom pregledaču: uzmi bilo koji iz istog stila, da se agenti i dalje razlikuju
    if (style === "multi" && pool.length) return pool[(SLOT[agentId]?.[1] ?? 0) % pool.length] ?? null;
  }
  let list = forLang(cache, lang);
  if (!list.length) return null;
  if (list.some(natural)) list = list.filter(natural);
  const [gender, n] = SLOT[agentId] ?? ["m", 0];
  const same = list.filter((v) => (gender === "m" ? MALE : FEMALE).test(v.name));
  const pool = same.length ? same : list;
  return pool[n % pool.length] ?? null;
}

/** Tekst → delovi za izgovor: cele rečenice, spojene dok ne pređu ~220 znakova; predugačka rečenica se seče na zarezu. */
export function speechChunks(text: string, max = 220): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?…]+[.!?…]+["”’)]*\s*|[^.!?…]+$/g) ?? [];
  const parts: string[] = [];
  for (const raw of sentences) {
    let s = raw.trim();
    while (s.length > max) {
      const cut = Math.max(s.lastIndexOf(", ", max), s.lastIndexOf("; ", max), s.lastIndexOf(" – ", max), s.lastIndexOf(" ", max));
      const at = cut > max * 0.4 ? cut + 1 : max;
      parts.push(s.slice(0, at).trim());
      s = s.slice(at).trim();
    }
    if (!s) continue;
    const last = parts[parts.length - 1];
    if (last && last.length + s.length + 1 <= max && /[.!?…]["”’)]*$/.test(last)) parts[parts.length - 1] = `${last} ${s}`;
    else parts.push(s);
  }
  return parts.filter(Boolean);
}

/** Izgovori koji su u toku (pregledač ponekad „izgubi“ izgovor bez reference i nikad ne javi kraj). */
const live = new Set<SpeechSynthesisUtterance>();
let generation = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Prekini govor (dugme za zvuk, izlazak sa sastanka, prekid). */
export function stopSpeaking() {
  generation++;
  window.speechSynthesis?.cancel();
  live.clear();
}

/** Jedan deo: završava se sa "ok", "failed" (vredi ponoviti) ili "stopped" (prekinuto). */
function speakPart(synth: SpeechSynthesis, text: string, voice: SpeechSynthesisVoice | null, lang: string, pitch: number, rate: number, gen: number): Promise<"ok" | "failed" | "stopped"> {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = lang;
    u.pitch = pitch;
    u.rate = rate;
    live.add(u);
    let done = false;
    const finish = (r: "ok" | "failed" | "stopped") => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      live.delete(u);
      resolve(gen === generation ? r : "stopped");
    };
    // Čuvar: ako kraj ne stigne (oko 70 ms po znaku + mreža), idi dalje
    const guard = setTimeout(() => {
      synth.cancel();
      finish("failed");
    }, 6000 + (text.length * 70) / rate);
    u.onend = () => finish("ok");
    u.onerror = (e) => finish(e.error === "interrupted" || e.error === "canceled" ? "stopped" : "failed");
    synth.speak(u);
  });
}

/** Agent izgovara tekst glasom pregledača; završava se kad izgovori (ili odmah, ako glasa nema ili je prekinut). */
export async function speakAs(agentId: string, text: string, lang: SpeechLang): Promise<void> {
  const synth = window.speechSynthesis;
  if (!synth || !text.trim()) return;
  const gen = ++generation; // prekid i dok se glasovi učitavaju
  if (!cache.length) await loadVoices();
  if (gen !== generation) return;
  if (synth.speaking || synth.pending) {
    synth.cancel();
    await wait(60); // Chromium ponekad odbaci izgovor zadat odmah posle cancel()
  }
  const style = getVoiceStyle();
  const v = pick(agentId, lang, style);
  const own = style !== "classic" && !!v && (multilingual(v) || (style === "regional" && regionalVoice(v))); // agent ima svoj glas
  // Edge-ovi srpski glasovi („Никола“, „Софија“) čitaju samo ćirilicu — latinicu izgovaraju pogrešno
  const cyrillic = !!v && /^sr/i.test(v.lang) && !/latn/i.test(v.lang);
  // Kad svaki agent ima svoj glas, visina i brzina se ne diraju (zvuči prirodnije)
  const [pitch, tune] = own ? [1, 1] : (TUNE[agentId] ?? [1, 1]);
  const rate = Math.min(1.6, tune * getVoiceSpeed());
  const langTag = v?.lang ?? (lang === "sr" ? "sr-RS" : "en-GB");
  for (const part of speechChunks(cyrillic ? latToCyr(text) : text)) {
    if (gen !== generation) return;
    let r = await speakPart(synth, part, v, langTag, pitch, rate, gen);
    if (r === "failed" && gen === generation) {
      // Prirodni glas je preko mreže: kratka pauza pa još jednom
      await wait(250);
      r = await speakPart(synth, part, v, langTag, pitch, rate, gen);
    }
    if (r === "stopped") return;
  }
}
