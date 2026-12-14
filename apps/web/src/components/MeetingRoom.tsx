import { useEffect, useRef, useState } from "react";
import { Captions, Hand, Loader2, MessageSquare, Mic, MicOff, PhoneOff, Send, SkipForward, Volume2, VolumeX } from "lucide-react";
import { cyrToLat, routeMeetingMessage, speechText, type AgentId, type StandupReport } from "@radar/shared";
import { API_URL } from "../lib/api";
import { authHeaders, teamFetch } from "../lib/team";
import { loadVoices, speakAs, voiceQuality } from "../lib/speech";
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
type Report = StandupReport & { handoff: string };
interface Line {
  who: string; // agentId | "you"
  name: string;
  text: string;
  actions?: string[];
}

const COLOR: Record<string, string> = { scout: "bg-sky-500", qualifier: "bg-amber-500", writer: "bg-violet-500", inbox: "bg-emerald-500", meetings: "bg-rose-500", pm: "bg-slate-500", you: "bg-indigo-500" };
const RING: Record<string, string> = { scout: "ring-sky-400", qualifier: "ring-amber-400", writer: "ring-violet-400", inbox: "ring-emerald-400", meetings: "ring-rose-400", pm: "ring-slate-300", you: "ring-indigo-400" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function Bars({ on }: { on: boolean }) {
  return (
    <span className="flex h-4 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={`w-[3px] rounded-full bg-white ${on ? "meeting-bar" : "h-[3px] opacity-40"}`} style={on ? { animationDelay: `${i * 0.12}s` } : undefined} />
      ))}
    </span>
  );
}

