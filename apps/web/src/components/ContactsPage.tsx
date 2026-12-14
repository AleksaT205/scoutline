import { useEffect, useState } from "react";
import { AtSign, Check, ChevronDown, Download, ExternalLink, Loader2, MailX, Search, Trash2, X } from "lucide-react";
import { API_URL } from "../lib/api";
import { askConfirm } from "../lib/confirm";
import { getHashParam, useOptionalHashParam } from "../lib/hashParams";
import { canEdit, useSessionUser } from "../lib/session";
import { authHeaders, teamFetch } from "../lib/team";
import { Badge, Card, EmptyState, Segmented, btnPrimary, btnSm, field, input } from "../lib/ui";

/**
 * Faza 17 — Contacts: javno objavljene poslovne adrese firme iz besplatnih izvora (sajt, arhive, otvoreni podaci).
 * Ništa se ne pogađa. Pretragu radi worker; stranica prati napredak, nudi izbor sajta i oznake Replied / Bounced.
 */
type Confidence = "high" | "medium" | "low";
interface EmailItem {
  email: string;
  type: "personal" | "role" | "other";
  name: string;
  onDomain: boolean;
  sources: string[];
  via: string[];
  confidence: Confidence;
  confidenceNote: string;
  mark?: "replied" | "bounced" | null;
  markBy?: string | null;
}
interface Result {
  domain: string;
  domains: string[];
  provider: string;
  pagesCrawled: number;
  archivePages: number;
  contacts: EmailItem[];
  contactPage: string | null;
  social: Array<{ network: string; url: string }>;
  emails: EmailItem[];
  pattern: { pattern: string; confidence: number; samples: number } | null;
  stats: { total: number; personal: number; role: number; offDomain: number };
}
interface Summary {
  id: string;
  leadId: string | null;
  batchId: string | null;
  query: string;
  domain: string | null;
  status: string;
  diagnostic: string | null;
  label: string;
  message: string;
  terminal: boolean;
  total: number;
  requestedBy: string | null;
  createdAt: string;
}
interface Candidate {
  domain: string;
  name: string;
  description: string;
  source: string;
  openData?: boolean;
}
interface Detail extends Summary {
  error: string | null;
  candidates: Candidate[];
  log: string[];
  result: Result | null;
  registers: Array<{ country: string; name: string; url: string }>;
  version: string;
}
interface BatchItem extends Summary {
  main: { email: string; confidence: Confidence } | null;
  others: string[];
  contactPage: string | null;
}

const CONF: Record<Confidence, [string, "success" | "warning" | "danger"]> = { high: ["Confirmed", "success"], medium: ["Likely", "warning"], low: ["Uncertain", "danger"] };
const VIA: Record<string, string> = { site: "website", archive: "archive", js: "site code", "security.txt": "security.txt", lead: "lead in Scoutline", openstreetmap: "OpenStreetMap", wikidata: "Wikidata" };
const shortUrl = (u: string) => u.replace(/^https?:\/\/web\.archive\.org\/web\/\d+id_\/https?:\/\/(www\.)?/, "archive: ").replace(/^https?:\/\/(www\.)?/, "");
const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
const tone = (s: Summary): "success" | "warning" | "danger" | "accent" | "neutral" =>
  s.status === "done" ? (s.diagnostic === "time_limit" ? "warning" : "success") : s.status === "blocked" || s.status === "failed" ? "danger" : s.diagnostic === "needs_choice" ? "accent" : "neutral";

async function download(path: string, name: string) {
  const res = await fetch(`${API_URL}${path}`, { headers: authHeaders() });
  if (!res.ok) return;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

/** Osvežava podatke dok pretraga ne završi. */
function usePoll<T>(path: string | null, done: (d: T) => boolean): [T | null, () => void, string | null] {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!path) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await teamFetch<T>(path);
        if (stop) return;
        setData(d);
        setErr(null);
        if (!done(d)) timer = setTimeout(load, 2000);
      } catch (e) {
        if (!stop) setErr((e as Error).message);
      }
    };
    setData(null);
    void load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, n]);
  return [data, () => setN((x) => x + 1), err];
}

