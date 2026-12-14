import { getHashParam, setHashParam } from "../lib/hashParams";
import { useEffect, useRef, useState } from "react";
import { Bot, ChevronDown, Loader2, Pause, Play, Send, Settings2, Sunrise, Volume2, VolumeX, Wrench, X } from "lucide-react";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Badge, Card, Segmented, btnPrimary, btnSm, btnSmPrimary, field } from "../lib/ui";
import { VoiceButton } from "../lib/voice";
import { MeetingRoom } from "./MeetingRoom";
import { VOICE_SPEEDS, availableVoiceStyles, getVoiceSpeed, getVoiceStyle, loadVoices, setVoiceSpeed, setVoiceStyle, speakAs, stopSpeaking, type VoiceStyle } from "../lib/speech";
import { speechText } from "@radar/shared";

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
      if (voice) void speakAs(agent.id, speechText(r.message.content, lang), lang);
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
          <div className="text-[16px] font-semibold">{agent.name.en}</div>
          <div className="truncate text-[13px] text-muted">{agent.role.en}</div>
        </div>
        {onClose && (
          <button className={`${btnSm} ml-auto`} onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        )}
      </div>
      <div className="min-h-[200px] flex-1 space-y-2 overflow-y-auto py-3">
        {!msgs && <Loader2 size={16} className="animate-spin text-muted" />}
        {msgs?.length === 0 && <p className="text-[15px] text-muted">{`Ask ${agent.name.en} what's new, or give a task.`}</p>}
        {msgs?.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : ""}`}>
            <div className={`max-w-[85%] rounded-xl px-3 py-2 text-[15px] leading-relaxed ${m.role === "user" ? "bg-accent-soft text-fg" : "border border-line bg-bg"}`}>
              <div className="whitespace-pre-line">{m.content}</div>
              {m.actions && m.actions.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {m.actions.map((x, i) => (
                    <span key={i} className={`inline-flex items-center gap-1 rounded-full px-2 py-px text-[12px] ${x.ok ? "bg-surface-2 text-muted" : "bg-danger/10 text-danger"}`}>
                      <Wrench size={10} /> {x.summary}
                    </span>
                  ))}
                </div>
              )}
              {m.role === "agent" && (
                <button className="mt-1 text-[12px] text-faint hover:text-fg" onClick={() => void speakAs(agent.id, speechText(m.content, lang), lang)}>
                  <Volume2 size={11} className="inline" /> {"Read aloud"}
                </button>
              )}
            </div>
          </div>
        ))}
        {busy && (
          <p className="flex items-center gap-1.5 text-[13px] text-muted">
            <Loader2 size={12} className="animate-spin" /> {`${agent.name.en} is working…`}
          </p>
        )}
        <div ref={end} />
      </div>
      {err && <p className="mb-1 text-[13px] text-danger">{err}</p>}
      <div className="flex items-end gap-1.5 border-t border-line pt-2">
        <textarea
          className={`${field} min-h-[38px] flex-1 py-2`}
          rows={1}
          placeholder={"Type or talk…"}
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
    <div className="mt-2 space-y-2 border-t border-line pt-2 text-[13px]">
      <label className="block text-muted">
        Team rules for this agent
        <textarea className={`${field} mt-1 min-h-[64px] py-2`} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Focus on fintech in Switzerland. Never hide leads with a budget over €50k." />
      </label>
      <label className="flex items-center gap-2 text-muted">
        Daily budget
        <input className={`${field} h-[34px] w-[110px]`} type="number" min={10000} step={50000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} /> tokens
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

/** Glas agenata: ElevenLabs ili Azure Speech na serveru; bez ključa ostaje glas pregledača. */
function VoiceSettings({ voice, onSaved }: { voice: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<"elevenlabs" | "azure">(voice === "azure" ? "azure" : "elevenlabs");
  const [key, setKey] = useState("");
  const [region, setRegion] = useState("westeurope");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await teamFetch<{ voice: string }>("/agents/voice", { method: "PUT", body: JSON.stringify({ provider, key: key || undefined, region: provider === "azure" ? region : undefined }) });
      setMsg(r.voice === "browser" ? "Saved, but no key yet: the browser voice is used." : "Connected — every agent now has its own natural voice.");
      setKey("");
      onSaved();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const label = voice === "elevenlabs" ? "natural (ElevenLabs)" : voice === "azure" ? "neural (Azure)" : "browser";
  if (!open)
    return (
      <button className={btnSm} onClick={() => setOpen(true)}>
        <Volume2 size={12} /> Voice: {label}
      </button>
    );
  return (
    <div className="mt-2 w-full space-y-2 rounded-lg border border-line bg-bg p-3 text-[13px]">
      <Segmented value={provider} onChange={setProvider} options={[["elevenlabs", "ElevenLabs"], ["azure", "Azure Speech"]]} />
      <p className="text-muted">
        {provider === "elevenlabs"
          ? "The most natural voices, in Serbian and English. Create a free account at elevenlabs.io (10k credits a month), open Developers → API keys and paste a key here. Voices are picked from your account, one per agent. The audio is made on the server, so everyone using Scoutline hears the same voices."
          : "Serbian neural voices (sr-Latn-RS Nicholas and Sophie). Needs an Azure Speech resource: paste its key and region."}
      </p>
      <div className="flex flex-wrap gap-2">
        <input className={`${field} h-[30px] max-w-[280px]`} type="password" placeholder="API key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="new-password" />
        {provider === "azure" && <input className={`${field} h-[30px] w-[140px]`} placeholder="Region, e.g. westeurope" value={region} onChange={(e) => setRegion(e.target.value)} />}
        <button className={btnSmPrimary} disabled={busy} onClick={() => void save()}>
          {busy ? "Testing…" : "Save & test"}
        </button>
        <button className={btnSm} onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      {msg && <p className="text-muted">{msg}</p>}
    </div>
  );
}

export function AgentsPage() {
  const user = useSessionUser();
  const owner = !user || user.role === "owner";
  const [data, setData] = useState<{ claude: string | null; voice: string; agents: Agent[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [settings, setSettings] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>(loadLang);
  const [voice, setVoice] = useState(false);
  // Link sa Today stranice (#/agents?meeting=1) odmah otvara jutarnji sastanak
  const [speed, setSpeed] = useState(getVoiceSpeed);
  // Stilovi glasa koje pregledač nudi (više od jednog samo u Edge-u)
  const [style, setStyle] = useState<VoiceStyle>(getVoiceStyle);
  const [styles, setStyles] = useState<VoiceStyle[]>(["classic"]);
  const [testing, setTesting] = useState(false);
  const testRun = useRef(0);
  const [standup, setStandup] = useState(() => getHashParam("meeting") === "1");
  useEffect(() => {
    if (getHashParam("meeting")) setHashParam("meeting", null);
  }, []);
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
  useEffect(() => {
    void loadVoices().then(() => setStyles(availableVoiceStyles(lang)));
  }, [lang]);
  const testVoice = async () => {
    const my = ++testRun.current;
    if (testing) return stopSpeaking(), setTesting(false);
    setTesting(true);
    const line = lang === "sr" ? ["Dobro jutro. Od juče imamo dvanaest novih potencijalnih klijenata, a najbolji je iz firme Hamburg Port Authority.", "Tri poruke čekaju tvoje odobrenje. Da li da ih pošaljem danas?"] : ["Good morning. Since yesterday we have twelve new leads, and the best one is from Hamburg Port Authority.", "Three messages are waiting for your approval. Shall I send them today?"];
    await speakAs("scout", line[0]!, lang);
    if (my !== testRun.current) return; // zaustavljeno
    await speakAs("qualifier", line[1]!, lang);
    if (my === testRun.current) setTesting(false);
  };
  if (!data) return <Loader2 size={16} className="animate-spin text-muted" />;
  const active = data.agents.find((a) => a.id === open);
  return (
    <div className="mx-auto max-w-[1100px] space-y-4">
      <Card
        title={
          <span className="flex items-center gap-2">
            <Bot size={16} /> {"Your AI team"}
          </span>
        }
        sub="Nothing reaches a client without your approval."
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[13px] text-muted">Agents speak</span>
            <Segmented value={lang} onChange={setLang} options={[["sr", "Serbian"], ["en", "English"]]} />
            <button className={btnSm} onClick={() => (stopSpeaking(), setVoice((v) => !v))} title={voice ? "Answers are read aloud" : "Read answers aloud"} aria-label={voice ? "Stop reading answers aloud" : "Read answers aloud"}>
              {voice ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
            <button
              className={`${btnSm} num`}
              onClick={() => {
                const next = VOICE_SPEEDS[(VOICE_SPEEDS.indexOf(speed as (typeof VOICE_SPEEDS)[number]) + 1) % VOICE_SPEEDS.length]!;
                setVoiceSpeed(next);
                setSpeed(next);
              }}
              title="Speaking speed"
              aria-label={`Speaking speed ${speed}×`}
            >
              {speed}×
            </button>
            {canEdit(user) && (
              <button className={btnPrimary} onClick={() => setStandup(true)}>
                <Sunrise size={14} /> {"Morning meeting"}
              </button>
            )}
          </div>
        }
      >
        <Badge tone={data.claude ? "success" : "warning"}>
          {data.claude
            ? "Connected to Claude"
            : "Not connected to Claude — add the Claude Code token in Settings → Integrations"}
        </Badge>
        {owner && <span className="ml-2 inline-flex flex-wrap align-middle"><VoiceSettings voice={data.voice} onSaved={() => setN((x) => x + 1)} /></span>}
        {styles.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <span className="text-[13px] text-muted">Voice</span>
            <Segmented
              value={styles.includes(style) ? style : "classic"}
              onChange={(v) => (stopSpeaking(), setVoiceStyle(v), setStyle(v))}
              options={styles.map((k) => [k, k === "classic" ? (lang === "sr" ? "Nikola & Sofija" : "Standard") : k === "multi" ? "Multilingual" : "Regional"] as const)}
            />
            <button className={btnSm} onClick={testVoice} title="Hear two agents with this voice">
              {testing ? <Loader2 size={14} className="animate-spin" /> : <Volume2 size={14} />} {testing ? "Stop" : "Test"}
            </button>
          </div>
        )}
      </Card>

      <div className={`grid gap-4 ${active ? "lg:grid-cols-[1fr_420px]" : ""}`}>
        <div className="grid content-start items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.agents.map((a) => (
            <div key={a.id} className={`flex flex-col rounded-xl border bg-surface p-4 ${open === a.id ? "border-accent/60" : "border-line"} ${a.enabled ? "" : "opacity-60"}`}>
              <div className="flex items-start gap-3">
                <Avatar a={a} size={36} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[16px] font-semibold">
                    {a.name.en}
                    {!a.enabled && <Badge>Paused</Badge>}
                  </div>
                  <div className="line-clamp-2 min-h-[3em] text-[13px] leading-[1.5] text-muted">{a.role.en}</div>
                </div>
              </div>
              <p className={`mt-3 line-clamp-3 min-h-[4.35em] text-[15px] leading-[1.45] ${a.last ? "" : "text-faint"}`}>{a.last?.text ?? "No conversations yet."}</p>
              <div className="mt-3 flex items-center gap-1.5 truncate text-[12px] text-faint">
                {Math.round(a.tokensToday / 1000)}k / {Math.round(a.dailyTokenBudget / 1000)}k tokens today · {a.actionsToday} actions
              </div>
              <div className="mt-3 flex gap-1.5">
                <button className={`${btnSmPrimary} flex-1`} onClick={() => setOpen(open === a.id ? null : a.id)} disabled={!a.enabled}>
                  {open === a.id ? "Close chat" : "Talk"}
                </button>
                {owner && (
                  <button className={btnSm} onClick={() => setSettings(settings === a.id ? null : a.id)} aria-label={`${a.name.en} settings`} aria-expanded={settings === a.id}>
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
      {standup && <MeetingRoom agents={data.agents.filter((a) => a.enabled)} lang={lang} serverVoice={data.voice !== "browser"} userName={user?.name ?? "You"} onClose={() => (setStandup(false), setN((x) => x + 1))} />}
    </div>
  );
}
