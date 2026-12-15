import { useEffect, useRef, useState } from "react";
import { Captions, Hand, Loader2, MessageSquare, Mic, MicOff, PhoneOff, Send, SkipForward, Volume2, VolumeX } from "lucide-react";
import { cyrToLat, routeMeetingMessage, speechText, type AgentId, type StandupReport } from "@radar/shared";
import { API_URL } from "../lib/api";
import { authHeaders, teamFetch } from "../lib/team";
import { loadVoices, speakAs, stopSpeaking, voiceQuality } from "../lib/speech";
import { useVoice } from "../lib/voice";

/**
 * Faza 20b — jutarnji sastanak kao video poziv: pločice učesnika, animacija ko govori, titlovi uživo i transkript.
 * Agenti se javljaju redom i predaju reč jedan drugom; ti možeš da upadneš u reč mikrofonom ili klikom na agenta.
 * Glas: sinteza na serveru (Azure Speech, srpski neuronski glasovi) kad je podešena, inače glas pregledača.
 */
type Lang = "en" | "sr";
export interface RoomAgent {
  id: string;
  name: { en: string; sr: string };
  role: { en: string; sr: string };
}
type Report = StandupReport & { handoff: string; natural?: boolean };
/** Koliko se čeka tvoj odgovor pre nego što sastanak sam krene dalje. */
const WAIT_FOR_YOU_MS = 9000;
/** Tišina posle koje se izgovoreno šalje. Duže kad rečenica očigledno nije gotova (veznik, zarez, „pa…“) ili je tek počela. */
const UNFINISHED = /(,|(?:^|\s)(i|a|ali|pa|da|jer|ili|kao|koji|koja|koje|što|sto|za|sa|na|u|od|do|ako|kad|kada|znači|znaci|ovaj|onaj|and|but|or|so|because|that|which|the|for|with|if|when|like|um|uh))\s*$/i;
export function pauseBeforeSend(text: string): number {
  const t = text.trim();
  if (UNFINISHED.test(t)) return 5000;
  return t.split(/\s+/).length < 4 ? 3800 : 2800;
}
interface Line {
  who: string; // agentId | "you"
  name: string;
  text: string;
  actions?: string[];
}

const COLOR: Record<string, string> = { scout: "bg-sky-500", qualifier: "bg-amber-500", writer: "bg-violet-500", inbox: "bg-emerald-500", meetings: "bg-rose-500", pm: "bg-slate-500", you: "bg-indigo-500" };
const RING: Record<string, string> = { scout: "ring-sky-400", qualifier: "ring-amber-400", writer: "ring-violet-400", inbox: "ring-emerald-400", meetings: "ring-rose-400", pm: "ring-slate-300", you: "ring-indigo-400" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Pozdrav kojim prvi agent otvara sastanak (svaki put malo drugačiji). */
function opening(lang: Lang, userName: string): string {
  const name = userName && userName !== "You" ? userName.split(/\s+/)[0]! : "";
  const hour = new Date().getHours();
  // Jutro 5–11, dan 11–18, veče od 18 (i posle ponoći do 5)
  const part = hour >= 5 && hour < 11 ? 0 : hour >= 11 && hour < 18 ? 1 : 2;
  const hi = (lang === "sr" ? ["Dobro jutro", "Dobar dan", "Dobro veče"] : ["Good morning", "Good afternoon", "Good evening"])[part]!;
  const sr = ["Svi smo tu, pa da krenemo.", "Vidim da smo svi tu. Samo da otvorim beleške.", "Hajde da prođemo šta imamo za danas.", "Da ne dužimo, krećemo odmah."];
  const en = ["Everyone's here, so let's start.", "I see we're all in. Let me pull up my notes.", "Let's go through what we have for today.", "Let's keep it short and get going."];
  const list = lang === "sr" ? sr : en;
  return `${hi}${name ? `, ${name}` : ""}. ${list[Math.floor(Math.random() * list.length)]}`;
}

function Bars({ on }: { on: boolean }) {
  return (
    <span className="flex h-4 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`w-[3px] rounded-full bg-white ${on ? "meeting-bar" : "h-[3px] opacity-40"}`} style={on ? { animationDelay: `${i * 0.12}s` } : undefined} />
      ))}
    </span>
  );
}

