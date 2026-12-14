/**
 * Faza 19 — sastanci: čišćenje transkripta (VTT/SRT), podela na delove, prompt za izvlačenje, provera izlaza modela i
 * provera citata. Bez mreže i bez baze (koriste ga API i web). Pravilo: stavka čiji citat ne postoji u transkriptu
 * označava se kao neproverena — model ne sme da „doda“ dogovor koji nije izgovoren.
 */

export interface MeetingItem {
  text: string;
  quote: string | null;
  verified: boolean;
}
export interface NextStep extends MeetingItem {
  owner: "us" | "client" | "unknown";
  due: string | null; // YYYY-MM-DD kad je izgovoren datum
}
export interface MeetingResult {
  summary: string;
  decisions: MeetingItem[];
  requirements: MeetingItem[];
  objections: MeetingItem[];
  risks: MeetingItem[];
  nextSteps: NextStep[];
  budget: MeetingItem | null;
  timeline: MeetingItem | null;
  sentiment: "positive" | "neutral" | "negative" | "unknown";
  extractedBy: string; // ai:<model> | rules
}

/** Uklanja WEBVTT zaglavlja, brojeve i vremena iz VTT/SRT; spaja ponovljene linije istog govornika. */
export function cleanTranscript(raw: string): string {
  const out: string[] = [];
  for (let line of raw.replace(/\r/g, "").split("\n")) {
    line = line.trim();
    if (!line || line === "WEBVTT" || /^(NOTE|STYLE|REGION)\b/.test(line) || /^\d+$/.test(line)) continue;
    if (/^\d{1,2}:\d{2}(:\d{2})?[.,]\d{3}\s*-->\s*\d{1,2}:\d{2}(:\d{2})?[.,]\d{3}/.test(line)) continue;
    line = line.replace(/<v\s+([^>]+)>/g, "$1: ").replace(/<\/?[^>]+>/g, "").trim();
    if (line && out.at(-1) !== line) out.push(line);
  }
  return out.join("\n");
}

/** Delovi do `size` znakova, sečeni na kraju reda. */
export function chunkTranscript(text: string, size = 12_000): string[] {
  if (text.length <= size) return [text];
  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const nl = text.lastIndexOf("\n", end);
      if (nl > start + size / 2) end = nl;
    }
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

const norm = (s: string) => s.toLowerCase().replace(/[“”„"'’`]/g, "").replace(/\s+/g, " ").trim();

/** Citat postoji u transkriptu (bez obzira na razmake, velika slova i navodnike). */
export function quoteFound(transcript: string, quote: string | null | undefined): boolean {
  if (!quote || norm(quote).length < 8) return false;
  return norm(transcript).includes(norm(quote));
}

export function meetingSystemPrompt(context: string): string {
  return [
    "You extract facts from a sales or project meeting transcript for a small software agency.",
    context ? `Context about the lead:\n${context}` : "",
    "Return ONLY a JSON object with keys:",
    '{"summary": string (3-5 sentences, plain), "decisions": [item], "requirements": [item], "objections": [item], "risks": [item],',
    ' "nextSteps": [{"text": string, "owner": "us"|"client"|"unknown", "due": "YYYY-MM-DD"|null, "quote": string}],',
    ' "budget": item|null, "timeline": item|null, "sentiment": "positive"|"neutral"|"negative"|"unknown"}',
    'where item = {"text": string, "quote": string}. "quote" MUST be copied word for word from the transcript (5-25 words) and support the item.',
    "Only include what was actually said. If something was not discussed, use an empty list or null. Never invent budgets, dates or promises.",
    "Write texts in the language of the transcript.",
  ]
    .filter(Boolean)
    .join("\n");
}

const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === "object") : []);
const s = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function item(transcript: string, v: Record<string, unknown> | null | undefined): MeetingItem | null {
  const text = s(v?.text);
  if (!text) return null;
  const quote = s(v?.quote, 400) || null;
  return { text, quote, verified: quoteFound(transcript, quote) };
}

