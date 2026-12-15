import { useEffect, useState } from "react";
import { AlertTriangle, Ban, Check, CheckCheck, Inbox, Loader2, Mail, RotateCcw, Send, Settings2, Undo2, X } from "lucide-react";
import { askConfirm } from "../lib/confirm";
import { useHashParam } from "../lib/hashParams";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Badge, Card, EmptyState, Select, btnGhost, btnPrimary, btnSecondary, btnSm, btnSmPrimary, field, input } from "../lib/ui";

/**
 * Faza 18 — Outreach: red za odobravanje. Nacrti (prve poruke i podsetnici) čekaju člana tima; odobrena poruka ide u
 * red i worker je šalje u radno vreme, uz dnevni limit. Odgovori se razvrstavaju i zaustavljaju podsetnike.
 */
interface Message {
  id: string;
  threadId: string;
  leadId: string;
  step: number;
  toEmail: string;
  toName: string | null;
  lang: string;
  subject: string;
  body: string;
  status: string;
  sentAt: string | null;
  sentVia: string | null;
  followUps: boolean;
  error: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  updatedAt: string;
  leadTitle: string;
  company: string | null;
  consentWarning: string | null;
}
interface Reply {
  id: string;
  leadId: string | null;
  fromEmail: string;
  subject: string | null;
  text: string | null;
  class: string;
  classifiedBy: string | null;
  receivedAt: string;
  handled: boolean;
  leadTitle: string | null;
  company: string | null;
}
type Tab = "draft" | "scheduled" | "sent" | "replies" | "closed" | "optouts" | "settings";

const CLASS: Record<string, [string, "success" | "warning" | "danger" | "accent" | "neutral"]> = {
  interested: ["Interested", "success"],
  later: ["Later", "warning"],
  not_interested: ["Not interested", "neutral"],
  wrong_person: ["Wrong person", "accent"],
  unsubscribe: ["Unsubscribed", "danger"],
  auto_reply: ["Auto-reply", "neutral"],
  bounce: ["Bounced", "danger"],
  other: ["Reply", "accent"],
};
const STEP = (s: number) => (s === 0 ? "First email" : `Follow-up ${s}`);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

