import { useEffect, useMemo, useState } from "react";
import { CalendarCheck, Check, CheckCircle2, ChevronDown, FileText, FolderPlus, Loader2, Quote, RefreshCcw, Trash2, Upload, X } from "lucide-react";
import type { MeetingItem, MeetingResult, NextStep } from "@radar/shared";
import { cleanTranscript } from "@radar/shared";
import { useLeads } from "../lib/api";
import { askConfirm } from "../lib/confirm";
import { getHashParam, useOptionalHashParam } from "../lib/hashParams";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Badge, Card, EmptyState, Segmented, btnPrimary, btnSecondary, btnSm, btnSmPrimary, field, input } from "../lib/ui";
import { VoiceButton } from "../lib/voice";

/**
 * Faza 19 — Meetings: transkript (zalepljen, fajl .txt/.vtt/.srt ili diktiran glasom) → zaključci sa citatima iz
 * transkripta. Neproverena stavka (citat nije nađen) je jasno označena. Odatle: primena na lead, nacrt ponude,
 * projekat sa taskovima u Delivery-ju.
 */
interface Row {
  id: string;
  leadId: string | null;
  title: string;
  heldAt: string;
  status: string;
  appliedAt: string | null;
  steps: number;
  leadTitle: string | null;
  company: string | null;
}
interface Meeting extends Omit<Row, "steps"> {
  participants: string | null;
  transcript: string;
  result: MeetingResult | null;
  proposal: string | null;
  error: string | null;
  leadStatus: string | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function LeadPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { leads } = useLeads();
  const [q, setQ] = useState("");
  const chosen = leads?.find((l) => l.id === value);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? (leads ?? []).filter((l) => `${l.title} ${l.company}`.toLowerCase().includes(t)).slice(0, 8) : [];
  }, [q, leads]);
  if (chosen)
    return (
      <div className="flex items-center gap-2 rounded-lg border border-line bg-bg px-3 py-1.5 text-[15px]">
        <span className="truncate">
          {chosen.company ? `${chosen.company} — ` : ""}
          {chosen.title}
        </span>
        <button className="ml-auto text-muted hover:text-fg" onClick={() => onChange("")} aria-label="Unlink lead">
          <X size={13} />
        </button>
      </div>
    );
  return (
    <div className="relative">
      <input className={input} placeholder="Link to a lead (search by company or title) — optional" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full rounded-lg border border-line bg-surface py-1 shadow-float">
          {list.map((l) => (
            <li key={l.id}>
              <button className="block w-full truncate px-3 py-1.5 text-left text-[15px] hover:bg-surface-2" onClick={() => (onChange(l.id), setQ(""))}>
                {l.company ? `${l.company} — ` : ""}
                {l.title}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function NewMeeting({ onCreated }: { onCreated: (id: string) => void }) {
  const [title, setTitle] = useState("");
  const [leadId, setLeadId] = useState(() => getHashParam("lead") ?? "");
  const [heldAt, setHeldAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [participants, setParticipants] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState<"paste" | "file" | "voice">("paste");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const readFile = async (f: File) => {
    if (f.size > 2_000_000) return setErr("The file is too large (max 2 MB of text).");
    setText(cleanTranscript(await f.text()));
    setSource("file");
    if (!title) setTitle(f.name.replace(/\.(txt|vtt|srt|md)$/i, ""));
  };
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await teamFetch<{ id: string }>("/meetings", { method: "POST", body: JSON.stringify({ title, leadId: leadId || undefined, heldAt, participants, transcript: text, source }) });
      onCreated(r.id);
      setText("");
      setTitle("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="New meeting" sub="Paste the transcript (Zoom, Meet, Teams, Fathom, Fireflies), upload a .txt / .vtt / .srt file, or dictate your notes right after the call.">
      <div className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-[1fr_150px]">
          <input className={input} placeholder="Title, e.g. Intro call with Zühlke" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className={input} type="date" value={heldAt} onChange={(e) => setHeldAt(e.target.value)} aria-label="Date" />
        </div>
        <LeadPicker value={leadId} onChange={setLeadId} />
        <input className={input} placeholder="Participants (optional), e.g. Ana Jovanović (CTO), Marko" value={participants} onChange={(e) => setParticipants(e.target.value)} />
        <div className="relative">
          <textarea className={`${field} min-h-[160px] py-2 pr-24 leading-relaxed`} placeholder="Transcript or notes…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Transcript" />
          <VoiceButton
            value={text}
            onChange={(v) => {
              setText(v);
              setSource("voice");
            }}
            className="absolute right-2 top-2"
            size="sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className={`${btnSecondary} cursor-pointer`}>
            <Upload size={13} /> Upload file
            <input type="file" accept=".txt,.vtt,.srt,.md,text/plain,text/vtt" className="hidden" onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
          </label>
          <span className="text-[13px] text-faint">{text ? `${text.length.toLocaleString("en")} characters` : ""}</span>
          <button className={`${btnPrimary} ml-auto`} disabled={busy || text.trim().length < 40} onClick={() => void submit()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <CalendarCheck size={14} />} Extract notes
          </button>
        </div>
        {err && <p className="text-[13px] text-danger">{err}</p>}
      </div>
    </Card>
  );
}

function Item({ it, extra }: { it: MeetingItem; extra?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="py-1 text-[15px]">
      <div className="flex items-start gap-1.5">
        <span className="flex-1">{it.text}</span>
        {extra}
        {it.quote && (
          <button className="shrink-0 text-faint hover:text-fg" onClick={() => setOpen((v) => !v)} aria-label="Show the quote" title="Show what was said">
            <Quote size={12} />
          </button>
        )}
        {it.verified ? (
          <span title="The quote was found in the transcript">
            <CheckCircle2 size={13} className="shrink-0 text-success" />
          </span>
        ) : (
          <Badge tone="warning">Unverified</Badge>
        )}
      </div>
      {open && it.quote && <p className="mt-0.5 border-l-2 border-line pl-2 text-[13px] italic text-muted">“{it.quote}”</p>}
    </li>
  );
}

function Section({ title, items }: { title: string; items: MeetingItem[] }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="mb-0.5 text-[13px] uppercase tracking-wider text-faint">{title}</div>
      <ul>
        {items.map((it, i) => (
          <Item key={i} it={it} />
        ))}
      </ul>
    </div>
  );
}

function MeetingView({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const user = useSessionUser();
  const editable = canEdit(user);
  const [m, setM] = useState<Meeting | null>(null);
  const [n, setN] = useState(0);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [lang, setLang] = useState<"en" | "de" | "sr">("en");
  const [asEmail, setAsEmail] = useState(true);
  const [showT, setShowT] = useState(false);
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      const d = await teamFetch<{ meeting: Meeting }>(`/meetings/${id}`).catch(() => null);
      if (stop || !d) return;
      setM(d.meeting);
      if (d.meeting.status === "processing") t = setTimeout(load, 2500);
      else if (d.meeting.result) setPicked(new Set(d.meeting.result.nextSteps.map((s, i) => (s.owner !== "client" ? i : -1)).filter((i) => i >= 0)));
    };
    void load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [id, n]);
  if (!m) return <Card><Loader2 size={16} className="animate-spin text-muted" /></Card>;
  const r = m.result;
  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const out = await fn();
      if (out) setMsg(out);
      setN((x) => x + 1);
      onChanged();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const createProject = () =>
    run("project", async () => {
      if (!m.leadId) throw new Error("Link the meeting to a lead first.");
      const steps = (r?.nextSteps ?? []).filter((_, i) => picked.has(i));
      const { project } = await teamFetch<{ project: { id: string } }>(`/delivery/from-lead/${m.leadId}`, { method: "POST", body: "{}" });
      for (const s of steps)
        await teamFetch("/delivery/issues", {
          method: "POST",
          body: JSON.stringify({ projectId: project.id, title: s.text.slice(0, 300), description: `From meeting “${m.title}” (${day(m.heldAt)})${s.quote ? `\n\n> ${s.quote}` : ""}`, dueDate: s.due ?? undefined, labels: ["meeting"] }),
        });
      window.location.hash = `#/delivery/projects/${project.id}`;
    });
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {m.title}
          <span className="text-[15px] font-normal text-muted">{day(m.heldAt)}</span>
          {m.status === "processing" && <Badge tone="accent">Processing…</Badge>}
          {m.status === "failed" && <Badge tone="danger">Failed</Badge>}
          {m.appliedAt && <Badge tone="success">Applied to lead</Badge>}
        </span>
      }
      sub={
        m.leadId ? (
          <a href={`#/?lead=${m.leadId}`} className="hover:text-fg">
            {m.company ? `${m.company} — ` : ""}
            {m.leadTitle}
          </a>
        ) : (
          "Not linked to a lead"
        )
      }
      actions={
        <div className="flex gap-1">
          {editable && m.status !== "processing" && (
            <button className={btnSm} onClick={() => void run("again", async () => void (await teamFetch(`/meetings/${id}/process`, { method: "POST" })))} title="Extract again">
              <RefreshCcw size={12} />
            </button>
          )}
          {editable && (
            <button
              className={btnSm}
              aria-label="Delete meeting"
              onClick={() => void askConfirm({ title: "Delete this meeting?", message: "The transcript and notes are removed.", confirmLabel: "Delete", danger: true }).then(async (ok) => {
                if (!ok) return;
                await teamFetch(`/meetings/${id}`, { method: "DELETE" });
                onChanged();
                onClose();
              })}
            >
              <Trash2 size={12} />
            </button>
          )}
          <button className={btnSm} onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        </div>
      }
    >
      {m.status === "processing" && (
        <p className="flex items-center gap-2 text-[15px] text-muted">
          <Loader2 size={14} className="animate-spin" /> Reading the transcript… usually under a minute.
        </p>
      )}
      {m.error && <p className="mb-3 rounded-lg bg-warning/10 px-3 py-2 text-[13px] text-warning">{m.error}</p>}
      {r && (
        <div className="space-y-4">
          {r.summary && <p className="text-[16px] leading-relaxed">{r.summary}</p>}
          <div className="flex flex-wrap gap-2 text-[13px]">
            {r.budget && <Badge tone={r.budget.verified ? "success" : "warning"}>Budget: {r.budget.text}</Badge>}
            {r.timeline && <Badge tone={r.timeline.verified ? "success" : "warning"}>Timeline: {r.timeline.text}</Badge>}
            {r.sentiment !== "unknown" && <Badge tone={r.sentiment === "positive" ? "success" : r.sentiment === "negative" ? "danger" : "neutral"}>Mood: {r.sentiment}</Badge>}
            <span className="text-faint">{r.extractedBy === "rules" ? "Extracted by rules" : `Extracted by ${r.extractedBy.replace(/^ai:/, "")}`}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Section title="Decisions" items={r.decisions} />
            <Section title="Requirements" items={r.requirements} />
            <Section title="Concerns" items={r.objections} />
            <Section title="Risks" items={r.risks} />
          </div>
          {r.nextSteps.length > 0 && (
            <div>
              <div className="mb-0.5 text-[13px] uppercase tracking-wider text-faint">Next steps</div>
              <ul>
                {r.nextSteps.map((s: NextStep, i) => (
                  <Item
                    key={i}
                    it={s}
                    extra={
                      <span className="flex shrink-0 items-center gap-1.5">
                        <Badge tone={s.owner === "us" ? "accent" : "neutral"}>{s.owner === "us" ? "Us" : s.owner === "client" ? "Client" : "?"}</Badge>
                        {s.due && <span className="text-[13px] text-muted">{s.due}</span>}
                        {editable && (
                          <input type="checkbox" checked={picked.has(i)} onChange={(e) => setPicked((p) => (e.target.checked ? new Set(p).add(i) : (p.delete(i), new Set(p))))} aria-label="Include as a task" />
                        )}
                      </span>
                    }
                  />
                ))}
              </ul>
            </div>
          )}
          {!r.summary && !r.nextSteps.length && !r.decisions.length && <p className="text-[15px] text-muted">Nothing clear was found in the transcript.</p>}

          {editable && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <button className={btnSmPrimary} disabled={!!busy || !m.leadId} onClick={() => void run("apply", async () => {
                const x = await teamFetch<{ followUpAt: string | null }>(`/meetings/${id}/apply`, { method: "POST" });
                return `Lead updated${x.followUpAt ? ` · follow-up ${new Date(x.followUpAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}.`;
              })} title="Lead → Meeting, summary into its history, reminder for our first next step">
                {busy === "apply" ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Apply to lead
              </button>
              <button className={btnSm} disabled={!!busy || !m.leadId} onClick={() => void createProject()} title="Won the work: client + project in Delivery, checked next steps become tasks">
                {busy === "project" ? <Loader2 size={12} className="animate-spin" /> : <FolderPlus size={12} />} Create project ({picked.size} tasks)
              </button>
              <span className="ml-auto flex items-center gap-1.5">
                <Segmented value={lang} onChange={setLang} options={[["en", "EN"], ["de", "DE"], ["sr", "SR"]]} />
                <label className="flex items-center gap-1 text-[13px] text-muted" title="Also put it as the lead's email draft (Outreach → Prepare email)">
                  <input type="checkbox" checked={asEmail} disabled={!m.leadId} onChange={(e) => setAsEmail(e.target.checked)} /> as lead email
                </label>
                <button className={btnSm} disabled={!!busy} onClick={() => void run("proposal", async () => void (await teamFetch(`/meetings/${id}/proposal`, { method: "POST", body: JSON.stringify({ lang, useAsEmail: asEmail && !!m.leadId }) })))}>
                  {busy === "proposal" ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />} Draft proposal
                </button>
              </span>
              {!m.leadId && <span className="w-full text-[13px] text-faint">Link the meeting to a lead to apply it, create a project or use the proposal as an email.</span>}
            </div>
          )}
          {msg && <p className="text-[13px] text-muted">{msg}</p>}
          {m.proposal && (
            <div>
              <div className="mb-1 flex items-center text-[13px] uppercase tracking-wider text-faint">
                Proposal draft
                <button className="ml-auto normal-case tracking-normal text-muted hover:text-fg" onClick={() => void navigator.clipboard.writeText(m.proposal!)}>
                  Copy
                </button>
              </div>
              <div className="whitespace-pre-line rounded-lg border border-line bg-bg p-3 text-[15px] leading-relaxed text-muted">{m.proposal}</div>
            </div>
          )}
        </div>
      )}
      <div className="mt-3">
        <button className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg" onClick={() => setShowT((v) => !v)}>
          <ChevronDown size={12} className={showT ? "rotate-180" : ""} /> Transcript{m.participants ? ` · ${m.participants}` : ""}
        </button>
        {showT && <pre className="mt-1 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-2 text-[13px] text-muted">{m.transcript}</pre>}
      </div>
    </Card>
  );
}

export function MeetingsPage() {
  const user = useSessionUser();
  const [open, setOpen] = useOptionalHashParam("meeting");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    void teamFetch<{ items: Row[] }>("/meetings").then((d) => setRows(d.items)).catch(() => setRows([]));
  }, [n]);
  return (
    <div className="mx-auto max-w-[980px] space-y-4">
      {canEdit(user) && <NewMeeting onCreated={(id) => (setOpen(id), setN((x) => x + 1))} />}
      {open && <MeetingView key={open} id={open} onClose={() => setOpen(null)} onChanged={() => setN((x) => x + 1)} />}
      {rows && !rows.length ? (
        <EmptyState icon={<CalendarCheck size={18} />} title="No meetings yet" text="After a call, paste the transcript here: you get decisions, concerns and next steps, each with the sentence it came from." />
      ) : (
        rows && (
          <Card title="Meetings">
            <ul>
              {rows.map((r) => (
                <li key={r.id}>
                  <button className="flex w-full items-center gap-2 border-b border-line py-2 text-left text-[15px] hover:bg-surface-2" onClick={() => setOpen(r.id)}>
                    <span className="truncate font-medium">{r.title}</span>
                    {r.company && <span className="truncate text-muted">{r.company}</span>}
                    {r.status === "processing" && <Badge tone="accent">Processing</Badge>}
                    {r.status === "failed" && <Badge tone="danger">Failed</Badge>}
                    {r.appliedAt && <Badge tone="success">Applied</Badge>}
                    {r.steps > 0 && <span className="text-[13px] text-muted">{r.steps} next steps</span>}
                    <span className="ml-auto shrink-0 text-[13px] text-faint">{day(r.heldAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )
      )}
    </div>
  );
}
