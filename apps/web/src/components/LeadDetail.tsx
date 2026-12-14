import { LeadTalent } from "./LeadTalent";
import { SaveButton } from "./SaveButton";
import { savedByLabel, since } from "../lib/saved";
import { useEffect, useState } from "react";
import { Bookmark, AlarmClock, AtSign, Check, Copy, ExternalLink, Loader2, Mail, Search, Send, Sparkles, X } from "lucide-react";
import { teamFetch } from "../lib/team";
import { Segmented } from "../lib/ui";
import type { UiLead } from "../data/demo";
import { ScoreRing, TypeBadge, daysLeft, flag, timeAgo } from "./ui";
import { NotesPanel, StatusBar } from "./LeadCrm";

function Signal({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="rounded-lg border border-line bg-bg px-2.5 py-2">
      <div className="text-[13px] text-faint">{label}</div>
      <div className={`text-[15px] font-medium ${ok ? "text-success" : ""}`}>{value}</div>
    </div>
  );
}

function Label({ children, ai, rules }: { children: React.ReactNode; ai?: boolean; rules?: boolean }) {
  return (
    <div className="mb-2 flex items-center text-[13px] uppercase tracking-wider text-faint">
      {children}
      {ai && !rules && (
        <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 text-[12px] normal-case tracking-normal text-accent">
          <Sparkles size={10} /> AI
        </span>
      )}
      {ai && rules && (
        <span className="ml-1.5 inline-flex items-center rounded-full bg-surface-2 px-2 text-[12px] normal-case tracking-normal text-muted ring-1 ring-line ring-inset">
          Rules
        </span>
      )}
    </div>
  );
}

/** Isti oglas iz drugih izvora (sakriveni duplikati). */
function AlsoOn({ id }: { id: string }) {
  const [rows, setRows] = useState<Array<{ id: string; source: string; url: string | null }>>([]);
  useEffect(() => {
    setRows([]);
    teamFetch<{ related: Array<{ id: string; source: string; url: string | null }> }>(`/leads/${id}/related`)
      .then((d) => setRows(d.related))
      .catch(() => undefined);
  }, [id]);
  if (!rows.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
      <span className="text-faint">Also on</span>
      {rows.map((r) =>
        r.url ? (
          <a key={r.id} href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg">
            {r.source} <ExternalLink size={10} />
          </a>
        ) : (
          <span key={r.id}>{r.source}</span>
        ),
      )}
    </div>
  );
}

/** Faza 17: kontakt firme — poslednja pretraga za ovaj lead i dugme koje otvara Contacts sa imenom i domenom. */
function FindContacts({ lead }: { lead: UiLead }) {
  const [hint, setHint] = useState<{ company: string; domain: string | null; latest: { id: string; label: string; total: number; terminal: boolean } | null } | null>(null);
  useEffect(() => {
    setHint(null);
    teamFetch<NonNullable<typeof hint>>(`/leads/${lead.id}/contact-hint`)
      .then(setHint)
      .catch(() => undefined);
  }, [lead.id]);
  const company = hint?.company || lead.company;
  const params = new URLSearchParams({ q: company, lead: lead.id, ...(hint?.domain ? { domain: hint.domain } : {}) });
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="mr-1 inline-flex items-center gap-1 text-faint">
        <AtSign size={13} /> Contacts
      </span>
      {hint?.latest && (
        <a href={`#/contacts?search=${hint.latest.id}`} className="inline-flex h-[34px] items-center rounded-md border border-line bg-surface px-2.5 text-muted hover:bg-surface-2 hover:text-fg">
          {hint.latest.label}
          {hint.latest.total ? ` · ${hint.latest.total} addresses` : ""}
        </a>
      )}
      <a href={`#/contacts?${params}`} className="inline-flex h-[34px] items-center gap-1 rounded-md bg-accent-soft px-2.5 font-medium text-accent hover:opacity-90" title="Find the company's published business addresses (free sources only)">
        <Search size={12} /> Find contacts
      </a>
    </div>
  );
}

/**
 * Faza 18: javljanje sa leada — kontakt iz pretrage kontakata (ili ručno), poruka iz predloga iznad, nacrt ide u red
 * za odobravanje (Outreach). Ovde se ništa ne šalje.
 */