function MessageCard({ m, editable, autoSend, onChanged }: { m: Message; editable: boolean; autoSend: boolean; onChanged: () => void }) {
  const [subject, setSubject] = useState(m.subject);
  const [body, setBody] = useState(m.body);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = subject !== m.subject || body !== m.body;
  const act = async (path: string, init?: RequestInit) => {
    setBusy(true);
    setErr(null);
    try {
      if (dirty && m.status === "draft") await teamFetch(`/outreach/messages/${m.id}`, { method: "PATCH", body: JSON.stringify({ subject, body }) });
      if (path) await teamFetch(`/outreach/messages/${m.id}/${path}`, { method: "POST", ...init });
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const draft = m.status === "draft" && editable;
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {m.toName ? `${m.toName} · ` : ""}
          {m.toEmail}
          <Badge>{STEP(m.step)}</Badge>
          <Badge>{m.lang.toUpperCase()}</Badge>
        </span>
      }
      sub={
        <a href={`#/?lead=${m.leadId}`} className="hover:text-fg">
          {m.company ? `${m.company} — ` : ""}
          {m.leadTitle}
        </a>
      }
    >
      {m.consentWarning && m.status === "draft" && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-warning/10 px-3 py-2 text-[13px] text-warning">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {m.consentWarning}
        </p>
      )}
      {draft ? (
        <div className="space-y-2">
          <input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />
          <textarea className={`${field} min-h-[160px] py-2 leading-relaxed`} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" />
          <p className="text-[13px] text-faint">Your signature and a “reply no thanks to stop” line are added when it is sent.</p>
        </div>
      ) : (
        <div className="whitespace-pre-line rounded-lg border border-line bg-bg p-3 text-[15px] leading-relaxed text-muted">
          <div className="mb-1.5 font-medium text-fg">{m.subject}</div>
          {m.body}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
        {m.status === "sent" && <span>Sent {when(m.sentAt)} · {m.sentVia === "manual" ? "by hand" : "from Scoutline"}{m.approvedBy ? ` · approved by ${m.approvedBy}` : ""}</span>}
        {m.status === "approved" && <span>Approved by {m.approvedBy} — goes out in the next sending window</span>}
        {m.error && <span className="text-danger">{m.error}</span>}
        {err && <span className="text-danger">{err}</span>}
        {editable && (
          <div className="ml-auto flex flex-wrap gap-1.5">
            {m.status === "draft" && (
              <>
                <button className={btnSm} disabled={busy} onClick={() => void act("reject")}>
                  <X size={12} /> Reject
                </button>
                <a className={btnSm} href={`mailto:${m.toEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
                  <Mail size={12} /> Open in mail
                </a>
                <button className={btnSm} disabled={busy} onClick={() => void act("sent-manually")} title="You sent it from your own mail: record it as sent">
                  <CheckCheck size={12} /> Sent it myself
                </button>
                {autoSend && (
                  <button className={btnSmPrimary} disabled={busy} onClick={() => void act("approve")}>
                    {busy ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Approve & send
                  </button>
                )}
              </>
            )}
            {m.status === "approved" && (
              <button className={btnSm} disabled={busy} onClick={() => void act("unapprove")}>
                <Undo2 size={12} /> Back to drafts
              </button>
            )}
            {m.status === "sent" && <LogReply id={m.id} onDone={onChanged} />}
          </div>
        )}
      </div>
    </Card>
  );
}

/** Odgovor koji je stigao drugim putem (lični mejl, telefon). */
function LogReply({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [cls, setCls] = useState("interested");
  const [text, setText] = useState("");
  if (!open)
    return (
      <button className={btnSm} onClick={() => setOpen(true)}>
        <Inbox size={12} /> Log a reply
      </button>
    );
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      <Select value={cls} onChange={(e) => setCls(e.target.value)} aria-label="Kind of reply">
        {Object.entries(CLASS)
          .filter(([k]) => k !== "auto_reply")
          .map(([k, [l]]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
      </Select>
      <input className={`${input} flex-1`} placeholder="What they said (optional)" value={text} onChange={(e) => setText(e.target.value)} />
      <button
        className={btnSmPrimary}
        onClick={() =>
          void teamFetch(`/outreach/messages/${id}/reply`, { method: "POST", body: JSON.stringify({ class: cls, text }) }).then(() => {
            setOpen(false);
            onDone();
          })
        }
      >
        Save
      </button>
    </div>
  );
}

function Replies({ editable }: { editable: boolean }) {
  const [items, setItems] = useState<Reply[] | null>(null);
  const load = () => void teamFetch<{ items: Reply[] }>("/outreach/replies").then((d) => setItems(d.items));
  useEffect(load, []);
  if (!items) return <Loader2 size={16} className="animate-spin text-muted" />;
  if (!items.length) return <EmptyState icon={<Inbox size={18} />} title="No replies yet" text="Replies to sent messages appear here and stop the follow-ups." />;
  const patch = (id: string, b: object) => void teamFetch(`/outreach/replies/${id}`, { method: "PATCH", body: JSON.stringify(b) }).then(load);
  return (
    <div className="space-y-2">
      {items.map((r) => (
        <Card
          key={r.id}
          className={r.handled ? "opacity-70" : ""}
          title={
            <span className="flex flex-wrap items-center gap-2">
              {r.fromEmail} <Badge tone={CLASS[r.class]?.[1] ?? "neutral"}>{CLASS[r.class]?.[0] ?? r.class}</Badge>
              <span className="text-[13px] font-normal text-faint">{when(r.receivedAt)}</span>
            </span>
          }
          sub={r.leadId ? <a href={`#/?lead=${r.leadId}`} className="hover:text-fg">{r.company ? `${r.company} — ` : ""}{r.leadTitle}</a> : undefined}
          actions={
            editable && (
              <div className="flex gap-1">
                <Select value={r.class} onChange={(e) => patch(r.id, { class: e.target.value })} aria-label="Change the kind of reply">
                  {Object.entries(CLASS).map(([k, [l]]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
                <button className={btnSm} onClick={() => patch(r.id, { handled: !r.handled })}>
                  {r.handled ? <RotateCcw size={12} /> : <Check size={12} />} {r.handled ? "Reopen" : "Done"}
                </button>
              </div>
            )
          }
        >
          {r.text && <p className="line-clamp-6 whitespace-pre-line text-[15px] text-muted">{r.text}</p>}
        </Card>
      ))}
    </div>
  );
}

function OptOuts({ editable, owner }: { editable: boolean; owner: boolean }) {
  const [items, setItems] = useState<Array<{ value: string; reason: string | null; source: string; createdAt: string }> | null>(null);
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () => void teamFetch<{ items: NonNullable<typeof items> }>("/outreach/opt-outs").then((d) => setItems(d.items));
  useEffect(load, []);
  const add = async () => {
    setErr(null);
    try {
      await teamFetch("/outreach/opt-outs", { method: "POST", body: JSON.stringify({ value }) });
      setValue("");
      load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  return (
    <Card title="Do not contact" sub="Addresses and whole companies (@company.com) that asked not to hear from us. Pending messages to them are cancelled.">
      {editable && (
        <div className="mb-3 flex gap-2">
          <input className={input} placeholder="ana@company.com or @company.com" value={value} onChange={(e) => setValue(e.target.value)} />
          <button className={btnSecondary} disabled={!value.trim()} onClick={() => void add()}>
            <Ban size={13} /> Add
          </button>
        </div>
      )}
      {err && <p className="mb-2 text-[13px] text-danger">{err}</p>}
      <ul>
        {(items ?? []).map((o) => (
          <li key={o.value} className="flex items-center gap-2 border-b border-line py-2 text-[15px] last:border-0">
            <span className="font-medium">{o.value}</span>
            <span className="text-muted">{o.reason ?? ""}</span>
            <Badge>{o.source === "reply" ? "From a reply" : "Added by hand"}</Badge>
            {owner && (
              <button
                className={`${btnGhost} ml-auto h-[34px]`}
                onClick={() => void askConfirm({ title: `Allow messages to ${o.value} again?`, message: "Only do this if it was added by mistake.", confirmLabel: "Remove" }).then((ok) => ok && teamFetch(`/outreach/opt-outs?value=${encodeURIComponent(o.value)}`, { method: "DELETE" }).then(load))}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {items && !items.length && <p className="text-[15px] text-muted">Nobody yet.</p>}
    </Card>
  );
}

function SettingsTab({ owner }: { owner: boolean }) {
  type S = { fromName: string; fromEmail: string; smtpHost: string; smtpPort: number; smtpSecure: boolean; imapHost: string; imapPort: number; user: string; dailyLimit: number; followUpDays: number[]; signature: string; autoSend?: boolean };
  const [data, setData] = useState<{ settings: S; passwordHint: string | null; configured: boolean; sentToday: number; window: string } | null>(null);
  const [s, setS] = useState<S | null>(null);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () =>
    void teamFetch<NonNullable<typeof data>>("/outreach/settings").then((d) => {
      setData(d);
      setS(d.settings);
    });
  useEffect(load, []);
  if (!data || !s) return <Loader2 size={16} className="animate-spin text-muted" />;
  const set = <K extends keyof S>(k: K, v: S[K]) => setS({ ...s, [k]: v });
  const save = async (test = false) => {
    setBusy(true);
    setMsg(null);
    try {
      await teamFetch("/outreach/settings", { method: "PUT", body: JSON.stringify({ ...s, ...(password ? { password } : {}) }) });
      setPassword("");
      if (test) {
        const r = await teamFetch<{ ok: boolean; smtp: string | null; imap: string | null }>("/outreach/settings/test", { method: "POST" });
        setMsg(r.ok ? "Connected: sending (SMTP) and reading replies (IMAP) both work. Nothing was sent." : `SMTP: ${r.smtp ?? "OK"} · IMAP: ${r.imap ?? "OK"}`);
      } else setMsg("Saved.");
      load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const row = "grid gap-1 text-[13px] text-muted sm:grid-cols-[160px_1fr] sm:items-center";
  return (
    <Card
      title="Sending mailbox"
      sub="Use a separate, warmed-up domain so your main email is never at risk."
    >
      <div className="mb-3 flex flex-wrap gap-2 text-[13px]">
        <Badge tone={data.configured ? "success" : "warning"}>{data.configured ? "Ready" : "Not set up — use “Open in mail” + “Sent it myself”"}</Badge>
        <span className="text-muted">
          Sent today: {data.sentToday}/{s.dailyLimit} · window {data.window}
        </span>
      </div>
      <fieldset disabled={!owner} className="space-y-2">
        <label className={row}>Sender name<input className={input} value={s.fromName} onChange={(e) => set("fromName", e.target.value)} /></label>
        <label className={row}>Sender address<input className={input} value={s.fromEmail} onChange={(e) => set("fromEmail", e.target.value)} placeholder="hello@your-outreach-domain.com" /></label>
        <label className={row}>Login user<input className={input} value={s.user} onChange={(e) => set("user", e.target.value)} placeholder="usually the same address" /></label>
        <label className={row}>
          Password
          <input className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={data.passwordHint ? `saved (${data.passwordHint}) — leave empty to keep` : "app password for SMTP/IMAP"} autoComplete="new-password" />
        </label>
        <label className={row}>
          SMTP
          <span className="flex gap-2">
            <input className={input} value={s.smtpHost} onChange={(e) => set("smtpHost", e.target.value)} placeholder="smtp.gmail.com" />
            <input className={`${input} w-[90px]`} type="number" value={s.smtpPort} onChange={(e) => set("smtpPort", Number(e.target.value))} />
            <label className="flex items-center gap-1 whitespace-nowrap">
              <input type="checkbox" checked={s.smtpSecure} onChange={(e) => set("smtpSecure", e.target.checked)} /> TLS
            </label>
          </span>
        </label>
        <label className={row}>
          IMAP (replies)
          <span className="flex gap-2">
            <input className={input} value={s.imapHost} onChange={(e) => set("imapHost", e.target.value)} placeholder="imap.gmail.com" />
            <input className={`${input} w-[90px]`} type="number" value={s.imapPort} onChange={(e) => set("imapPort", Number(e.target.value))} />
          </span>
        </label>
        <label className="flex items-start gap-2 text-[15px] sm:col-span-2">
          <input type="checkbox" className="mt-1" disabled={!owner} checked={s.autoSend === true} onChange={(e) => set("autoSend", e.target.checked)} />
          <span>
            Send approved messages automatically from this mailbox
            <span className="block text-[13px] text-muted">Off: every message is sent by hand (“Open in mail”, then “Sent it myself”). Reading replies works either way.</span>
          </span>
        </label>
        <label className={row}>Per day (max)<input className={`${input} w-[90px]`} type="number" min={1} max={100} value={s.dailyLimit} onChange={(e) => set("dailyLimit", Number(e.target.value))} /></label>
        <label className={row}>
          Follow-up drafts after
          <span className="flex items-center gap-2">
            {[0, 1].map((i) => (
              <input key={i} className={`${input} w-[70px]`} type="number" min={1} max={60} value={s.followUpDays[i] ?? ""} onChange={(e) => set("followUpDays", Object.assign([...s.followUpDays], { [i]: Number(e.target.value) }))} />
            ))}
            days (each needs approval)
          </span>
        </label>
        <label className={row}>Signature<textarea className={`${field} min-h-[70px] py-2`} value={s.signature} onChange={(e) => set("signature", e.target.value)} placeholder={"Aleksa\nAcme Studio · acme.rs"} /></label>
      </fieldset>
      {owner && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button className={btnPrimary} disabled={busy} onClick={() => void save()}>
            Save
          </button>
          <button className={btnSecondary} disabled={busy} onClick={() => void save(true)}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Settings2 size={13} />} Save & test connection
          </button>
          {msg && <span className="text-[13px] text-muted">{msg}</span>}
        </div>
      )}
      {!owner && <p className="mt-2 text-[13px] text-faint">Only the workspace owner can change the mailbox.</p>}
    </Card>
  );
}

export function OutreachPage() {
  const user = useSessionUser();
  const editable = canEdit(user);
  const owner = !user || user.role === "owner";
  const [tab, setTab] = useHashParam<Tab>("tab", "draft", ["draft", "scheduled", "sent", "replies", "closed", "optouts", "settings"]);
  const [data, setData] = useState<{ items: Message[]; counts: Record<string, number> } | null>(null);
  const [n, setN] = useState(0);
  const listTab = tab === "draft" || tab === "scheduled" || tab === "sent" || tab === "closed";
  // Slanje je ručno dok vlasnik ne uključi automatsko (Outreach → Settings)
  const [autoSend, setAutoSend] = useState(false);
  useEffect(() => {
    void teamFetch<{ autoSend?: boolean }>("/outreach/settings").then((d) => setAutoSend(d.autoSend === true)).catch(() => setAutoSend(false));
  }, [tab]);
  useEffect(() => {
    setData(null);
    void teamFetch<NonNullable<typeof data>>(`/outreach/queue?status=${listTab ? tab : "draft"}`).then(setData);
  }, [tab, n, listTab]);
  const tabs: Array<[Tab, string, number | undefined]> = [
    ["draft", "To approve", data?.counts.draft],
    ["scheduled", "Scheduled", data?.counts.scheduled],
    ["sent", "Sent", data?.counts.sent],
    ["replies", "Replies", data?.counts.replies],
    ["closed", "Closed", undefined],
    ["optouts", "Do not contact", undefined],
    ["settings", "Settings", undefined],
  ];
  return (
    <div className="mx-auto max-w-[980px] space-y-4">
      <div className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0">
        {tabs.map(([k, l, c]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`inline-flex h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[15px] ${tab === k ? "bg-surface-2 font-medium text-fg ring-1 ring-line" : "text-muted hover:text-fg"}`}>
            {l}
            {c ? <span className="rounded-full bg-accent-soft px-1.5 text-[12px] text-accent">{c}</span> : null}
          </button>
        ))}
      </div>
      {listTab &&
        (!data ? (
          <Loader2 size={16} className="animate-spin text-muted" />
        ) : !data.items.length ? (
          <EmptyState
            icon={<Send size={18} />}
            title={tab === "draft" ? "Nothing waiting for approval" : "Nothing here"}
            text={tab === "draft" ? "Open a lead, find its contacts and use “Prepare email”. Follow-up drafts appear here by themselves." : undefined}
          />
        ) : (
          <div className="space-y-3">
            {data.items.map((m) => (
              <MessageCard key={`${m.id}-${m.updatedAt}`} m={m} editable={editable} autoSend={autoSend} onChanged={() => setN((x) => x + 1)} />
            ))}
          </div>
        ))}
      {tab === "replies" && <Replies editable={editable} />}
      {tab === "optouts" && <OptOuts editable={editable} owner={owner} />}
      {tab === "settings" && <SettingsTab owner={owner} />}
    </div>
  );
}
