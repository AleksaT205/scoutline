import { Fragment, useRef, useState } from "react";
import { Bookmark, Check, Loader2, Sparkles, Undo2, X } from "lucide-react";
import { DISMISS_LABEL, DISMISS_REASONS, PICKS_MAIN, type DismissReason } from "@radar/shared";
import { load, useCached } from "../lib/cache";
import { SAVED_KEY } from "../lib/saved";
import { canEdit, useSessionUser } from "../lib/session";
import { teamFetch } from "../lib/team";
import { useDismiss } from "../lib/useDismiss";
import { TypeBadge, flag } from "./ui";

/**
 * Scout-ov dnevni izbor (Faza 24): pet glavnih i do petnaest dodatnih prilika za danas, sa razlozima i radnjama Open, Save, Not for us.
 * „Not for us“ pamti razlog (pogrešna tehnologija, premali budžet, pogrešna država…) — iz toga Scoutline uči (Faza 26).
 */
export type Pick = {
  id: string;
  day: string;
  place: number;
  reasons: string[];
  fit: string[];
  status: "new" | "saved" | "dismissed" | "applied";
  dismissReason: DismissReason | null;
  leadId: string;
  title: string;
  company: string | null;
  country: string | null;
  leadType: "tender" | "project" | "intent" | "hiring_signal" | null;
  engagement: string | null;
  score: number | null;
  budgetEur: number | null;
  deadline: string | null;
  savedAt: string | null;
};
export const PICKS_KEY = "/scout/picks";