function SearchForm({ onStarted }: { onStarted: (r: { id?: string; batchId?: string }) => void }) {
  const [query, setQuery] = useState(() => getHashParam("q") ?? "");
  const [domain, setDomain] = useState(() => getHashParam("domain") ?? "");
  const [depth, setDepth] = useState<"quick" | "normal" | "thorough">("normal");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const leadId = getHashParam("lead");
  const many = query.split("\n").filter((l) => l.trim()).length > 1;
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      onStarted(await teamFetch<{ id?: string; batchId?: string }>("/contacts/searches", { method: "POST", body: JSON.stringify({ query, domain: many ? undefined : domain || undefined, depth, leadId: leadId ?? undefined }) }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Find contacts" sub="Business addresses a company publishes itself: its website, archived copies, open data and listings already in Scoutline. Nothing is guessed.">
      <div className="space-y-2.5">
        <textarea
          className={`${field} min-h-[72px] py-2`}
          placeholder={"Company name or website — one per line for several companies\ne.g. Zühlke Engineering AG or zuehlke.com"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Companies"
        />
        <div className="flex flex-wrap items-center gap-2">
          {!many && <input className={`${input} max-w-[260px]`} placeholder="Website (optional), e.g. company.com" value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Website" />}
          <Segmented value={depth} onChange={setDepth} options={[["quick", "Quick · 20"], ["normal", "Normal · 40"], ["thorough", "Thorough · 80"]]} />
          <button className={`${btnPrimary} ml-auto`} disabled={busy || !query.trim()} onClick={() => void submit()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} {many ? "Search companies" : "Find contacts"}
          </button>
        </div>
        {many && <p className="text-[12px] text-faint">Several companies: up to 100, three searched at a time, 30 pages each. The most likely website is used and shown.</p>}
        {leadId && <p className="text-[12px] text-faint">The search is linked to the lead it was opened from.</p>}
        {err && <p className="text-[12px] text-danger">{err}</p>}
      </div>
    </Card>
  );
}

function Sources({ e }: { e: EmailItem }) {
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-faint">
      <span>{e.via.map((v) => VIA[v] ?? v).join(", ")}</span>
      {e.sources.slice(0, 3).map((s) =>
        safeUrl(s) ? (
          <a key={s} href={s} target="_blank" rel="noreferrer" className="inline-flex max-w-[260px] items-center gap-0.5 truncate hover:text-fg">
            {shortUrl(s)} <ExternalLink size={10} className="shrink-0" />
          </a>
        ) : null,
      )}
      {e.sources.length > 3 && <span>+{e.sources.length - 3}</span>}
    </div>
  );
}

function EmailRow({ e, editable, owner, onChanged }: { e: EmailItem; editable: boolean; owner: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const mark = async (m: "replied" | "bounced" | null) => {
    setBusy(true);
    try {
      await teamFetch("/contacts/marks", { method: "POST", body: JSON.stringify({ email: e.email, mark: m }) });
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const erase = async () => {
    if (!(await askConfirm({ title: `Delete ${e.email}?`, message: "The address is removed from every search, log and mark in Scoutline. This cannot be undone.", confirmLabel: "Delete", danger: true }))) return;
    await teamFetch("/contacts/erase", { method: "POST", body: JSON.stringify({ email: e.email }) });
    onChanged();
  };
  const [label, t] = CONF[e.confidence];
  return (
    <li className="flex flex-col gap-1 border-b border-line py-2.5 last:border-0 sm:flex-row sm:items-start sm:gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            className={`truncate text-[13px] font-medium hover:text-accent ${e.mark === "bounced" ? "text-muted line-through" : ""}`}
            title="Copy"
            onClick={() => void navigator.clipboard.writeText(e.email).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
          >
            {e.email}
          </button>
          {copied && <Check size={12} className="text-success" />}
          <Badge tone={t}>{label}</Badge>
          <Badge>{e.type === "personal" ? "Person" : e.type === "role" ? "General" : "Other"}</Badge>
          {e.name && <span className="text-[12px] text-muted">{e.name}</span>}
          {e.mark && <Badge tone={e.mark === "replied" ? "success" : "danger"}>{e.mark === "replied" ? "Replied" : "Bounced"}{e.markBy ? ` · ${e.markBy}` : ""}</Badge>}
        </div>
        {e.confidenceNote && <div className="text-[12px] text-muted">{e.confidenceNote}</div>}
        <Sources e={e} />
      </div>
      {editable && (
        <div className="flex shrink-0 gap-1">
          {e.mark ? (
            <button className={btnSm} disabled={busy} onClick={() => void mark(null)}>
              <X size={12} /> Clear
            </button>
          ) : (
            <>
              <button className={btnSm} disabled={busy} onClick={() => void mark("replied")} title="They answered: confirmed for the whole team">
                <Check size={12} /> Replied
              </button>
              <button className={btnSm} disabled={busy} onClick={() => void mark("bounced")} title="Mail did not arrive: never offered again">
                <MailX size={12} /> Bounced
              </button>
            </>
          )}
          {owner && (
            <button className={btnSm} onClick={() => void erase()} aria-label={`Delete ${e.email}`} title="GDPR: delete this address everywhere">
              <Trash2 size={12} />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function SearchView({ id, onClose }: { id: string; onClose: () => void }) {
  const user = useSessionUser();
  const editable = canEdit(user);
  const [data, reload, err] = usePoll<{ search: Detail }>(`/contacts/searches/${id}`, (d) => d.search.terminal);
  const [showLog, setShowLog] = useState(false);
  const [showOther, setShowOther] = useState(false);
  const [choosing, setChoosing] = useState(false);
  if (err) return <Card><p className="text-[13px] text-danger">{err}</p></Card>;
  if (!data) return <Card><Loader2 size={16} className="animate-spin text-muted" /></Card>;
  const s = data.search;
  const r = s.result;
  const on = r?.emails.filter((e) => e.onDomain) ?? [];
  const off = r?.emails.filter((e) => !e.onDomain) ?? [];
  const choose = async (domain: string) => {
    setChoosing(true);
    try {
      await teamFetch(`/contacts/searches/${id}/choose`, { method: "POST", body: JSON.stringify({ domain }) });
      reload();
    } finally {
      setChoosing(false);
    }
  };
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {s.query}
          {s.domain && <span className="text-[13px] font-normal text-muted">{s.domain}</span>}
          <Badge tone={tone(s)}>{s.label}</Badge>
        </span>
      }
      sub={s.message}
      actions={
        <div className="flex gap-1">
          {r && (
            <button className={btnSm} onClick={() => void download(`/contacts/searches/${id}/export`, `contacts-${s.domain ?? "search"}.csv`)}>
              <Download size={12} /> CSV
            </button>
          )}
          <button className={btnSm} onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        </div>
      }
    >
      {!s.terminal && (
        <div className="mb-3 flex items-center gap-2 text-[12px] text-muted">
          <Loader2 size={13} className="animate-spin" /> Running in the background — you can leave this page.
        </div>
      )}
      {s.diagnostic === "needs_choice" && (
        <div className="mb-4 space-y-1.5">
          <div className="text-[12px] uppercase tracking-wider text-faint">Which website is it?</div>
          {s.candidates.map((c) => (
            <button
              key={c.openData ? "open" : c.domain}
              disabled={choosing || !editable}
              onClick={() => void choose(c.openData ? "no-website" : c.domain)}
              className="flex w-full items-center gap-2 rounded-lg border border-line bg-bg px-3 py-2 text-left text-[13px] hover:bg-surface-2 disabled:opacity-50"
            >
              <span className="font-medium">{c.openData ? "No website — use the address open data lists" : c.domain}</span>
              <span className="truncate text-muted">{[c.name, c.description].filter(Boolean).join(" · ")}</span>
              <span className="ml-auto shrink-0 text-[12px] text-faint">{c.source}</span>
            </button>
          ))}
        </div>
      )}
      {r && (
        <>
          <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
            <span>{r.stats.total} addresses on the company domain</span>
            <span>{r.pagesCrawled} pages{r.archivePages ? ` + ${r.archivePages} archived` : ""}</span>
            {r.provider && <span>Mail: {r.provider}</span>}
            {r.pattern && <span>Pattern: {r.pattern.pattern} ({Math.round(r.pattern.confidence * 100)}%, {r.pattern.samples} samples)</span>}
            {safeUrl(r.contactPage) && (
              <a href={r.contactPage!} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 hover:text-fg">
                Contact page <ExternalLink size={10} />
              </a>
            )}
          </div>
          {r.contacts.length > 0 && (
            <div className="mb-4 rounded-lg border border-accent/30 bg-accent-soft/40 p-3">
              <div className="mb-1 text-[12px] uppercase tracking-wider text-faint">Contact for cooperation</div>
              <div className="flex flex-wrap gap-2">
                {r.contacts.map((c, i) => (
                  <span key={c.email} className={`inline-flex items-center gap-1.5 text-[13px] ${i === 0 ? "font-semibold" : "text-muted"}`}>
                    <AtSign size={12} /> {c.email} <Badge tone={CONF[c.confidence][1]}>{CONF[c.confidence][0]}</Badge>
                  </span>
                ))}
              </div>
            </div>
          )}
          {on.length ? (
            <ul>
              {on.map((e) => (
                <EmailRow key={e.email} e={e} editable={editable} owner={!user || user.role === "owner"} onChanged={reload} />
              ))}
            </ul>
          ) : (
            s.terminal && <p className="text-[13px] text-muted">No address on the company’s own domain was found.</p>
          )}
          {off.length > 0 && (
            <div className="mt-3">
              <button className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-fg" onClick={() => setShowOther((v) => !v)}>
                <ChevronDown size={12} className={showOther ? "rotate-180" : ""} /> {off.length} addresses on other domains (agencies, partners, platforms)
              </button>
              {showOther && (
                <ul className="mt-1 opacity-80">
                  {off.map((e) => (
                    <EmailRow key={e.email} e={e} editable={editable} owner={!user || user.role === "owner"} onChanged={reload} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
      {s.terminal && (
        <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-faint">
          <span>Check by hand:</span>
          {r?.social.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="hover:text-fg">
              {l.network}
            </a>
          ))}
          {s.registers.map((l) => (
            <a key={l.name} href={l.url} target="_blank" rel="noreferrer" className="hover:text-fg">
              {l.name} ({l.country})
            </a>
          ))}
        </div>
      )}
      {s.log.length > 0 && (
        <div className="mt-3">
          <button className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-fg" onClick={() => setShowLog((v) => !v)}>
            <ChevronDown size={12} className={showLog ? "rotate-180" : ""} /> Search log
          </button>
          {showLog && <pre className="mt-1 max-h-[260px] overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-2 text-[11px] text-muted">{s.log.join("\n")}</pre>}
        </div>
      )}
    </Card>
  );
}

function BatchView({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const [data, , err] = usePoll<{ batch: { terminal: boolean; message: string; items: BatchItem[] } }>(`/contacts/batches/${id}`, (d) => d.batch.terminal);
  if (err) return <Card><p className="text-[13px] text-danger">{err}</p></Card>;
  if (!data) return <Card><Loader2 size={16} className="animate-spin text-muted" /></Card>;
  const b = data.batch;
  return (
    <Card
      title={`${b.items.length} companies`}
      sub={b.message}
      actions={
        <div className="flex gap-1">
          <button className={btnSm} onClick={() => void download(`/contacts/batches/${id}/export`, "contacts-companies.csv")}>
            <Download size={12} /> CSV
          </button>
          <button className={btnSm} onClick={onClose} aria-label="Close">
            <X size={12} />
          </button>
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-left text-[12px] text-faint">
            <tr>
              <th className="py-1.5 pr-3 font-normal">Company</th>
              <th className="py-1.5 pr-3 font-normal">Status</th>
              <th className="py-1.5 pr-3 font-normal">Main contact</th>
              <th className="py-1.5 font-normal">Other addresses</th>
            </tr>
          </thead>
          <tbody>
            {b.items.map((i) => (
              <tr key={i.id} className="cursor-pointer border-t border-line hover:bg-surface-2" onClick={() => onOpen(i.id)}>
                <td className="py-2 pr-3">
                  <div className="font-medium">{i.query}</div>
                  {i.domain && <div className="text-[12px] text-muted">{i.domain}</div>}
                </td>
                <td className="py-2 pr-3">
                  <Badge tone={tone(i)}>{i.label}</Badge>
                </td>
                <td className="py-2 pr-3">{i.main ? <span>{i.main.email} <Badge tone={CONF[i.main.confidence][1]}>{CONF[i.main.confidence][0]}</Badge></span> : <span className="text-faint">—</span>}</td>
                <td className="py-2 text-[12px] text-muted">{i.others.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function History({ onOpen, onOpenBatch, refresh }: { onOpen: (id: string) => void; onOpenBatch: (id: string) => void; refresh: number }) {
  const [data, setData] = useState<{ searches: Summary[]; batches: Array<{ batchId: string; count: number; done: number; found: number; createdAt: string; requestedBy: string }> } | null>(null);
  useEffect(() => {
    teamFetch<typeof data>("/contacts/searches").then(setData).catch(() => undefined);
  }, [refresh]);
  if (!data) return null;
  if (!data.searches.length && !data.batches.length)
    return <EmptyState icon={<AtSign size={18} />} title="No searches yet" text="Search a company above, or use Find contacts on a lead." />;
  return (
    <Card title="Previous searches">
      <ul>
        {data.batches.map((b) => (
          <li key={b.batchId}>
            <button className="flex w-full items-center gap-2 border-b border-line py-2 text-left text-[13px] hover:bg-surface-2" onClick={() => onOpenBatch(b.batchId)}>
              <span className="font-medium">{b.count} companies</span>
              <span className="text-muted">contact found for {b.found}</span>
              {b.done < b.count && <Badge>Running</Badge>}
              <span className="ml-auto text-[12px] text-faint">{new Date(b.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            </button>
          </li>
        ))}
        {data.searches.map((s) => (
          <li key={s.id}>
            <button className="flex w-full items-center gap-2 border-b border-line py-2 text-left text-[13px] last:border-0 hover:bg-surface-2" onClick={() => onOpen(s.id)}>
              <span className="truncate font-medium">{s.query}</span>
              {s.domain && s.domain !== s.query && <span className="truncate text-muted">{s.domain}</span>}
              <Badge tone={tone(s)}>{s.label}</Badge>
              {s.total > 0 && <span className="text-[12px] text-muted">{s.total} addresses</span>}
              <span className="ml-auto shrink-0 text-[12px] text-faint">{new Date(s.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export function ContactsPage() {
  const user = useSessionUser();
  const [search, setSearch] = useOptionalHashParam("search");
  const [batch, setBatch] = useOptionalHashParam("batch");
  const [refresh, setRefresh] = useState(0);
  const open = (id: string) => {
    setBatch(null);
    setSearch(id);
  };
  return (
    <div className="mx-auto max-w-[980px] space-y-4">
      {canEdit(user) && (
        <SearchForm
          onStarted={(r) => {
            if (r.batchId) {
              setSearch(null);
              setBatch(r.batchId);
            } else if (r.id) open(r.id);
            setRefresh((n) => n + 1);
          }}
        />
      )}
      {search && <SearchView key={search} id={search} onClose={() => (setSearch(null), setRefresh((n) => n + 1))} />}
      {!search && batch && <BatchView key={batch} id={batch} onClose={() => setBatch(null)} onOpen={open} />}
      <History onOpen={open} onOpenBatch={(id) => (setSearch(null), setBatch(id))} refresh={refresh} />
      <p className="px-1 text-[12px] text-faint">
        Free sources only: the company website (robots.txt respected), Wayback Machine, Common Crawl, OpenStreetMap (© OpenStreetMap contributors) and Wikidata. No search engines, paid
        APIs or checks against mail servers. LinkedIn is never opened automatically.
      </p>
    </div>
  );
}