/** JSON iz odgovora modela (dozvoljava ```json ograde i tekst oko objekta). */
export function parseModelJson(text: string): Record<string, unknown> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(fenced.slice(start, end + 1));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Provera izlaza modela: tipovi, dužine i citati. */
export function validateResult(transcript: string, raw: Record<string, unknown>, extractedBy: string): MeetingResult {
  const list = (k: string) => arr(raw[k]).map((v) => item(transcript, v)).filter((x): x is MeetingItem => !!x).slice(0, 20);
  const steps = arr(raw.nextSteps)
    .map((v): NextStep | null => {
      const base = item(transcript, v);
      if (!base) return null;
      const owner = v.owner === "us" || v.owner === "client" ? v.owner : "unknown";
      const due = typeof v.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.due) ? v.due : null;
      return { ...base, owner, due };
    })
    .filter((x): x is NextStep => !!x)
    .slice(0, 20);
  const sentiment = ["positive", "neutral", "negative"].includes(String(raw.sentiment)) ? (raw.sentiment as MeetingResult["sentiment"]) : "unknown";
  return {
    summary: s(raw.summary, 2000),
    decisions: list("decisions"),
    requirements: list("requirements"),
    objections: list("objections"),
    risks: list("risks"),
    nextSteps: steps,
    budget: item(transcript, raw.budget as Record<string, unknown> | null),
    timeline: item(transcript, raw.timeline as Record<string, unknown> | null),
    sentiment,
    extractedBy,
  };
}

/** Spaja rezultate delova dugog transkripta (bez duplikata po tekstu). */
export function mergeResults(parts: MeetingResult[]): MeetingResult {
  const uniq = <T extends MeetingItem>(xs: T[]) => {
    const seen = new Set<string>();
    return xs.filter((x) => (seen.has(norm(x.text)) ? false : (seen.add(norm(x.text)), true)));
  };
  const first = <T>(xs: Array<T | null>) => xs.find((x) => x) ?? null;
  const sentiments = parts.map((p) => p.sentiment).filter((x) => x !== "unknown");
  return {
    summary: parts.map((p) => p.summary).filter(Boolean).join(" ").slice(0, 2000),
    decisions: uniq(parts.flatMap((p) => p.decisions)),
    requirements: uniq(parts.flatMap((p) => p.requirements)),
    objections: uniq(parts.flatMap((p) => p.objections)),
    risks: uniq(parts.flatMap((p) => p.risks)),
    nextSteps: uniq(parts.flatMap((p) => p.nextSteps)),
    budget: first(parts.map((p) => p.budget)),
    timeline: first(parts.map((p) => p.timeline)),
    sentiment: sentiments.at(-1) ?? "unknown",
    extractedBy: parts[0]?.extractedBy ?? "rules",
  };
}

const NEXT = /\b(next step|we will|we'll|i will|i'll|let's|action item|todo|to do|follow[- ]?up|send (?:you|over)|schicke|schicken|wir werden|ich werde|nächste[rn]? schritt|poslaćemo|poslaću|sledeći korak|javićemo|javiću)\b/i;
const MONEY = /(?:€|eur\b|euro|chf|\$|usd|£)\s?\d[\d.,']*\s?(?:k|tsd|tausend|hiljad\w*)?|\d[\d.,']*\s?(?:k|tsd)?\s?(?:€|eur\b|euro|chf|usd|£)/i;
const TIME = /\b(deadline|launch|go[- ]live|by (?:end of )?(?:january|february|march|april|may|june|july|august|september|october|november|december|q[1-4])|bis (?:ende )?(?:januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)|rok|do kraja)\b/i;

/** Rezerva bez AI-a: rečenice sa jasnim signalima (sledeći korak, iznos, rok). Sve je citat, pa je sve provereno. */
export function rulesExtract(transcript: string): MeetingResult {
  const sentences = transcript
    .split(/\n|(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 12 && x.length <= 400);
  const mk = (t: string): MeetingItem => ({ text: t, quote: t, verified: true });
  const steps = sentences.filter((x) => NEXT.test(x)).slice(0, 12).map((t): NextStep => ({ ...mk(t), owner: /\b(we|i|wir|ich|poslaćemo|poslaću|javićemo|javiću)\b/i.test(t) ? "us" : "unknown", due: null }));
  const money = sentences.find((x) => MONEY.test(x));
  const time = sentences.find((x) => TIME.test(x));
  return {
    summary: "",
    decisions: [],
    requirements: [],
    objections: [],
    risks: [],
    nextSteps: steps,
    budget: money ? mk(money) : null,
    timeline: time ? mk(time) : null,
    sentiment: "unknown",
    extractedBy: "rules",
  };
}