function PickRow({ p, editable, onChange }: { p: Pick; editable: boolean; onChange: (p: Pick) => void }) {
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, ask, () => setAsk(false));
  const patch = async (status: Pick["status"], reason?: DismissReason) => {
    setBusy(true);
    setAsk(false);
    try {
      const r = await teamFetch<{ pick: Pick }>(`/scout/picks/${p.id}`, { method: "PATCH", body: JSON.stringify({ status, reason }) });
      onChange(r.pick);
      if (status === "saved") void load(SAVED_KEY).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };
  const dismissed = p.status === "dismissed";
  const saved = p.status === "saved" || !!p.savedAt;
  return (
    <li className={`border-t border-line px-4 py-3 sm:px-5 ${dismissed ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <span className={`grid size-8 shrink-0 place-items-center rounded-full text-[15px] font-semibold ${p.place === 1 ? "bg-accent text-white" : "bg-surface-2 text-muted"}`}>{p.place}</span>
        <a href={`#/?lead=${p.leadId}`} className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <TypeBadge type={p.leadType ?? undefined} engagement={p.engagement} />
            <span className={`truncate font-medium ${dismissed ? "line-through" : ""}`}>{p.title}</span>
          </span>
          <span className="block truncate text-[13px] text-muted">
            {flag(p.country)} {p.company ?? ""}
            {p.score != null ? ` · ${p.score}` : ""}
          </span>
          {dismissed ? (
            <span className="block text-[13px] text-muted">Not for us · {DISMISS_LABEL[p.dismissReason ?? "not_for_us"]}</span>
          ) : (
            p.reasons.length > 0 && <span className="block truncate text-[13px] text-faint">{p.reasons.join(" · ")}</span>
          )}
        </a>
        {editable && (
          <div ref={ref} className="relative flex shrink-0 items-center gap-1">
            {busy ? (
              <Loader2 size={16} className="m-2.5 animate-spin text-muted" />
            ) : dismissed ? (
              <button className="grid size-[36px] place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-fg" onClick={() => patch("new")} title="Undo" aria-label="Undo">
                <Undo2 size={16} />
              </button>
            ) : (
              <>
                <button className={`grid size-[36px] place-items-center rounded-lg ${saved ? "text-accent" : "text-faint hover:bg-surface-2 hover:text-fg"}`} onClick={() => !saved && patch("saved")} title={saved ? "Saved" : "Save"} aria-label={saved ? "Saved" : "Save"} aria-pressed={saved}>
                  {saved ? <Check size={17} /> : <Bookmark size={17} />}
                </button>
                <button className="grid size-[36px] place-items-center rounded-lg text-faint hover:bg-surface-2 hover:text-fg" onClick={() => setAsk((v) => !v)} title="Not for us" aria-label="Not for us" aria-expanded={ask}>
                  <X size={17} />
                </button>
              </>
            )}
            {ask && (
              <div className="absolute right-0 top-full z-30 mt-1 w-48 rounded-xl border border-line bg-surface p-1 shadow-float" role="menu" aria-label="Why not">
                <div className="px-2 pb-1 pt-1.5 text-[13px] text-muted">Why not?</div>
                {DISMISS_REASONS.map((r) => (
                  <button key={r} role="menuitem" className="block w-full rounded-md px-2 py-1.5 text-left text-[15px] hover:bg-surface-2" onClick={() => patch("dismissed", r)}>
                    {DISMISS_LABEL[r]}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Deo stranice Today: današnji izbor. */
export function ScoutPicks() {
  const user = useSessionUser();
  const editable = canEdit(user);
  const q = useCached<{ day: string; picks: Pick[] }>(PICKS_KEY, { staleMs: 30_000, refreshMs: 120_000 });
  const [running, setRunning] = useState(false);
  const picks = q.data?.picks ?? null;
  const update = (p: Pick) => q.setData((cur) => (cur ? { ...cur, picks: cur.picks.map((x) => (x.id === p.id ? p : x)) } : cur));
  const pickNow = async () => {
    setRunning(true);
    try {
      const r = await teamFetch<{ day: string; picks: Pick[] }>("/scout/picks/run", { method: "POST" });
      q.setData(() => r);
    } finally {
      setRunning(false);
    }
  };
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center gap-2 px-4 pt-4 pb-2 sm:px-5">
        <Sparkles size={16} className="text-accent" />
        <h2 className="whitespace-nowrap text-[16px] font-semibold">Scout's picks today</h2>
        {picks && picks.length > PICKS_MAIN && <span className="whitespace-nowrap text-[13px] text-muted">top {PICKS_MAIN} of {picks.length}</span>}
        <a href="#/saved?tab=picks" className="ml-auto text-[15px] font-medium text-accent">
          History
        </a>
      </div>
      {!picks && <div className="m-4 h-40 animate-pulse rounded-xl bg-surface-2" />}
      {picks && picks.length > 0 && (
        // Pet glavnih se vidi odmah; ostali su ispod, u istoj listi koja se pomera
        <ul className="max-h-[27rem] overflow-y-auto overscroll-contain rounded-b-2xl" tabIndex={0} aria-label="Scout's picks today">
          {picks.map((p, k) => (
            <Fragment key={p.id}>
              {k === PICKS_MAIN && (
                <li className="sticky top-0 z-10 border-t border-line bg-surface-2 px-4 py-1.5 text-[13px] font-medium text-muted sm:px-5" aria-hidden>
                  More picks · {picks.length - PICKS_MAIN}
                </li>
              )}
              <PickRow p={p} editable={editable} onChange={update} />
            </Fragment>
          ))}
        </ul>
      )}
      {picks && !picks.length && (
        <div className="px-5 pb-5 pt-1">
          <p className="text-[15px] text-muted">Scout hasn't picked for today yet. Picks are ready every morning at 7:00.</p>
          {editable && (
            <button className="mt-3 inline-flex h-[40px] items-center gap-1.5 rounded-lg bg-fg px-3.5 text-[15px] font-medium text-bg hover:opacity-90 disabled:opacity-50" onClick={pickNow} disabled={running}>
              {running ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} Pick now
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Istorija izbora po danima (stranica Saved → Scout's picks). */
export function ScoutPicksHistory() {
  const user = useSessionUser();
  const editable = canEdit(user);
  const q = useCached<{ days: Array<{ day: string; picks: Pick[] }> }>("/scout/picks?days=30", { staleMs: 30_000 });
  const update = (p: Pick) => q.setData((cur) => (cur ? { days: cur.days.map((d) => ({ ...d, picks: d.picks.map((x) => (x.id === p.id ? p : x)) })) } : cur));
  if (!q.data) return <div className="h-64 animate-pulse rounded-xl bg-surface-2" aria-busy="true" />;
  if (!q.data.days.length) return <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[15px] text-muted">No picks yet. Scout picks five main leads and up to fifteen more every morning at 7:00.</p>;
  return (
    <div className="space-y-4">
      {q.data.days.map((d) => (
        <section key={d.day} className="rounded-xl border border-line bg-surface">
          <h2 className="px-4 pt-3 pb-1 text-[15px] font-semibold sm:px-5">{new Date(`${d.day}T12:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</h2>
          <ul>
            {d.picks.map((p) => (
              <PickRow key={p.id} p={p} editable={editable} onChange={update} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
