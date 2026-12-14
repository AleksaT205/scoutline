import { useState } from "react";
import { Check, ChevronDown, Copy, FileDown, Loader2, Send, Sparkles, UserPlus } from "lucide-react";
import { CANDIDATE_LABEL, CANDIDATE_STATUSES, fitLabel, type CandidateStatus, type TalentMatch, type TalentProfile } from "@radar/shared";
import { useCached } from "../lib/cache";
import { askConfirm } from "../lib/confirm";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { CvModal, printCv, type TailoredCv } from "./CvModal";

/**
 * „Who goes“ u detalju leada (Faza 25): ko iz Talenta ide na ovaj posao. Najbolji slobodan čovek je gore, a
 * „Prepare application“ jednim klikom pravi njegov CV za ovaj posao i propratnu poruku. Freelance posao podrazumevano
 * ide jednom čoveku, posao za firmu može više ljudi (tim).
 */
const AV = ["bg-sky-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-indigo-500", "bg-teal-500"];
const avColor = (name: string) => AV[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % AV.length]!;
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const STATUS_CLS: Record<CandidateStatus, string> = {
  proposed: "bg-surface-2 text-muted",
  cv_ready: "bg-accent-soft text-accent",
  sent: "bg-[#0ea5e9]/10 text-[#0ea5e9]",
  interview: "bg-warning/15 text-warning",
  won: "bg-success-soft text-success",
  rejected: "bg-danger/10 text-danger",
};
type Lang = "en" | "de" | "sr";
type Candidate = { id: string; status: CandidateStatus; message: string | null; person: TalentProfile; cv: TailoredCv | null; match: TalentMatch | null };
type Data = { workFor: "team" | "freelance" | "employment"; candidates: Candidate[]; suggestions: Array<{ person: TalentProfile; match: TalentMatch }>; talentCount: number; contacts: string[] };
const langFor = (country: string | null | undefined): Lang => (country && ["DE", "AT"].includes(country) ? "de" : country && ["RS", "BA", "ME"].includes(country) ? "sr" : "en");