function Tile({ id, name, role, speaking, thinking, hand, joined, target, onClick, wide }: { id: string; name: string; role: string; speaking: boolean; thinking: boolean; hand: boolean; joined: boolean; target: boolean; onClick?: () => void; wide?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`relative flex w-full min-w-0 items-center rounded-xl bg-neutral-800 text-white transition-all duration-500 ${wide ? "col-span-3 h-[56px] flex-row justify-start gap-3 px-3 sm:col-span-1 sm:h-[150px] sm:flex-col sm:justify-center sm:gap-0 sm:px-0 lg:h-[190px]" : "h-[108px] flex-col justify-center sm:h-[150px] lg:h-[190px]"} ${joined ? "scale-100 opacity-100" : "scale-90 opacity-0"} ${speaking ? `ring-4 ${RING[id]}` : target ? "ring-2 ring-white/70" : "ring-1 ring-white/10"} ${onClick ? "cursor-pointer hover:bg-neutral-700" : ""}`}
      title={onClick ? `Let ${name} speak` : undefined}
    >
      <span className={`relative grid place-items-center ${wide ? "" : "-mt-5 sm:mt-0"}`}>
        {speaking && <span className={`meeting-pulse absolute rounded-full ${wide ? "size-[40px] sm:size-[84px]" : "size-[56px] sm:size-[84px]"} ${COLOR[id]} opacity-40`} />}
        {speaking && <span className={`meeting-pulse absolute rounded-full ${wide ? "size-[40px] sm:size-[84px]" : "size-[56px] sm:size-[84px]"} ${COLOR[id]} opacity-30`} style={{ animationDelay: "0.6s" }} />}
        <span className={`relative grid place-items-center rounded-full font-semibold ${wide ? "size-[36px] text-[16px] sm:size-[72px] sm:text-[28px]" : "size-[48px] text-[20px] sm:size-[72px] sm:text-[28px]"} ${COLOR[id]}`}>{name.slice(0, 1)}</span>
      </span>
      {wide && (
        <span className="flex min-w-0 items-center gap-2 sm:hidden">
          <Bars on={speaking} />
          <span className="truncate text-[15px] font-medium">{name}</span>
          <span className="text-[13px] text-white/50">· you</span>
        </span>
      )}
      {thinking && (
        <span className="absolute top-2 left-1/2 flex -translate-x-1/2 gap-1 sm:static sm:mt-2 sm:translate-x-0" aria-label="Thinking">
          {[0, 1, 2].map((i) => (
            <span key={i} className="meeting-dot size-1.5 rounded-full bg-white/80" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
      )}
      {hand && !speaking && (
        <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-amber-400 text-neutral-900 sm:right-2 sm:top-2 sm:size-7" title="Has a question for you">
          <Hand size={14} />
        </span>
      )}
      <span className={`absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] items-center gap-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[13px] sm:bottom-2 sm:left-2 sm:max-w-[calc(100%-16px)] sm:px-2 sm:py-1 ${wide ? "hidden sm:flex" : "flex"}`}>
        <Bars on={speaking} />
        <span className="truncate font-medium">{name}</span>
        <span className="hidden truncate text-white/60 2xl:inline">· {role}</span>
      </span>
    </button>
  );
}

export function MeetingRoom({ agents, lang, serverVoice, userName, onClose }: { agents: RoomAgent[]; lang: Lang; serverVoice: boolean; userName: string; onClose: () => void }) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [standupId, setStandupId] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [joined, setJoined] = useState(0);
  const [i, setI] = useState(-1);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [thinking, setThinking] = useState<string | null>(null);
  const [caption, setCaption] = useState<{ name: string; text: string } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [sound, setSound] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [panel, setPanel] = useState(true);
  const [target, setTarget] = useState<string | null>(null);
  const [heard, setHeard] = useState("");
  const [typed, setTyped] = useState("");
  const [seconds, setSeconds] = useState(0);
  const run = useRef(0); // menja se pri svakom prekidu — stari tok govora staje
  const audio = useRef<HTMLAudioElement | null>(null);
  const soundRef = useRef(true);
  const serverOk = useRef(serverVoice);
  const iRef = useRef(-1);
  const lastAgent = useRef<string | null>(null);
  const listRef = useRef<Report[] | null>(null); // izveštaji; prirodnija verzija stigne malo kasnije i zameni osnovnu
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [asked, setAsked] = useState<string[]>([]); // agenti čije pitanje još čeka na tebe (ruka ostaje podignuta)
  const busyRef = useRef(false); // govoriš, kucaš ili agent razmišlja — sastanak ne ide sam dalje
  const endRef = useRef<HTMLDivElement>(null);
  const voice = useVoice(heard, setHeard);
  const voiceRef = useRef(voice);
  voiceRef.current = voice; // asinhroni tok uvek koristi najnovije stanje mikrofona
  const [micOn, setMicOn] = useState(false); // mikrofon kao na pozivu: uključen = sluša te kad god je tvoj red
  const discard = useRef(false); // mikrofon je ugašen jer agent počinje da govori — ono što je uhvatio se ne šalje
  const [preparing, setPreparing] = useState<string | null>(null); // prvi agent „otvara beleške“ dok stiže prirodnija verzija
  const [quality, setQuality] = useState<"natural" | "basic" | "none">("basic");
  useEffect(() => {
    void loadVoices().then(() => setQuality(voiceQuality(lang)));
  }, [lang]);
  const nameOf = (id: string) => (id === "you" ? userName : (agents.find((a) => a.id === id)?.name.en ?? id));

  useEffect(() => {
    soundRef.current = sound;
    if (!sound) stopAudio();
  }, [sound]);
  useEffect(() => {
    iRef.current = i;
  }, [i]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lines, thinking]);
  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  // Stranica iza sastanka se ne skroluje (na telefonu se inače sve pomera)
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function stopAudio() {
    audio.current?.pause();
    audio.current = null;
    stopSpeaking();
  }
  const stopResume = () => {
    if (resume.current) clearTimeout(resume.current);
    resume.current = null;
  };
  /** Posle pauze sastanak sam ide dalje (osim ako baš tada govoriš ili kucaš). */
  const resumeLater = (from: number) => {
    stopResume();
    resume.current = setTimeout(function tick() {
      if (busyRef.current) return void (resume.current = setTimeout(tick, 2500));
      const list = listRef.current;
      if (!list) return;
      if (from >= list.length) {
        setWaiting(false);
        setEnded(true);
        setCaption(null);
      } else void runFrom(from);
    }, WAIT_FOR_YOU_MS);
  };
  const interrupt = () => {
    stopResume();
    run.current++;
    stopAudio();
    setSpeaker(null);
  };

  /** Agent izgovara rečenicu: pločica svetli, titl ide, zvuk sa servera ili iz pregledača. */
  async function say(agentId: string, text: string, actions?: string[]) {
    const my = run.current;
    lastAgent.current = agentId;
    if (voiceRef.current.active) {
      discard.current = true; // da mikrofon ne hvata glas agenta
      voiceRef.current.toggle();
    }
    setSpeaker(agentId);
    setCaption({ name: nameOf(agentId), text });
    setLines((x) => [...x, { who: agentId, name: nameOf(agentId), text, actions }]);
    if (!soundRef.current) await sleep(Math.min(9000, 900 + text.length * 45));
    else {
      let played = false;
      if (serverOk.current) {
        try {
          const res = await fetch(`${API_URL}/agents/tts`, { method: "POST", headers: { "Content-Type": "application/json", ...authHeaders() }, body: JSON.stringify({ agentId, text, lang }) });
          if (res.ok && my === run.current) {
            const url = URL.createObjectURL(await res.blob());
            const el = new Audio(url);
            audio.current = el;
            await new Promise<void>((resolve) => {
              el.onended = () => resolve();
              el.onerror = () => resolve();
              el.onpause = () => resolve();
              void el.play().catch(() => resolve());
            });
            URL.revokeObjectURL(url);
            played = true;
          } else if (res.status === 404) serverOk.current = false;
        } catch {
          /* mreža — pređi na glas pregledača */
        }
      }
      if (!played && my === run.current) await speakAs(agentId, speechText(text, lang), lang);
    }
    if (my === run.current) setSpeaker(null);
    return my === run.current;
  }

  /** Redom: svako kaže svoje i preda reč sledećem. Ko ima pitanje za tebe, sačeka kratko; ako ćutiš, sastanak ide dalje a ruka ostaje podignuta. */
  async function runFrom(start: number) {
    stopResume();
    const my = ++run.current;
    setWaiting(false);
    setEnded(false);
    for (let k = start; k < (listRef.current?.length ?? 0); k++) {
      const r = listRef.current![k]!; // čita se svaki put: prirodnija verzija može da stigne usred sastanka
      setI(k);
      iRef.current = k;
      if (k > start) setTarget(null);
      const text = r.needsYou ? `${r.text} ${r.needsYou}` : r.handoff ? `${r.text} ${r.handoff}` : r.text;
      if (!(await say(r.agentId, text)) || my !== run.current) return;
      if (r.needsYou) {
        setAsked((x) => (x.includes(r.agentId) ? x : [...x, r.agentId]));
        setWaiting(true);
        return resumeLater(k + 1);
      }
      await sleep(900); // kratak predah između govornika
      if (my !== run.current) return;
    }
    if (my === run.current) {
      setEnded(true);
      setCaption(null);
    }
  }

  // Ulazak: sastanak se pravi, učesnici ulaze jedan po jedan, pa kreće prvi
  useEffect(() => {
    let alive = true;
    teamFetch<{ standup: { id: string; reports: Report[] } }>("/agents/standup", { method: "POST", body: JSON.stringify({ lang }) })
      .then(async (d) => {
        if (!alive) return;
        setReports(d.standup.reports);
        listRef.current = d.standup.reports;
        setStandupId(d.standup.id);
        // Prirodnija verzija izveštaja (ista sadržina, rečena kao na pravom sastanku) — stiže u pozadini
        const natural = teamFetch<{ reports: Report[] }>(`/agents/standup/${d.standup.id}/natural`, { method: "POST" })
          .then((n) => {
            if (!alive) return;
            // Ko je već govorio ostaje kako je rekao; ostali dobijaju novu verziju
            listRef.current = n.reports.map((r, k) => (k <= iRef.current ? (listRef.current?.[k] ?? r) : r));
            setReports(listRef.current);
          })
          .catch(() => undefined);
        for (let k = 1; k <= agents.length + 1; k++) {
          await sleep(220);
          if (!alive) return;
          setJoined(k);
        }
        // Prvi otvara sastanak pozdravom; za to vreme stiže prirodnija verzija (čeka se još najviše 14 s, inače kreće osnovna)
        const first = d.standup.reports[0]?.agentId ?? null;
        await sleep(400);
        if (!alive) return;
        const my = ++run.current;
        if (first) await say(first, opening(lang, userName));
        if (!alive || my !== run.current) return; // već si nešto rekao ili kliknuo
        setPreparing(first);
        await Promise.race([natural, sleep(14_000)]);
        setPreparing(null);
        if (!alive || my !== run.current) return;
        void runFrom(0);
      })
      .catch((e) => setErr((e as Error).message));
    return () => {
      alive = false;
      stopResume();
      run.current++;
      stopAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Ono što kažeš ide agentu kome je upućeno; odgovor se izgovara. */
  async function send(text: string) {
    const t = cyrToLat(text).trim(); // prepoznavanje govora za srpski vraća ćirilicu
    if (!t || !standupId) return;
    interrupt();
    const my = run.current;
    setHeard("");
    setTyped("");
    setWaiting(false);
    const current = (lastAgent.current ?? reports?.[Math.max(0, iRef.current)]?.agentId ?? null) as AgentId | null; // onaj ko je poslednji govorio
    const enabled = agents.map((a) => a.id as AgentId);
    const guess = target ?? routeMeetingMessage(t, current, enabled);
    setLines((x) => [...x, { who: "you", name: userName, text: t }]);
    setCaption({ name: userName, text: t });
    setThinking(guess);
    setAsked((x) => x.filter((id) => id !== guess));
    try {
      type Said = { agentId: string; handoff?: string; message?: { content: string; actions: Array<{ summary: string }> | null } };
      const ask = (to: string | null) => teamFetch<Said>("/agents/meeting/say", { method: "POST", body: JSON.stringify({ standupId, message: t, to: to ?? undefined, current: current ?? undefined, lang }) });
      let r = await ask(target);
      // Agent je predao pitanje kolegi: sada razmišlja taj kolega, i on odgovara
      if (r.handoff && my === run.current) {
        setThinking(r.handoff);
        r = await ask(r.handoff);
      }
      setThinking(null);
      if (my !== run.current || !r.message) return;
      setAsked((x) => x.filter((id) => id !== r.agentId));
      await say(r.agentId, r.message.content, r.message.actions?.map((a) => a.summary));
    } catch (e) {
      setThinking(null);
      setLines((x) => [...x, { who: guess, name: nameOf(guess), text: (e as Error).message }]);
      setCaption({ name: nameOf(guess), text: (e as Error).message });
    }
    setTarget(null);
    if (my === run.current) {
      setWaiting(true);
      if (!ended) resumeLater(iRef.current + 1); // posle odgovora sastanak sam nastavlja, osim ako opet nešto kažeš
    }
  }

  // Mikrofon: kad prestaneš da pričaš, izgovoreno se šalje
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !voice.active) {
      if (discard.current) {
        discard.current = false;
        setHeard("");
      } else if (heard.trim()) void send(heard);
    }
    wasActive.current = voice.active;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.active]);
  // Kratka tišina posle izgovorenog = kraj rečenice: šalje se samo, bez klika
  useEffect(() => {
    if (voice.state !== "listening" || !heard.trim()) return;
    const t = setTimeout(() => voiceRef.current.active && voiceRef.current.toggle(), pauseBeforeSend(cyrToLat(heard)));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heard, voice.state]);
  // Uključen mikrofon: čim je tvoj red (agent je završio ili te nešto pitao), sluša te sam
  useEffect(() => {
    if (!micOn || !reports || speaker || thinking || voice.active || !(waiting || ended)) return;
    const t = setTimeout(() => {
      setHeard("");
      if (!voiceRef.current.active) voiceRef.current.toggle();
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [micOn, reports, speaker, thinking, voice.active, waiting, ended]);
  useEffect(() => {
    if (voice.blocked) setMicOn(false);
  }, [voice.blocked]);
  // Upadanje u reč: dok agent govori, mikrofon meri jačinu zvuka (bez snimanja). Kad progovoriš, agent ućuti i sluša te.
  // Prag se podešava sam: tišina u sobi i odjek agentovog glasa iz zvučnika (meri se na početku svake njegove rečenice).
  const speakerRef = useRef<string | null>(null);
  speakerRef.current = speaker;
  const bargeRef = useRef<() => void>(() => undefined);
  bargeRef.current = () => {
    interrupt();
    setHeard("");
    setWaiting(true);
    if (!voiceRef.current.active) voiceRef.current.toggle();
    resumeLater(iRef.current + 1); // ako ipak ništa ne kažeš, sastanak ide dalje
  };
  useEffect(() => {
    if (!micOn || !navigator.mediaDevices?.getUserMedia) return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let off = false;
    void navigator.mediaDevices
      .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then((s) => {
        if (off) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        ctx = new Ctx();
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(an);
        const buf = new Float32Array(an.fftSize);
        let floor = 0.01; // tišina u sobi
        let echo = 0; // koliko se agentov glas čuje u mikrofonu
        let since = 0; // otkad ovaj agent govori
        let loud = 0;
        let who: string | null = null;
        timer = setInterval(() => {
          an.getFloatTimeDomainData(buf);
          let sum = 0;
          for (const v of buf) sum += v * v;
          const rms = Math.sqrt(sum / buf.length);
          const sp = speakerRef.current;
          if (!sp || sp === "you") {
            who = null;
            loud = 0;
            floor = floor * 0.95 + Math.min(rms, 0.05) * 0.05;
            return;
          }
          if (sp !== who) {
            who = sp;
            since = Date.now();
            echo = 0;
            loud = 0;
          }
          const age = Date.now() - since;
          if (age < 1200) return void (echo = Math.max(echo, rms)); // prva sekunda: meri se odjek, ne prekida se
          const limit = Math.max(0.05, floor * 4, echo * 2.2);
          loud = rms > limit ? loud + 1 : Math.max(0, loud - 1);
          if (loud >= 7) {
            loud = 0;
            bargeRef.current(); // oko pola sekunde neprekidnog govora
          }
        }, 70);
      })
      .catch(() => undefined);
    return () => {
      off = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => undefined);
    };
  }, [micOn]);
  /** Dugme mikrofona: uključi (prekida onoga ko govori i sluša te) ili isključi. */
  const toggleMic = () => {
    if (micOn) {
      setMicOn(false);
      if (voice.active) voice.toggle(); // ono što si već rekao se šalje
      return;
    }
    setMicOn(true);
    interrupt();
    setPreparing(null);
    setTarget(null);
    setHeard("");
    setWaiting(true);
    if (!voice.active) voice.toggle();
  };
  const next = () => {
    if (!reports) return;
    const k = iRef.current + 1;
    if (k >= reports.length) {
      interrupt();
      setEnded(true);
      setWaiting(false);
      setCaption(null);
    } else void runFrom(k);
  };
  /** Klik na agenta: on uzima reč i kaže svoje (sastanak se nastavlja od njega). */
  const giveFloor = (agentId: string) => {
    const k = listRef.current?.findIndex((r) => r.agentId === agentId) ?? -1;
    if (k < 0 || thinking) return;
    setAsked((x) => x.filter((id) => id !== agentId));
    setPreparing(null);
    setTarget(agentId); // ono što kažeš posle njega ide njemu
    void runFrom(k);
  };
  const leave = () => {
    stopResume();
    run.current++;
    stopAudio();
    if (voice.active) voice.toggle();
    onClose();
  };

  const listening = voice.active;
  const you = listening ? "you" : null;
  // Sastanak ne ide sam dalje dok nešto govoriš ili kucaš (uključen mikrofon bez ijedne reči ne zadržava)
  busyRef.current = !!heard.trim() || voice.state === "recording" || voice.state === "transcribing" || !!thinking || !!typed.trim() || !!speaker;
  const ctrl = "grid size-11 shrink-0 place-items-center rounded-full text-white transition-colors";
  const mm = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden overscroll-none bg-neutral-900 text-white" role="dialog" aria-modal="true" aria-label="Morning meeting">
      <style>{`
        @keyframes meeting-pulse { 0% { transform: scale(1); opacity: .45 } 100% { transform: scale(1.75); opacity: 0 } }
        .meeting-pulse { animation: meeting-pulse 1.4s ease-out infinite }
        @keyframes meeting-bar { 0%,100% { height: 3px } 50% { height: 15px } }
        .meeting-bar { animation: meeting-bar .7s ease-in-out infinite }
        @keyframes meeting-dot { 0%,80%,100% { transform: translateY(0); opacity: .5 } 40% { transform: translateY(-5px); opacity: 1 } }
        .meeting-dot { animation: meeting-dot 1s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) { .meeting-pulse, .meeting-bar, .meeting-dot { animation: none } }
      `}</style>
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 pb-2.5 pt-[max(10px,env(safe-area-inset-top))] text-[15px]">
        <span className="font-semibold">{"Morning meeting"}</span>
        <span className="tabular-nums text-white/60">{mm}</span>
        <span className="hidden text-white/60 sm:inline">· {Math.min(joined, agents.length + 1)} {"people"}</span>
        {reports && i >= 0 && !ended && <span className="ml-auto text-white/60">{Math.min(i + 1, reports.length)} / {reports.length}</span>}
        {!serverOk.current && <span className={`${reports && i >= 0 && !ended ? "" : "ml-auto"} hidden rounded bg-white/10 px-2 py-0.5 text-[12px] text-white/70 md:inline`}>{quality === "natural" ? "natural browser voice" : "basic voice — open in Microsoft Edge for natural voices"}</span>}
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain p-3 sm:p-4">
          {err && <p className="m-auto text-[16px] text-red-300">{err}</p>}
          {!err && !reports && <Loader2 size={22} className="m-auto animate-spin text-white/60" />}
          {reports && (
            <div className="m-auto grid w-full max-w-[1100px] grid-cols-3 gap-2 sm:gap-3 lg:grid-cols-4">
              {agents.map((a, k) => (
                <Tile
                  key={a.id}
                  id={a.id}
                  name={a.name.en}
                  role={a.role.en}
                  joined={joined > k}
                  speaking={speaker === a.id}
                  thinking={thinking === a.id || preparing === a.id}
                  target={target === a.id}
                  hand={asked.includes(a.id) || (!ended && !!reports.find((r, idx) => r.agentId === a.id && r.needsYou && idx > i))}
                  onClick={() => giveFloor(a.id)}
                />
              ))}
              <Tile id="you" name={userName} role={"you"} joined={joined > agents.length} speaking={you === "you"} thinking={false} hand={false} target={false} wide />
            </div>
          )}
          {captionsOn && (listening || caption) && (
            <div className="pointer-events-none mx-auto mt-3 max-h-[7.5em] w-full max-w-[860px] shrink-0 overflow-hidden rounded-lg bg-black/70 px-4 py-2 text-center text-[15px] leading-snug" aria-live="polite">
              <span className="font-semibold text-white/70">{listening ? userName : caption!.name}: </span>
              {listening ? cyrToLat(heard) || "listening…" : caption!.text}
            </div>
          )}
          {waiting && !listening && !thinking && (
            <p className="mt-2 text-center text-[15px] text-white/70">
              {micOn ? "Your turn: just talk. If you stay quiet, the meeting goes on in a few seconds." : "Your turn: unmute to talk, or type. If you stay quiet, the meeting goes on in a few seconds."}
            </p>
          )}
          {ended && <p className="mt-2 text-center text-[16px] text-white/80">{asked.length ? "That's all for this morning. Raised hands still have a question for you: tap one, or just answer." : "That's all for this morning. Ask anyone a question, or leave."}</p>}
          {voice.blocked && <p className="mt-2 text-center text-[15px] text-amber-300">{"The microphone is blocked in the browser — you can type your answer instead."}</p>}
        </main>

        {panel && (
          <aside className="hidden w-[320px] shrink-0 flex-col border-l border-white/10 bg-neutral-800/60 md:flex">
            <div className="border-b border-white/10 px-3 py-2 text-[13px] uppercase tracking-wider text-white/50">{"Transcript"}</div>
            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3 text-[15px] leading-snug">
              {lines.map((l, k) => (
                <div key={k}>
                  <span className={`mr-1.5 inline-block size-2 rounded-full ${COLOR[l.who] ?? "bg-white"}`} />
                  <span className="font-semibold">{l.name}</span>
                  <p className="text-white/80">{l.text}</p>
                  {l.actions?.slice(0, 3).map((a, j) => (
                    <p key={j} className="mt-0.5 text-[12px] text-emerald-300">✓ {a}</p>
                  ))}
                  {(l.actions?.length ?? 0) > 3 && <p className="mt-0.5 text-[12px] text-emerald-300/70">+ {l.actions!.length - 3} more steps</p>}
                </div>
              ))}
              {thinking && <p className="text-white/50">{nameOf(thinking)} {"is thinking…"}</p>}
              <div ref={endRef} />
            </div>
            <form
              className="flex gap-1.5 border-t border-white/10 p-2"
              onSubmit={(e) => {
                e.preventDefault();
                void send(typed);
              }}
            >
              <input
                className="h-9 min-w-0 flex-1 rounded-lg bg-neutral-900 px-3 text-[15px] text-white outline-none ring-1 ring-white/10 placeholder:text-white/40 focus:ring-white/40"
                placeholder={target ? `${"To"} ${nameOf(target)}…` : "Type to everyone or “Writer, …”"}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <button className="grid size-9 place-items-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40" disabled={!typed.trim() || !!thinking} aria-label="Send">
                <Send size={14} />
              </button>
            </form>
          </aside>
        )}
      </div>

      <form
        className="flex shrink-0 gap-1.5 border-t border-white/10 px-3 pt-2.5 md:hidden"
        onSubmit={(e) => {
          e.preventDefault();
          void send(typed);
        }}
      >
        <input
          className="h-10 min-w-0 flex-1 rounded-lg bg-neutral-800 px-3 text-[16px] text-white outline-none ring-1 ring-white/10 placeholder:text-white/40 focus:ring-white/40"
          placeholder={target ? `To ${nameOf(target)}…` : "Type to everyone or “Writer, …”"}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          enterKeyHint="send"
        />
        <button className="grid size-10 place-items-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40" disabled={!typed.trim() || !!thinking} aria-label="Send">
          <Send size={16} />
        </button>
      </form>
      <footer className="flex shrink-0 items-center justify-center gap-2 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-2.5 md:gap-2.5 md:border-t md:border-white/10 md:px-4 md:py-3">
        <button className={`${ctrl} ${listening ? "bg-red-500 hover:bg-red-400 ring-4 ring-red-500/30" : micOn ? "bg-white/25 hover:bg-white/30" : "bg-white/10 hover:bg-white/20"}`} onClick={toggleMic} disabled={!reports} aria-pressed={micOn} aria-label={micOn ? "Mute microphone" : "Unmute microphone"} title={micOn ? "Mute: agents carry on by themselves" : "Unmute: you can talk whenever it's your turn (interrupts the speaker)"}>
          {micOn ? <Mic size={18} /> : <MicOff size={18} />}
        </button>
        <button className={`${ctrl} bg-white/10 px-2 text-[12px] font-semibold hover:bg-white/20`} onClick={() => voice.setLang(voice.lang === "sr" ? "en" : "sr")} disabled={listening} title={"Language you speak"}>
          {voice.lang.toUpperCase()}
        </button>
        <button className={`${ctrl} ${sound ? "bg-white/10 hover:bg-white/20" : "bg-white/25"}`} onClick={() => setSound((v) => !v)} aria-label="Sound" title={"Sound"}>
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
        <button className={`${ctrl} ${captionsOn ? "bg-white/25" : "bg-white/10 hover:bg-white/20"}`} onClick={() => setCaptionsOn((v) => !v)} aria-label="Captions" title={"Captions"}>
          <Captions size={18} />
        </button>
        <button className={`${ctrl} hidden md:grid ${panel ? "bg-white/25" : "bg-white/10 hover:bg-white/20"}`} onClick={() => setPanel((v) => !v)} aria-label="Transcript" title={"Transcript"}>
          <MessageSquare size={18} />
        </button>
        {!ended && (
          <button className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-[15px] font-medium hover:bg-white/20 disabled:opacity-40 sm:px-4" onClick={next} disabled={!reports || !!thinking || listening} aria-label="Next">
            <span className="hidden sm:inline">{"Next"}</span> <SkipForward size={16} />
          </button>
        )}
        <button className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-3.5 text-[15px] font-medium hover:bg-red-500 sm:px-4" onClick={leave} aria-label="Leave">
          <PhoneOff size={16} /> <span className="hidden sm:inline">{"Leave"}</span>
        </button>
      </footer>
    </div>
  );
}