function LeadOutreach({ lead }: { lead: UiLead }) {
  type Data = {
    messages: Array<{ id: string; step: number; toEmail: string; status: string; sentAt: string | null }>;
    replies: Array<{ id: string; class: string; fromEmail: string }>;
    contacts: Array<{ email: string; confidence: string }>;
    consentWarning: string | null;
  };
  const [data, setData] = useState<Data | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = () =>
    void teamFetch<Data>(`/leads/${lead.id}/outreach`)
      .then((d) => {
        setData(d);
        setTo((t) => t || d.contacts[0]?.email || "");
      })
      .catch(() => undefined);
  useEffect(() => {
    setData(null);
    setTo("");
    setMsg(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id]);
  const prepare = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const lang = lead.country === "RS" || lead.country === "BA" || lead.country === "ME" ? "sr" : lead.country === "DE" || lead.country === "AT" ? "de" : "en";
      await teamFetch("/outreach/messages", { method: "POST", body: JSON.stringify({ leadId: lead.id, toEmail: to, lang, subject: lead.email.subject, body: lead.email.body }) });
      setMsg("Draft added — approve it in Outreach.");
      load();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!data) return null;
  const STATUS: Record<string, string> = { draft: "waiting for approval", approved: "scheduled", sent: "sent", failed: "failed", rejected: "rejected", cancelled: "stopped" };
  return (
    <div className="mt-[18px]">
      <Label>Outreach</Label>
      {data.consentWarning && <p className="mb-2 rounded-lg bg-warning/10 px-2.5 py-1.5 text-[13px] text-warning">{data.consentWarning}</p>}
      {data.messages.length > 0 && (
        <ul className="mb-2 space-y-0.5 text-[13px] text-muted">
          {data.messages.map((m) => (
            <li key={m.id}>
              {m.step === 0 ? "Email" : `Follow-up ${m.step}`} to {m.toEmail} · {STATUS[m.status] ?? m.status}
              {m.sentAt ? ` ${new Date(m.sentAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}
            </li>
          ))}
          {data.replies.map((r) => (
            <li key={r.id} className="font-medium text-success">
              Reply from {r.fromEmail} · {r.class.replace("_", " ")}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          list={`contacts-${lead.id}`}
          className="h-[34px] min-w-0 flex-1 rounded-md border border-line bg-bg px-2 text-[13px] outline-none focus:border-accent/60"
          placeholder={data.contacts.length ? "Recipient" : "Recipient — or use Find contacts above"}
          value={to}
          onChange={(e) => setTo(e.target.value.trim())}
          aria-label="Recipient"
        />
        <datalist id={`contacts-${lead.id}`}>
          {data.contacts.map((c) => (
            <option key={c.email} value={c.email} />
          ))}
        </datalist>
        <button onClick={() => void prepare()} disabled={busy || !to} className="inline-flex h-[34px] items-center gap-1 rounded-md bg-accent-soft px-2.5 text-[13px] font-medium text-accent hover:opacity-90 disabled:opacity-50" title="Adds the suggested email above as a draft to the approval queue">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Prepare email
        </button>
        <a href="#/outreach" className="text-[13px] text-faint hover:text-fg">
          Outreach →
        </a>
        <a href={`#/meetings?lead=${lead.id}`} className="text-[13px] text-faint hover:text-fg">
          Add meeting →
        </a>
      </div>
      {msg && <p className="mt-1 text-[13px] text-muted">{msg}</p>}
    </div>
  );
}

/** Podsetnik „javi se ponovo“: sutra / 3 dana / nedelja / datum. Kad stigne — Telegram i zvonce. */
function FollowUp({ lead, onUpdated }: { lead: UiLead; onUpdated: (l: UiLead) => void }) {
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(false);
  const set = async (at: Date | null) => {
    setBusy(true);
    try {
      const r = await teamFetch<{ followUpAt: string | null }>(`/leads/${lead.id}/follow-up`, { method: "PATCH", body: JSON.stringify({ at: at?.toISOString() ?? null }) });
      onUpdated({ ...lead, followUpAt: r.followUpAt });
    } finally {
      setBusy(false);
    }
  };
  const inDays = (d: number) => {
    const x = new Date();
    x.setDate(x.getDate() + d);
    x.setHours(9, 0, 0, 0);
    return x;
  };
  const at = lead.followUpAt ? new Date(lead.followUpAt) : null;
  const due = at && at.getTime() <= Date.now();
  const chip = "inline-flex h-[34px] items-center rounded-md border border-line bg-surface px-2.5 text-[13px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-50";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5">
      <span className={`mr-1 inline-flex items-center gap-1 text-[13px] ${due ? "font-medium text-warning" : "text-faint"}`}>
        <AlarmClock size={13} /> {at ? `${due ? "Follow up now" : "Follow up"} · ${at.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Follow up"}
      </span>
      {at ? (
        <button onClick={() => void set(null)} disabled={busy} className={chip} aria-label="Clear the reminder">
          {busy ? <Loader2 size={12} className="animate-spin" /> : <X size={12} />} <span className="ml-1">Clear</span>
        </button>
      ) : (
        <>
          {([["Tomorrow", 1], ["3 days", 3], ["1 week", 7]] as const).map(([l, d]) => (
            <button key={l} onClick={() => void set(inDays(d))} disabled={busy} className={chip}>
              {l}
            </button>
          ))}
          {pick ? (
            <input
              type="date"
              autoFocus
              aria-label="Pick a date"
              className={`${chip} w-[132px] bg-bg`}
              min={new Date().toISOString().slice(0, 10)}
              onBlur={() => setPick(false)}
              onChange={(e) => e.target.value && void set(new Date(`${e.target.value}T09:00:00`))}
            />
          ) : (
            <button onClick={() => setPick(true)} disabled={busy} className={chip}>
              Date…
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function LeadDetail({ lead, live, onUpdated }: { lead: UiLead; live: boolean; onUpdated: (l: UiLead) => void }) {
  const [copied, setCopied] = useState(false);
  const [kind, setKind] = useState<"email" | "proposal">("email");
  const [lang, setLang] = useState<"en" | "sr">(() => (lead.country === "RS" || lead.country === "BA" || lead.country === "ME" ? "sr" : "en"));
  const [drafting, setDrafting] = useState(false);
  const [draftErr, setDraftErr] = useState<string | null>(null);
  useEffect(() => {
    setLang(lead.country === "RS" || lead.country === "BA" || lead.country === "ME" ? "sr" : "en");
    setDraftErr(null);
  }, [lead.id, lead.country]);
  const draft = async () => {
    setDrafting(true);
    setDraftErr(null);
    try {
      const r = await teamFetch<{ subject: string; body: string }>(`/leads/${lead.id}/draft`, { method: "POST", body: JSON.stringify({ kind, lang }) });
      onUpdated({ ...lead, email: { subject: r.subject, body: r.body } });
    } catch (e) {
      setDraftErr((e as Error).message);
    } finally {
      setDrafting(false);
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(`${lead.email.subject}\n\n${lead.email.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <aside className="rounded-xl border border-line bg-surface p-[18px] shadow-float xl:sticky xl:top-[72px]">
      <div className="flex items-start gap-3">
        <ScoreRing score={lead.score} size={64} stroke={5} />
        <div className="min-w-0 flex-1">
          {lead.leadType && (
            <div className="mb-1">
              <TypeBadge type={lead.leadType} engagement={lead.engagement} />
            </div>
          )}
          <div className="text-base font-semibold leading-snug tracking-tight">{lead.title}</div>
          <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-1 text-[15px] text-muted">
            <span>{lead.company}</span>
            <span>
              {flag(lead.country)} {lead.city}
            </span>
            <span>
              {lead.source} · {timeAgo(lead.postedMinutesAgo)}
            </span>
          </div>
        </div>
        {live && <SaveButton lead={lead} onUpdated={onUpdated} icon className="-mr-1.5 -mt-1" />}
      </div>
      {lead.savedAt && (
        <div className="mt-3 flex items-start gap-2 rounded-lg bg-accent-soft px-3 py-2 text-[13px] text-muted">
          <Bookmark size={14} fill="currentColor" className="mt-0.5 shrink-0 text-accent" />
          <span>
            Saved by <b className="font-medium text-fg">{savedByLabel(lead.savedBy).name}</b>
            {savedByLabel(lead.savedBy).agent ? " (agent)" : ""} · {since(lead.savedAt)}
            {lead.savedNote ? ` — ${lead.savedNote}` : ""}
          </span>
        </div>
      )}

      {live && <AlsoOn id={lead.id} />}
      <StatusBar lead={lead} live={live} onUpdated={onUpdated} />
      {live && <FollowUp lead={lead} onUpdated={onUpdated} />}
      {live && lead.company && <FindContacts lead={lead} />}
      {live && <LeadTalent leadId={lead.id} leadTitle={lead.title} country={lead.country} onLeadWon={() => onUpdated({ ...lead, status: "won" })} />}

      <div className="mt-[18px]">
        <Label>Signals</Label>
        <div className="grid grid-cols-2 gap-2">
          <Signal label="Budget" value={lead.budgetLabel} />
          <Signal label="Remote" value={lead.remoteOk === true || lead.remoteOk === undefined ? `${lead.remote} ✓` : lead.remote} ok={lead.remoteOk === true || lead.remoteOk === undefined} />
          <Signal label={lead.companySize ? "Company size" : "Market"} value={lead.companySize ?? (lead.tier === "DOMESTIC" ? "Domestic" : (lead.tier ?? "Unknown"))} />
          {lead.deadline ? (
            <Signal
              label="Deadline"
              value={`${new Date(lead.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · ${(() => {
                const d = daysLeft(lead.deadline) ?? 0;
                return d < 0 ? "closed" : d === 0 ? "today" : `${d} days left`;
              })()}`}
              ok={(daysLeft(lead.deadline) ?? 0) > 14}
            />
          ) : (
            <Signal label="Urgency" value={lead.urgency} />
          )}
        </div>
      </div>

      <div className="mt-[18px]">
        <Label ai rules={lead.scoredBy === "rules"}>Why it fits</Label>
        <ul className="ml-4 list-disc space-y-1 text-[15px] leading-relaxed text-muted">
          {lead.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      </div>

      <div className="mt-[18px]">
        <Label ai rules={lead.scoredBy === "rules"}>Suggested first email</Label>
        {live && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <Segmented value={kind} onChange={setKind} options={[["email", "Email"], ["proposal", "Proposal"]]} />
            <Segmented value={lang} onChange={setLang} options={[["en", "EN"], ["sr", "SR"]]} />
            <button onClick={() => void draft()} disabled={drafting} className="ml-auto inline-flex h-[34px] items-center gap-1.5 rounded-md bg-accent-soft px-2.5 text-[13px] font-medium text-accent hover:opacity-90 disabled:opacity-60" title="Write it again from the lead and your organization (free AI models)">
              {drafting ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />} Write with AI
            </button>
          </div>
        )}
        {draftErr && <p className="mb-2 text-[13px] text-danger">{draftErr}</p>}
        <div className={`whitespace-pre-line rounded-[10px] border border-line bg-bg p-3 text-[15px] leading-relaxed text-muted ${drafting ? "opacity-50" : ""}`}>
          <div className="mb-1.5 font-medium text-fg">{lead.email.subject}</div>
          {lead.email.body}
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <button onClick={copy} className="inline-flex h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-[15px] font-medium hover:bg-surface-2">
          {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
          {copied ? "Copied" : "Copy"}
        </button>
        {lead.url && (
          <a href={lead.url} target="_blank" rel="noreferrer" className="inline-flex h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-line bg-surface text-[15px] font-medium hover:bg-surface-2">
            <ExternalLink size={14} /> {lead.leadType === "tender" ? "Notice" : lead.leadType === "intent" ? "Article" : "Post"}
          </a>
        )}
        <a
          href={`mailto:?subject=${encodeURIComponent(lead.email.subject)}&body=${encodeURIComponent(lead.email.body)}`}
          className="inline-flex h-[40px] flex-[1.4] items-center justify-center gap-1.5 rounded-lg bg-fg text-[15px] font-medium text-bg hover:opacity-90"
        >
          <Mail size={14} /> Open in mail
        </a>
      </div>
      {live && <LeadOutreach lead={lead} />}
      <NotesPanel lead={lead} live={live} />
    </aside>
  );
}