function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${avColor(name)}`} style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {initials(name)}
    </span>
  );
}

const sm = "inline-flex h-[32px] shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-2 text-[13px] font-medium hover:bg-surface-2 disabled:opacity-50";

function CandidateRow({ c, leadId, leadTitle, contacts, editable, onChanged, onLeadWon }: { c: Candidate; leadId: string; leadTitle: string; contacts: string[]; editable: boolean; onChanged: () => void; onLeadWon: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [to, setTo] = useState(contacts[0] ?? "");
  const setStatus = async (status: CandidateStatus) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await teamFetch<{ leadWon: boolean }>(`/candidates/${c.id}`, { method: "PATCH", body: JSON.stringify({ status }) });
      if (r.leadWon) onLeadWon();
      if (status === "won" && c.person.availability !== "busy" && (await askConfirm({ title: `Set ${c.person.name} as busy?`, message: "The lead is marked Won. Busy people are matched less often until they are free again.", confirmLabel: "Set busy" })))
        await teamFetch(`/talent/${c.person.id}`, { method: "PATCH", body: JSON.stringify({ availability: "busy" }) });
      onChanged();
    } finally {
      setBusy(false);
    }
  };
  const copy = async () => {
    await navigator.clipboard.writeText(c.message ?? "");
    setNote("Message copied");
  };
  const outreach = async () => {
    if (!to) return;
    setBusy(true);
    setNote(null);
    try {
      await teamFetch("/outreach/messages", { method: "POST", body: JSON.stringify({ leadId, toEmail: to, subject: `${c.person.name} for “${leadTitle.slice(0, 120)}”`, body: c.message ?? "" }) });
      setNote("Added to Outreach → To approve");
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const ready = !!c.cv;
  return (
    <li className="rounded-lg border border-line bg-bg px-2.5 py-2">
      <div className="flex items-center gap-2.5">
        <Avatar name={c.person.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">{c.person.name}</span>
          <span className="block truncate text-[13px] text-muted">{c.person.headline ?? (c.match ? fitLabel(c.match.score) : "")}</span>
        </span>
        {editable ? (
          <label className={`relative inline-flex h-[28px] shrink-0 items-center gap-1 rounded-full pl-2.5 pr-1.5 text-[12px] font-medium ${STATUS_CLS[c.status]}`}>
            {busy ? <Loader2 size={12} className="animate-spin" /> : CANDIDATE_LABEL[c.status]}
            <ChevronDown size={12} />
            <select className="absolute inset-0 cursor-pointer opacity-0" value={c.status} onChange={(e) => void setStatus(e.target.value as CandidateStatus)} aria-label={`Status for ${c.person.name}`}>
              {CANDIDATE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CANDIDATE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-medium ${STATUS_CLS[c.status]}`}>{CANDIDATE_LABEL[c.status]}</span>
        )}
      </div>
      {ready && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button className={sm} onClick={() => setOpen(true)}>
            Open
          </button>
          {c.message && (
            <button className={sm} onClick={copy}>
              <Copy size={13} /> Message
            </button>
          )}
          <button className={sm} onClick={() => printCv(`${c.person.name} — ${leadTitle}`, c.cv!.content)}>
            <FileDown size={13} /> CV PDF
          </button>
          {editable && ["proposed", "cv_ready"].includes(c.status) && (
            <button className={sm} onClick={() => setStatus("sent")} disabled={busy}>
              <Check size={13} /> Mark as sent
            </button>
          )}
        </div>
      )}
      {ready && editable && contacts.length > 0 && c.message && (
        <div className="mt-1.5 flex min-w-0 items-center gap-1.5">
          <select className="h-[32px] min-w-0 flex-1 rounded-md border border-line bg-surface px-2 text-[13px]" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Send to">
            {contacts.map((e) => (
              <option key={e}>{e}</option>
            ))}
          </select>
          <button className={sm} onClick={outreach} disabled={busy || !to}>
            <Send size={13} /> Add to Outreach
          </button>
        </div>
      )}
      {note && <p className="mt-1.5 text-[13px] text-muted">{note}</p>}
      {open && c.cv && <CvModal personId={c.person.id} personName={c.person.name} leadId={leadId} leadTitle={leadTitle} existing={c.cv} candidate={{ id: c.id, status: c.status, message: c.message }} onClose={() => setOpen(false)} onChanged={onChanged} />}
    </li>
  );
}