function Tile({ id, name, role, speaking, thinking, hand, joined, target, onClick }: { id: string; name: string; role: string; speaking: boolean; thinking: boolean; hand: boolean; joined: boolean; target: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`relative flex h-[150px] w-full min-w-0 flex-col items-center justify-center rounded-xl lg:h-[190px] bg-neutral-800 text-white transition-all duration-500 ${joined ? "scale-100 opacity-100" : "scale-90 opacity-0"} ${speaking ? `ring-4 ${RING[id]}` : target ? "ring-2 ring-white/70" : "ring-1 ring-white/10"} ${onClick ? "cursor-pointer hover:bg-neutral-700" : ""}`}
      title={onClick ? `Talk to ${name}` : undefined}
    >
      <span className="relative grid place-items-center">
        {speaking && <span className={`meeting-pulse absolute size-[84px] rounded-full ${COLOR[id]} opacity-40`} />}
        {speaking && <span className={`meeting-pulse absolute size-[84px] rounded-full ${COLOR[id]} opacity-30`} style={{ animationDelay: "0.6s" }} />}
        <span className={`relative grid size-[72px] place-items-center rounded-full text-[28px] font-semibold ${COLOR[id]}`}>{name.slice(0, 1)}</span>
      </span>
      {thinking && (
        <span className="mt-2 flex gap-1" aria-label="Thinking">
          {[0, 1, 2].map((i) => (
            <span key={i} className="meeting-dot size-1.5 rounded-full bg-white/80" style={{ animationDelay: `${i * 0.15}s` }} />
          ))}
        </span>
      )}
      {hand && !speaking && (
        <span className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-amber-400 text-neutral-900" title="Has a question for you">
          <Hand size={15} />
        </span>
      )}
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-md bg-black/55 px-2 py-1 text-[13px]">
        <Bars on={speaking} />
        <span className="whitespace-nowrap font-medium">{name}</span>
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
  const endRef = useRef<HTMLDivElement>(null);
  const voice = useVoice(heard, setHeard);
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

  function stopAudio() {
    audio.current?.pause();
    audio.current = null;
    window.speechSynthesis?.cancel();
  }
  const interrupt = () => {
    run.current++;
    stopAudio();
    setSpeaker(null);
  };

  /** Agent izgovara rečenicu: pločica svetli, titl ide, zvuk sa servera ili iz pregledača. */
  async function say(agentId: string, text: string, actions?: string[]) {
    const my = run.current;
    lastAgent.current = agentId;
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

  /** Redom: izveštaj agenta, pa pitanje za tebe (čeka) ili predaja reči sledećem. */
  async function runFrom(start: number, list: Report[]) {
    const my = ++run.current;
    setWaiting(false);
    for (let k = start; k < list.length; k++) {
      const r = list[k]!;
      setI(k);
      if (!(await say(r.agentId, r.needsYou ? `${r.text} ${r.needsYou}` : r.text)) || my !== run.current) return;
      if (r.needsYou) return setWaiting(true);
      await sleep(250);
      if (my !== run.current) return;
      if (!(await say(r.agentId, r.handoff)) || my !== run.current) return;
      await sleep(350);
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
        setStandupId(d.standup.id);
        for (let k = 1; k <= agents.length + 1; k++) {
          await sleep(220);
          if (!alive) return;
          setJoined(k);
        }
        await sleep(500);
        if (alive) void runFrom(0, d.standup.reports);
      })
      .catch((e) => setErr((e as Error).message));
    return () => {
      alive = false;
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
    try {
      const r = await teamFetch<{ agentId: string; message: { content: string; actions: Array<{ summary: string }> | null } }>("/agents/meeting/say", {
        method: "POST",
        body: JSON.stringify({ standupId, message: t, to: target ?? undefined, current: current ?? undefined, lang }),
      });
      setThinking(null);
      if (my !== run.current) return;
      await say(r.agentId, r.message.content, r.message.actions?.map((a) => a.summary));
    } catch (e) {
      setThinking(null);
      setLines((x) => [...x, { who: guess, name: nameOf(guess), text: (e as Error).message }]);
      setCaption({ name: nameOf(guess), text: (e as Error).message });
    }
    setTarget(null);
    if (my === run.current) setWaiting(true);
  }

  // Mikrofon: kad prestaneš da pričaš, izgovoreno se šalje
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !voice.active && heard.trim()) void send(heard);
    wasActive.current = voice.active;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice.active]);
  const talk = (to: string | null) => {
    if (voice.active) return voice.toggle();
    interrupt();
    setTarget(to);
    setHeard("");
    voice.toggle();
  };
  const next = () => {
    if (!reports) return;
    const k = iRef.current + 1;
    if (k >= reports.length) {
      interrupt();
      setEnded(true);
      setWaiting(false);
      setCaption(null);
    } else void runFrom(k, reports);
  };
  const leave = () => {
    run.current++;
    stopAudio();
    if (voice.active) voice.toggle();
    onClose();
  };

  const listening = voice.active;
  const you = listening ? "you" : null;
  const ctrl = "grid size-11 place-items-center rounded-full text-white transition-colors";
  const mm = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-900 text-white" role="dialog" aria-label="Morning meeting">
      <style>{`
        @keyframes meeting-pulse { 0% { transform: scale(1); opacity: .45 } 100% { transform: scale(1.75); opacity: 0 } }
        .meeting-pulse { animation: meeting-pulse 1.4s ease-out infinite }
        @keyframes meeting-bar { 0%,100% { height: 3px } 50% { height: 15px } }
        .meeting-bar { animation: meeting-bar .7s ease-in-out infinite }
        @keyframes meeting-dot { 0%,80%,100% { transform: translateY(0); opacity: .5 } 40% { transform: translateY(-5px); opacity: 1 } }
        .meeting-dot { animation: meeting-dot 1s ease-in-out infinite }
        @media (prefers-reduced-motion: reduce) { .meeting-pulse, .meeting-bar, .meeting-dot { animation: none } }
      `}</style>
      <header className="flex items-center gap-3 border-b border-white/10 px-4 py-2.5 text-[15px]">
        <span className="font-semibold">{"Morning meeting"}</span>
        <span className="tabular-nums text-white/60">{mm}</span>
        <span className="text-white/60">· {Math.min(joined, agents.length + 1)} {"people"}</span>
        {reports && i >= 0 && !ended && <span className="ml-auto text-white/60">{Math.min(i + 1, reports.length)} / {reports.length}</span>}
        {!serverOk.current && <span className={`${reports && i >= 0 && !ended ? "" : "ml-auto"} rounded bg-white/10 px-2 py-0.5 text-[12px] text-white/70`}>{quality === "natural" ? "natural browser voice" : "basic voice — open in Microsoft Edge for natural voices"}</span>}
      </header>

      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-w-0 flex-1 flex-col p-3 sm:p-4">
          {err && <p className="m-auto text-[16px] text-red-300">{err}</p>}
          {!err && !reports && <Loader2 size={22} className="m-auto animate-spin text-white/60" />}
          {reports && (
            <div className="m-auto grid w-full max-w-[1100px] grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
              {agents.map((a, k) => (
                <Tile
                  key={a.id}
                  id={a.id}
                  name={a.name.en}
                  role={a.role.en}
                  joined={joined > k}
                  speaking={speaker === a.id}
                  thinking={thinking === a.id}
                  target={target === a.id}
                  hand={!ended && !!reports.find((r, idx) => r.agentId === a.id && r.needsYou && idx > i)}
                  onClick={() => talk(a.id)}
                />
              ))}
              <Tile id="you" name={userName} role={"you"} joined={joined > agents.length} speaking={you === "you"} thinking={false} hand={false} target={false} />
            </div>
          )}
          {captionsOn && (listening || caption) && (
            <div className="pointer-events-none mx-auto mt-3 max-w-[860px] rounded-lg bg-black/70 px-4 py-2 text-center text-[15px] leading-snug" aria-live="polite">
              <span className="font-semibold text-white/70">{listening ? userName : caption!.name}: </span>
              {listening ? cyrToLat(heard) || "listening…" : caption!.text}
            </div>
          )}
          {waiting && !listening && !thinking && (
            <p className="mt-2 text-center text-[15px] text-white/70">
              {"They're waiting for you: press the mic and answer, click an agent to address them, or move on."}
            </p>
          )}
          {ended && <p className="mt-2 text-center text-[16px] text-white/80">{"That's all for this morning. Ask anyone a question or leave the meeting."}</p>}
          {voice.blocked && <p className="mt-2 text-center text-[15px] text-amber-300">{"The microphone is blocked in the browser — you can type in the panel on the right."}</p>}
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

      <footer className="flex items-center justify-center gap-2.5 border-t border-white/10 px-4 py-3">
        <button className={`${ctrl} ${listening ? "bg-red-500 hover:bg-red-400" : "bg-white/10 hover:bg-white/20"} ${listening ? "ring-4 ring-red-500/30" : ""}`} onClick={() => talk(null)} disabled={!reports || !!thinking} aria-label={listening ? "Stop talking" : "Talk"} title={listening ? ("Stop") : "Talk (interrupts the speaker)"}>
          {listening ? <Mic size={18} /> : <MicOff size={18} />}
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
          <button className="inline-flex h-11 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[15px] font-medium hover:bg-white/20 disabled:opacity-40" onClick={next} disabled={!reports || !!thinking || listening}>
            {"Next"} <SkipForward size={15} />
          </button>
        )}
        <button className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-4 text-[15px] font-medium hover:bg-red-500" onClick={leave}>
          <PhoneOff size={16} /> {"Leave"}
        </button>
      </footer>
    </div>
  );
}
