import { useEffect, useState } from "react";
import { ArrowRight, Lightbulb, Loader2, Pause, Pencil, Play, Plus, Target, Trash2, TrendingDown, TrendingUp, X } from "lucide-react";
import { LEAD_TYPES, SERVICE_CATEGORIES, type CampaignRules, type Funnel, type Insight } from "@radar/shared";
import { askConfirm } from "../lib/confirm";
import { useOptionalHashParam } from "../lib/hashParams";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { Badge, Card, EmptyState, btnPrimary, btnSecondary, btnSm, field, input } from "../lib/ui";
import { CATEGORY_LABEL, TYPE_META, flag } from "./ui";

/**
 * Faza 21 — Campaigns: niša sa ponudom i pravilima. Levak se računa uživo iz leadova koji odgovaraju pravilima, a
 * „What works“ poredi segmente (zemlja, tip, usluga, izvor, ocena) sa prosekom odgovora.
 */
interface Campaign {
  id: string;
  name: string;
  status: string;
  offer: string | null;
  notes: string | null;
  rules: CampaignRules;
  funnel: Funnel;
  rates: { reply: number; meeting: number; win: number };
}
interface LeadRow {
  id: string;
  title: string;
  company: string | null;
  country: string | null;
  score: number | null;
  status: string;
  type: string | null;
  source: string;
}
const EMPTY: CampaignRules = { countries: [], leadTypes: [], categories: [], keywords: [], minScore: 60 };