export function LeadTalent({ leadId, leadTitle, country, onLeadWon }: { leadId: string; leadTitle: string; country?: string | null; onLeadWon?: () => void }) {
  const user = useSessionUser();
  const editable = canEdit(user);
  const q = useCached<Data>(`/leads/${leadId}/candidates`, { staleMs: 20_000 });
  const [lang, setLang] = useState<Lang>(langFor(country));
  const [busy, setBusy] = useState<string | null>(null); // personId dok se piše
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [justMade, setJustMade] = useState<{ c: Candidate } | null>(null);
  const d = q.data;
  if (!d) return null;
  const reload = () => void q.reload();

  if (!d.talentCount)
    return (
      <div className="mt-[18px]">
        <div className="mb-2 text-[12px] font-medium uppercase tracking-wider text-faint">Who goes</div>
        <a href="#/talent" className="flex items-center gap-2 rounded-lg border border-dashed border-line px-3 py-2.5 text-[15px] text-muted hover:bg-surface-2">
          <UserPlus size={16} /> Add the people you find work for in Talent
        </a>
      </div>
    );

  const best = d.suggestions[0] && d.suggestions[0].match.score >= 30 ? d.suggestions[0] : null;
  const showBest = editable && best && (d.workFor !== "freelance" || d.candidates.length === 0);
  const others = d.suggestions.filter((s) => s !== (showBest ? best : null));

  const prepare = async (person: TalentProfile) => {
    setBusy(person.id);
    setErr(null);
    try {
      const r = await teamFetch<{ candidate: { id: string; status: CandidateStatus; message: string | null }; cv: TailoredCv }>(`/leads/${leadId}/apply`, { method: "POST", body: JSON.stringify({ personId: person.id, lang }) });
      setJustMade({ c: { id: r.candidate.id, status: r.candidate.status, message: r.candidate.message, person, cv: r.cv, match: null } });
      setMore(false);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-[18px]">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[12px] font-medium uppercase tracking-wider text-faint">Who goes</span>
        {editable && (
          <select className="ml-auto h-[28px] rounded-md border border-line bg-surface px-1.5 text-[12px] text-muted" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label="CV language">
            <option value="en">CV in English</option>
            <option value="de">CV in German</option>
            <option value="sr">CV in Serbian</option>
          </select>
        )}
      </div>

      {d.candidates.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {d.candidates.map((c) => (
            <CandidateRow key={c.id} c={c} leadId={leadId} leadTitle={leadTitle} contacts={d.contacts} editable={editable} onChanged={reload} onLeadWon={() => onLeadWon?.()} />
          ))}
        </ul>
      )}

      {showBest && best && (
        <div className="rounded-lg border border-accent/30 bg-accent-soft/40 px-2.5 py-2">
          <div className="flex items-center gap-2.5">
            <Avatar name={best.person.name} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[15px] font-medium">{best.person.name}</span>
                <span className="shrink-0 text-[13px] font-medium text-accent">{fitLabel(best.match.score)}</span>
              </span>
              <span className="block truncate text-[13px] text-muted">{best.match.reasons.join(" · ")}</span>
            </span>
          </div>
          <button className="mt-2 inline-flex h-[36px] w-full items-center justify-center gap-1.5 rounded-lg bg-fg px-3 text-[15px] font-medium text-bg hover:opacity-90 disabled:opacity-60" onClick={() => prepare(best.person)} disabled={!!busy}>
            {busy === best.person.id ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
            {busy === best.person.id ? "Writing CV and message…" : "Prepare application"}
          </button>
        </div>
      )}
      {!showBest && editable && !d.candidates.length && <p className="text-[15px] text-muted">No one in Talent fits this lead well.</p>}

      {editable && others.length > 0 && (
        <button className="mt-1.5 inline-flex items-center gap-1 text-[13px] text-accent" onClick={() => setMore((v) => !v)} aria-expanded={more}>
          <ChevronDown size={13} className={more ? "rotate-180" : ""} /> {showBest ? "Change person" : d.candidates.length ? "Add another person" : "Choose a person"}
        </button>
      )}
      {more && (
        <ul className="mt-1.5 max-h-[260px] space-y-1 overflow-y-auto">
          {others.map(({ person, match }) => (
            <li key={person.id} className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 hover:bg-surface-2">
              <Avatar name={person.name} size={28} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px]">{person.name}</span>
                <span className="block truncate text-[13px] text-muted">
                  {match.score >= 30 ? fitLabel(match.score) : "Weak fit"} · {person.availability === "busy" ? "Busy" : person.availability === "partly" ? "Part-time" : "Available"}
                </span>
              </span>
              <button className={sm} onClick={() => prepare(person)} disabled={!!busy}>
                {busy === person.id ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} Prepare
              </button>
            </li>
          ))}
        </ul>
      )}
      {busy && <p className="mt-1.5 text-[13px] text-faint">This takes up to a minute.</p>}
      {err && <p className="mt-1.5 text-[13px] text-danger">{err}</p>}
      {justMade?.c.cv && (
        <CvModal personId={justMade.c.person.id} personName={justMade.c.person.name} leadId={leadId} leadTitle={leadTitle} existing={justMade.c.cv} candidate={{ id: justMade.c.id, status: justMade.c.status, message: justMade.c.message }} onClose={() => setJustMade(null)} onChanged={reload} />
      )}
    </div>
  );
}
