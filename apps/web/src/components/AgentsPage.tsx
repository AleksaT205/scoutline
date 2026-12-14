import { useEffect, useRef, useState } from "react";
import { ArrowRight, Bot, ChevronDown, Loader2, Pause, Play, Send, Settings2, SkipForward, Sunrise, Volume2, VolumeX, Wrench, X } from "lucide-react";
import type { StandupReport } from "@radar/shared";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Badge, Card, Segmented, btnPrimary, btnSm, btnSmPrimary, field } from "../lib/ui";
import { VoiceButton } from "../lib/voice";

/**
 * Faza 20 — tim agenata. Svaki agent ima svoj posao; sa njim se priča kucanjem ili glasom, a odgovor može da se čita
 * naglas. Jutarnji sastanak: agenti se javljaju redom sa izveštajem iz baze; na svaki možeš da odgovoriš glasom.
 */
type Lang = "en" | "sr";
interface Agent {
  id: string;
  name: { en: string; sr: string };
  role: { en: string; sr: string };
  color: string;
  tools: string[];
  enabled: boolean;
  instructions: string;
  dailyTokenBudget: number;
  tokensToday: number;
  actionsToday: number;
  last: { text: string; at: string } | null;
}
interface Msg {
  id: string;
  role: "user" | "agent";
  content: string;
  actions: Array<{ tool: string; ok: boolean; summary: string }> | null;
  actor: string | null;
  createdAt: string;
}

const LANG_KEY = "agents-lang";
const loadLang = (): Lang => {
  try {
    return localStorage.getItem(LANG_KEY) === "en" ? "en" : "sr";
  } catch {
    return "sr";
  }
};

/** Čitanje naglas preko pregledača (besplatno, bez servera). Srpski glas, inače hrvatski/bosanski, inače podrazumevani. */
function speak(text: string, lang: Lang, onEnd?: () => void) {
  const synth = window.speechSynthesis;
  if (!synth) return onEnd?.();
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voices = synth.getVoices();
  const want = lang === "sr" ? ["sr-RS", "sr", "hr-HR", "bs-BA", "hr"] : ["en-GB", "en-US", "en"];
  u.voice = want.map((w) => voices.find((v) => v.lang.toLowerCase().startsWith(w.toLowerCase()))).find(Boolean) ?? null;
  u.lang = u.voice?.lang ?? (lang === "sr" ? "sr-RS" : "en-GB");
  u.rate = 1.03;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  synth.speak(u);
}
const stopSpeaking = () => window.speechSynthesis?.cancel();

/** Boje su ovde (a ne u @radar/shared) da bi ih Tailwind video pri pravljenju CSS-a. */
const COLOR: Record<string, string> = { scout: "bg-sky-500", qualifier: "bg-amber-500", writer: "bg-violet-500", inbox: "bg-emerald-500", meetings: "bg-rose-500", pm: "bg-slate-500" };