function FunnelBar({ f }: { f: Funnel }) {
  const steps: Array<[string, number]> = [["Matched", f.matched], ["Contacted", f.contacted], ["Replied", f.replied], ["Meetings", f.meetings], ["Won", f.won]];
  const max = Math.max(1, f.contacted, f.replied, f.meetings, f.won);
  return (
    <div className="grid grid-cols-5 gap-2">
      {steps.map(([label, v], i) => (
        <div key={label}>
          <div className="text-[18px] font-semibold tabular-nums">{v.toLocaleString("en")}</div>
          <div className="text-[11px] text-faint">{label}</div>
          <div className="mt-1 h-1 rounded-full bg-surface-2">
            <div className="h-1 rounded-full bg-accent" style={{ width: `${i === 0 ? 100 : Math.round((v / max) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Chips<T extends string>({ all, value, onChange, label }: { all: readonly T[]; value: string[]; onChange: (v: string[]) => void; label: (v: T) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((v) => {
        const on = value.includes(v);
        return (
          <button key={v} type="button" onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])} className={`h-[26px] rounded-full px-2.5 text-[12px] ${on ? "bg-accent-soft text-accent ring-1 ring-accent/40" : "bg-surface-2 text-muted hover:text-fg"}`}>
            {label(v)}
          </button>
        );
      })}
    </div>
  );
}

function Editor({ initial, onSaved, onCancel }: { initial: Campaign | null; onSaved: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [offer, setOffer] = useState(initial?.offer ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [rules, setRules] = useState<CampaignRules>(initial?.rules ?? EMPTY);
  const [countries, setCountries] = useState((initial?.rules.countries ?? []).join(", "));
  const [keywords, setKeywords] = useState((initial?.rules.keywords ?? []).join(", "));
  const [preview, setPreview] = useState<Funnel | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const full = { ...rules, countries: countries.split(/[,\s]+/).filter(Boolean), keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean) };
  // Pregled uživo: koliko leadova pravila obuhvataju
  useEffect(() => {
    const t = setTimeout(() => {
      void teamFetch<{ funnel: Funnel }>("/campaigns/preview", { method: "POST", body: JSON.stringify({ rules: full }) })
        .then((d) => setPreview(d.funnel))
        .catch(() => setPreview(null));
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countries, keywords, rules]);
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = JSON.stringify({ name, offer, notes, rules: full, status: initial?.status ?? "active" });
      const r = await teamFetch<{ campaign: { id: string } }>(initial ? `/campaigns/${initial.id}` : "/campaigns", { method: initial ? "PUT" : "POST", body });
      onSaved(r.campaign.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const lab = "mb-1 block text-[12px] text-muted";
  return (
    <Card title={initial ? "Edit campaign" : "New campaign"} sub="A campaign is one niche: who you go after and what you offer them. Leads that fit the rules belong to it automatically.">
      <div className="space-y-3">
        <div>
          <span className={lab}>Name</span>
          <input className={input} placeholder="e.g. Swiss fintech — mobile apps" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <span className={lab}>Offer (what you propose to this niche — agents and email drafts use it)</span>
          <textarea className={`${field} min-h-[70px] py-2`} placeholder="e.g. A senior React Native team of 3 for 4–6 months, fixed monthly price, start in two weeks." value={offer} onChange={(e) => setOffer(e.target.value)} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className={lab}>Countries (ISO codes, empty = all)</span>
            <input className={input} placeholder="CH, DE, AT" value={countries} onChange={(e) => setCountries(e.target.value)} />
          </div>
          <div>
            <span className={lab}>Keywords (any of them; empty = no keyword rule)</span>
            <input className={input} placeholder="fintech, react native, banking" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
          </div>
        </div>
        <div>
          <span className={lab}>Lead types (none selected = all)</span>
          <Chips all={LEAD_TYPES} value={rules.leadTypes} onChange={(v) => setRules({ ...rules, leadTypes: v })} label={(v) => TYPE_META[v].label} />
        </div>
        <div>
          <span className={lab}>Services (none selected = all)</span>
          <Chips all={SERVICE_CATEGORIES.filter((c) => c !== "not_relevant")} value={rules.categories} onChange={(v) => setRules({ ...rules, categories: v })} label={(v) => CATEGORY_LABEL[v]} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-[12px] text-muted">
            Minimum score
            <input className={`${input} w-[80px]`} type="number" min={0} max={100} value={rules.minScore} onChange={(e) => setRules({ ...rules, minScore: Number(e.target.value) })} />
          </label>
          <span className="text-[12px] text-muted">
            {preview ? (
              <>
                Fits <b className="text-fg">{preview.matched.toLocaleString("en")}</b> leads now ({preview.fresh.toLocaleString("en")} not contacted yet)
              </>
            ) : (
              "Counting…"
            )}
          </span>
        </div>
        <div>
          <span className={lab}>Rules for the team and agents in this campaign (optional)</span>
          <textarea className={`${field} min-h-[56px] py-2`} placeholder="e.g. Only companies with 20–200 people. Skip recruiting agencies. Write in German for DE and AT." value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {err && <p className="text-[12px] text-danger">{err}</p>}
        <div className="flex gap-2">
          <button className={btnPrimary} disabled={busy || !name.trim()} onClick={() => void save()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} {initial ? "Save" : "Create campaign"}
          </button>
          <button className={btnSecondary} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </Card>
  );
}

function LeadList({ title, rows, empty }: { title: string; rows: LeadRow[]; empty: string }) {
  return (
    <div>
      <div className="mb-1 text-[12px] uppercase tracking-wider text-faint">{title}</div>
      {rows.length ? (
        <ul>
          {rows.map((l) => (
            <li key={l.id}>
              <a href={`#/?lead=${l.id}`} className="flex items-center gap-2 border-b border-line py-1.5 text-[13px] last:border-0 hover:bg-surface-2">
                <span className="w-7 shrink-0 text-right font-semibold tabular-nums">{l.score ?? "–"}</span>
                <span className="shrink-0">{flag(l.country)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {l.company ? <b className="font-medium">{l.company} · </b> : null}
                  {l.title}
                </span>
                {l.status !== "new" && <Badge tone="accent">{l.status}</Badge>}
                <ArrowRight size={12} className="shrink-0 text-faint" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted">{empty}</p>
      )}
    </div>
  );
}

function Detail({ id, editable, owner, onEdit, onChanged, onClose }: { id: string; editable: boolean; owner: boolean; onEdit: (c: Campaign) => void; onChanged: () => void; onClose: () => void }) {
  const [d, setD] = useState<{ campaign: Campaign; next: LeadRow[]; active: LeadRow[] } | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    setD(null);
    void teamFetch<NonNullable<typeof d>>(`/campaigns/${id}`).then(setD).catch(() => undefined);
  }, [id, n]);
  if (!d) return <Card><Loader2 size={16} className="animate-spin text-muted" /></Card>;
  const c = d.campaign;
  const r = c.rules;
  const toggle = async () => {
    await teamFetch(`/campaigns/${id}`, { method: "PUT", body: JSON.stringify({ name: c.name, offer: c.offer, notes: c.notes, rules: c.rules, status: c.status === "active" ? "paused" : "active" }) });
    setN((x) => x + 1);
    onChanged();
  };
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Target size={15} /> {c.name} {c.status === "paused" && <Badge>Paused</Badge>}
        </span>
      }
      sub={c.offer ?? "No offer written yet."}
      actions={
        <div className="flex gap-1">
          {editable && (
            <>
              <button className={btnSm} onClick={() => onEdit(c)}>
                <Pencil size={12} /> Edit
              </button>
              <button className={btnSm} onClick={() => void toggle()} title={c.status === "active" ? "Agents stop preferring this campaign" : "Resume"}>
                {c.status === "active" ? <Pause size={12} /> : <Play size={12} />}
              </button>
            </>
          )}
          {owner && (
            <button
              className={btnSm}
              aria-label="Delete campaign"
              onClick={() =>
                void askConfirm({ title: `Delete “${c.name}”?`, message: "Leads, messages and meetings stay — only the campaign is removed.", confirmLabel: "Delete", danger: true }).then(async (ok) => {
                  if (!ok) return;
                  await teamFetch(`/campaigns/${id}`, { method: "DELETE" });
                  onChanged();
                  onClose();
                })
              }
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
      <div className="space-y-4">
        <FunnelBar f={c.funnel} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
          <span>Reply rate {c.rates.reply}%</span>
          <span>Meeting rate {c.rates.meeting}%</span>
          <span>Win rate {c.rates.win}%</span>
          <span>{c.funnel.positive} interested replies</span>
          <span>{c.funnel.lost} lost</span>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[12px]">
          {r.countries.map((x) => <Badge key={x}>{flag(x)} {x}</Badge>)}
          {r.leadTypes.map((x) => <Badge key={x}>{TYPE_META[x as keyof typeof TYPE_META]?.label ?? x}</Badge>)}
          {r.categories.map((x) => <Badge key={x}>{CATEGORY_LABEL[x as keyof typeof CATEGORY_LABEL] ?? x}</Badge>)}
          {r.keywords.map((x) => <Badge key={x} tone="accent">{x}</Badge>)}
          <Badge>score {r.minScore}+</Badge>
        </div>
        {c.notes && <p className="whitespace-pre-line rounded-lg border border-line bg-bg p-2.5 text-[12px] text-muted">{c.notes}</p>}
        <div className="grid gap-4 lg:grid-cols-2">
          <LeadList title="Best next leads" rows={d.next} empty="No untouched leads fit the rules. Widen them, or wait for new leads." />
          <LeadList title="In progress" rows={d.active} empty="Nobody contacted yet in this campaign." />
        </div>
      </div>
    </Card>
  );
}

function WhatWorks() {
  const [d, setD] = useState<{ overall: { contacted: number; replied: number; rate: number }; insights: Insight[] } | null>(null);
  useEffect(() => {
    void teamFetch<NonNullable<typeof d>>("/insights/outcomes").then(setD).catch(() => undefined);
  }, []);
  if (!d) return null;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <Lightbulb size={15} /> What works
        </span>
      }
      sub={`From outcomes so far: ${d.overall.contacted} leads contacted, ${d.overall.replied} replied (${d.overall.rate}%). Segments are compared with that average; small samples are not judged.`}
    >
      <ul className="space-y-1.5">
        {d.insights.map((i, k) => (
          <li key={k} className="flex items-start gap-2 text-[13px]">
            {i.kind === "works" ? <TrendingUp size={14} className="mt-0.5 shrink-0 text-success" /> : i.kind === "weak" ? <TrendingDown size={14} className="mt-0.5 shrink-0 text-danger" /> : <Lightbulb size={14} className="mt-0.5 shrink-0 text-muted" />}
            <span className={i.kind === "thin" ? "text-muted" : ""}>{i.text}</span>
          </li>
        ))}
        {!d.insights.length && <li className="text-[13px] text-muted">No segment stands out from the average yet.</li>}
      </ul>
    </Card>
  );
}

export function CampaignsPage() {
  const user = useSessionUser();
  const editable = canEdit(user);
  const owner = !user || user.role === "owner";
  const [data, setData] = useState<{ campaigns: Campaign[]; totals: Funnel } | null>(null);
  const [open, setOpen] = useOptionalHashParam("campaign");
  const [editing, setEditing] = useState<Campaign | "new" | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    void teamFetch<NonNullable<typeof data>>("/campaigns").then(setData).catch(() => setData({ campaigns: [], totals: { matched: 0, fresh: 0, contacted: 0, replied: 0, positive: 0, meetings: 0, won: 0, lost: 0 } }));
  }, [n]);
  if (!data) return <Loader2 size={16} className="animate-spin text-muted" />;
  const t = data.totals;
  return (
    <div className="mx-auto max-w-[1040px] space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {([["Interested replies", t.positive], ["Meetings", t.meetings], ["Won", t.won]] as const).map(([label, v]) => (
          <div key={label} className="rounded-xl border border-line bg-surface p-4">
            <div className="text-[26px] font-semibold tabular-nums">{v}</div>
            <div className="text-[12px] text-muted">{label} · all leads</div>
          </div>
        ))}
      </div>

      {editing ? (
        <Editor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={(id) => {
            setEditing(null);
            setOpen(id);
            setN((x) => x + 1);
          }}
        />
      ) : (
        open && <Detail key={`${open}-${n}`} id={open} editable={editable} owner={owner} onEdit={setEditing} onChanged={() => setN((x) => x + 1)} onClose={() => setOpen(null)} />
      )}

      {!data.campaigns.length && !editing ? (
        <EmptyState
          icon={<Target size={18} />}
          title="No campaigns yet"
          text="Pick one niche and one offer, e.g. “Swiss fintech — mobile apps”. Scoutline shows how many leads fit, tracks replies, meetings and wins for it, and the agents work on it first."
          action={editable ? <button className={btnPrimary} onClick={() => setEditing("new")}><Plus size={14} /> New campaign</button> : undefined}
        />
      ) : (
        <Card
          title="Campaigns"
          actions={
            editable && !editing ? (
              <button className={btnSm} onClick={() => setEditing("new")}>
                <Plus size={12} /> New campaign
              </button>
            ) : undefined
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-[12px] text-faint">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Campaign</th>
                  {["Matched", "Contacted", "Replied", "Meetings", "Won", "Reply rate"].map((h) => (
                    <th key={h} className="py-1.5 pr-3 text-right font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.campaigns.map((c) => (
                  <tr key={c.id} className={`cursor-pointer border-t border-line hover:bg-surface-2 ${open === c.id ? "bg-surface-2" : ""}`} onClick={() => (setEditing(null), setOpen(c.id))}>
                    <td className="py-2 pr-3">
                      <span className="font-medium">{c.name}</span> {c.status === "paused" && <Badge>Paused</Badge>}
                    </td>
                    {[c.funnel.matched, c.funnel.contacted, c.funnel.replied, c.funnel.meetings, c.funnel.won].map((v, i) => (
                      <td key={i} className="py-2 pr-3 text-right tabular-nums">{v.toLocaleString("en")}</td>
                    ))}
                    <td className="py-2 pr-3 text-right tabular-nums">{c.funnel.contacted ? `${c.rates.reply}%` : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <WhatWorks />
    </div>
  );
}