function Avatar({ a, size = 32 }: { a: Pick<Agent, "id" | "name">; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${COLOR[a.id] ?? "bg-slate-500"}`} style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {a.name.en.slice(0, 1)}
    </span>
  );
}

function Chat({ agent, lang, voice, standupId, onClose }: { agent: Agent; lang: Lang; voice: boolean; standupId?: string; onClose?: () => void }) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void teamFetch<{ messages: Msg[] }>(`/agents/${agent.id}/messages`).then((d) => setMsgs(d.messages));
  }, [agent.id]);
  useEffect(() => {
    // noviji Chrome vraća Promise iz scrollIntoView — efekat ne sme da ga vrati
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy]);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setErr(null);
    setText("");
    setMsgs((m) => [...(m ?? []), { id: `tmp-${Date.now()}`, role: "user", content: t, actions: null, actor: "you", createdAt: new Date().toISOString() }]);
    try {
      const r = await teamFetch<{ message: Msg }>(`/agents/${agent.id}/chat`, { method: "POST", body: JSON.stringify({ message: t, lang, standupId }) });
      setMsgs((m) => [...(m ?? []), r.message]);
      if (voice) speak(r.message.content, lang);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line pb-2">
        <Avatar a={agent} size={28} />
        <div className="min-w-0">
          <div className="text-[14px] font-semibold">{agent.name[lang]}</div>
          <div className="truncate text-[12px] text-muted">{agent.role[lang]}</div>
        </div>
        {onClose && (
          <button className={`${btnSm} ml-auto`} onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        )}
      </div>
      <div className="min-h-[200px] flex-1 space-y-2 overflow-y-auto py-3">
        {!msgs && <Loader2 size={16} className="animate-spin text-muted" />}
        {msgs?.length === 0 && <p className="text-[13px] text-muted">{lang === "sr" ? `${agent.name.sr}: pitaj šta ima novo ili daj zadatak.` : `Ask ${agent.name.en} what's new, or give a task.`}</p>}
        {msgs?.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : ""}`}>
            <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] leading-relaxed ${m.role === "user" ? "bg-accent-soft text-fg" : "border border-line bg-bg"}`}>
              <div className="whitespace-pre-line">{m.content}</div>
              {m.actions && m.actions.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {m.actions.map((x, i) => (
                    <span key={i} className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-[11px] ${x.ok ? "bg-surface-2 text-muted" : "bg-danger/10 text-danger"}`}>
                      <Wrench size={10} /> {x.summary}
                    </span>
                  ))}
                </div>
              )}
              {m.role === "agent" && (
                <button className="mt-1 text-[11px] text-faint hover:text-fg" onClick={() => speak(m.content, lang)}>
                  <Volume2 size={11} className="inline" /> {lang === "sr" ? "Pročitaj" : "Read aloud"}
                </button>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <p className="flex items-center gap-1.5 text-[12px] text-muted">
            <Loader2 size={12} className="animate-spin" /> {lang === "sr" ? `${agent.name.sr} radi…` : `${agent.name.en} is working…`}
          </p>
        )}
        <div ref={end} />
      </div>
      {err && <p className="mb-1 text-[12px] text-danger">{err}</p>}
      <div className="flex items-end gap-1.5 border-t border-line pt-2">
        <textarea
          className={`${field} min-h-[38px] flex-1 py-2`}
          rows={1}
          placeholder={lang === "sr" ? "Napiši ili izgovori…" : "Type or talk…"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), void send())}
        />
        <VoiceButton value={text} onChange={setText} size="sm" />
        <button className={btnSmPrimary} disabled={busy || !text.trim()} onClick={() => void send()} aria-label="Send">
          <Send size={12} />
        </button>
      </div>
    </div>
  );
}

function AgentSettings({ agent, onSaved }: { agent: Agent; onSaved: () => void }) {
  const [instructions, setInstructions] = useState(agent.instructions);
  const [budget, setBudget] = useState(agent.dailyTokenBudget);
  const [busy, setBusy] = useState(false);
  const save = async (extra: object = {}) => {
    setBusy(true);
    try {
      await teamFetch(`/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify({ instructions, dailyTokenBudget: budget, ...extra }) });
      onSaved();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2 border-t border-line pt-2 text-[12px]">
      <label className="block text-muted">
        Team rules for this agent
        <textarea className={`${field} mt-1 min-h-[64px] py-2`} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Focus on fintech in Switzerland. Never hide leads with a budget over €50k." />
      </label>
      <label className="flex items-center gap-2 text-muted">
        Daily budget
        <input className={`${field} h-[28px] w-[110px]`} type="number" min={10000} step={50000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /> tokens
      </label>
      <div className="flex gap-1.5">
        <button className={btnSmPrimary} disabled={busy} onClick={() => void save()}>
          Save
        </button>
        <button className={btnSm} disabled={busy} onClick={() => void save({ enabled: !agent.enabled })}>
          {agent.enabled ? <Pause size={12} /> : <Play size={12} />} {agent.enabled ? "Pause agent" : "Resume agent"}
        </button>
      </div>
    </div>
  );
}

/** Jutarnji sastanak: izveštaji redom, čitani naglas; odgovor glasom ide tom agentu. */
function Standup({ agents, lang, onClose }: { agents: Agent[]; lang: Lang; onClose: () => void }) {
  const [data, setData] = useState<{ id: string; reports: StandupReport[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(0);
  const [speaking, setSpeaking] = useState(false);
  const [voice, setVoice] = useState(true);
  const [replying, setReplying] = useState(false);
  useEffect(() => {
    teamFetch<{ standup: { id: string; reports: StandupReport[] } }>("/agents/standup", { method: "POST", body: JSON.stringify({ lang }) })
      .then((d) => setData(d.standup))
      .catch((e) => setErr((e as Error).message));
    return stopSpeaking;
  }, [lang]);
  const r = data?.reports[i];
  useEffect(() => {
    if (!r || !voice || replying) return;
    setSpeaking(true);
    speak(`${r.name}. ${r.text}${r.needsYou ? ` ${r.needsYou}` : ""}`, lang, () => setSpeaking(false));
    return stopSpeaking;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, data, voice]);
  const agent = r ? agents.find((a) => a.id === r.agentId) : undefined;
  const done = data && i >= data.reports.length;
  const next = () => {
    stopSpeaking();
    setReplying(false);
    setI((x) => x + 1);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/95 p-4 backdrop-blur-sm" role="dialog" aria-label="Morning stand-up">
      <div className="flex max-h-full w-full max-w-[720px] flex-col rounded-2xl border border-line bg-surface p-5 shadow-float">
        <div className="mb-4 flex items-center gap-2">
          <Sunrise size={18} className="text-warning" />
          <span className="text-[15px] font-semibold">{lang === "sr" ? "Jutarnji sastanak" : "Morning stand-up"}</span>
          {data && !done && (
            <span className="text-[12px] text-muted">
              {i + 1} / {data.reports.length}
            </span>
          )}
          <button className={`${btnSm} ml-auto`} onClick={() => (stopSpeaking(), setVoice((v) => !v))} title={voice ? "Mute" : "Read aloud"}>
            {voice ? <Volume2 size={12} /> : <VolumeX size={12} />}
          </button>
          <button className={btnSm} onClick={() => (stopSpeaking(), onClose())} aria-label="End stand-up">
            <X size={12} />
          </button>
        </div>
        {err && <p className="text-[13px] text-danger">{err}</p>}
        {!data && !err && <Loader2 size={18} className="animate-spin text-muted" />}
        {data && r && agent && !replying && (
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar a={agent} size={44} />
              <div>
                <div className="text-[16px] font-semibold">{r.name}</div>
                <div className="text-[12px] text-muted">{agent.role[lang]}</div>
              </div>
              {speaking && <span className="ml-auto flex items-center gap-1 text-[12px] text-accent"><Volume2 size={13} className="animate-pulse" /> {lang === "sr" ? "govori" : "speaking"}</span>}
            </div>
            <p className="text-[17px] leading-relaxed">{r.text}</p>
            {r.needsYou && <p className="rounded-lg bg-accent-soft px-3 py-2 text-[14px] text-accent">{r.needsYou}</p>}
            <div className="flex flex-wrap gap-2 text-[12px]">
              {r.links.map((l) => (
                <a key={l.href + l.label} href={l.href} onClick={() => (stopSpeaking(), onClose())} className="rounded-md border border-line px-2 py-1 text-muted hover:text-fg">
                  {l.label} <ArrowRight size={10} className="inline" />
                </a>
              ))}
            </div>
            <div className="flex gap-2 pt-2">
              <button className={btnSm} onClick={() => (stopSpeaking(), setReplying(true))}>
                {lang === "sr" ? "Odgovori" : "Reply"}
              </button>
              <button className={`${btnPrimary} ml-auto`} onClick={next}>
                {lang === "sr" ? "Sledeći" : "Next"} <SkipForward size={14} />
              </button>
            </div>
          </div>
        )}
        {data && r && agent && replying && (
          <div className="flex h-[460px] flex-col">
            <Chat agent={agent} lang={lang} voice={voice} standupId={data.id} />
            <button className={`${btnPrimary} mt-2 self-end`} onClick={next}>
              {lang === "sr" ? "Sledeći" : "Next"} <SkipForward size={14} />
            </button>
          </div>
        )}
        {done && (
          <div className="space-y-3 text-center">
            <p className="text-[16px] font-semibold">{lang === "sr" ? "To je sve za jutros." : "That's all for this morning."}</p>
            <p className="text-[13px] text-muted">{lang === "sr" ? "Sve što su agenti pripremili čeka tvoje odobrenje u Outreach-u." : "Anything the agents prepared waits for your approval in Outreach."}</p>
            <button className={btnPrimary} onClick={onClose}>
              {lang === "sr" ? "Zatvori" : "Close"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function AgentsPage() {
  const user = useSessionUser();
  const owner = !user || user.role === "owner";
  const [data, setData] = useState<{ claude: string | null; agents: Agent[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [settings, setSettings] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>(loadLang);
  const [voice, setVoice] = useState(false);
  const [standup, setStandup] = useState(false);
  const [n, setN] = useState(0);
  const setLang = (l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      /* privatni režim */
    }
  };
  useEffect(() => {
    void teamFetch<NonNullable<typeof data>>("/agents").then(setData);
  }, [n]);
  if (!data) return <Loader2 size={16} className="animate-spin text-muted" />;
  const active = data.agents.find((a) => a.id === open);
  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <Card
        title={
          <span className="flex items-center gap-2">
            <Bot size={16} /> {lang === "sr" ? "Tvoj AI tim" : "Your AI team"}
          </span>
        }
        sub={
          lang === "sr"
            ? "Svaki agent ima svoj posao i radi nad podacima Scoutline-a. Ništa ne ide klijentu bez tvog odobrenja."
            : "Each agent has its own job and works on Scoutline's data. Nothing reaches a client without your approval."
        }
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <Segmented value={lang} onChange={setLang} options={[["sr", "SR"], ["en", "EN"]]} />
            <button className={btnSm} onClick={() => (stopSpeaking(), setVoice((v) => !v))} title={voice ? "Answers are read aloud" : "Read answers aloud"}>
              {voice ? <Volume2 size={12} /> : <VolumeX size={12} />}
            </button>
            {canEdit(user) && (
              <button className={btnPrimary} onClick={() => setStandup(true)}>
                <Sunrise size={14} /> {lang === "sr" ? "Jutarnji sastanak" : "Morning stand-up"}
              </button>
            )}
          </div>
        }
      >
        <Badge tone={data.claude ? "success" : "warning"}>
          {data.claude
            ? `Claude Agent SDK · Claude Code token (${data.claude})`
            : lang === "sr"
              ? "Nema Claude Code tokena — agenti odgovaraju samo iz pregleda, bez radnji (Settings → Integrations → Claude Code)"
              : "No Claude Code token — agents answer from summaries only, without actions (Settings → Integrations → Claude Code)"}
        </Badge>
      </Card>

      <div className={`grid gap-4 ${active ? "lg:grid-cols-[1fr_420px]" : ""}`}>
        <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.agents.map((a) => (
            <div key={a.id} className={`rounded-xl border bg-surface p-4 ${open === a.id ? "border-accent/60" : "border-line"} ${a.enabled ? "" : "opacity-60"}`}>
              <div className="flex items-start gap-3">
                <Avatar a={a} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[14px] font-semibold">
                    {a.name[lang]}
                    {!a.enabled && <Badge>Paused</Badge>}
                  </div>
                  <div className="text-[12px] text-muted">{a.role[lang]}</div>
                </div>
              </div>
              <p className="mt-2 line-clamp-3 min-h-[3.6em] text-[12px] text-muted">{a.last?.text ?? (lang === "sr" ? "Još nije razgovarao ni sa kim." : "No conversations yet.")}</p>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
                {Math.round(a.tokensToday / 1000)}k / {Math.round(a.dailyTokenBudget / 1000)}k tokens today · {a.actionsToday} actions
              </div>
              <div className="mt-2 flex gap-1.5">
                <button className={btnSmPrimary} onClick={() => setOpen(open === a.id ? null : a.id)} disabled={!a.enabled}>
                  {lang === "sr" ? "Razgovaraj" : "Talk"}
                </button>
                {owner && (
                  <button className={btnSm} onClick={() => setSettings(settings === a.id ? null : a.id)}>
                    <Settings2 size={12} /> <ChevronDown size={11} className={settings === a.id ? "rotate-180" : ""} />
                  </button>
                )}
              </div>
              {settings === a.id && <AgentSettings agent={a} onSaved={() => setN((x) => x + 1)} />}
            </div>
          ))}
        </div>
        {active && (
          <div className="h-[620px] rounded-xl border border-line bg-surface p-4 lg:sticky lg:top-[72px]">
            <Chat key={active.id} agent={active} lang={lang} voice={voice} onClose={() => setOpen(null)} />
          </div>
        )}
      </div>
      {standup && <Standup agents={data.agents} lang={lang} onClose={() => (setStandup(false), setN((x) => x + 1))} />}
    </div>
  );
}
